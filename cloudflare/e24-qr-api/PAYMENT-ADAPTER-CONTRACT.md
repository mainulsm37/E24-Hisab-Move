# E24 Hisab QR — Payment Provider Adapter Contract

## Goal

Keep the existing QR, checkout, merchant Payment History, and receipt experience. Payment providers must plug into one server-side contract; the browser must never receive provider secrets.

## Important truth

There is no universal bKash/Nagad/bank API-key switch. Each provider has its own authentication, create-payment, callback/webhook, status-query, refund and settlement rules. Credentials can be configuration-only **after** that provider's adapter has been implemented and certified. Do not claim live payments are enabled merely because credentials exist.

## Canonical internal payment record

Every provider adapter must map its native response into this record:

- `paymentId`: E24 internal immutable ID
- `provider`: stable provider key
- `providerPaymentId`: provider's immutable payment identifier
- `applicationReference`, `accountId`, `ownerUid`
- `amountMinor`: integer in poisha; never use floating-point for settlement
- `currency`: BDT
- `status`: PENDING | SUCCESS | FAILED | CANCELLED | EXPIRED | REFUNDED
- `createdAt`, `updatedAt`, `completedAt`
- `verifiedAt`, `verificationSource`
- `idempotencyKey`

The existing UI may continue to display amount in taka, but backend comparisons and provider requests must use integer poisha.

## Current API-free test adapter

The current `E24_TEST_SIMULATOR` is the only enabled adapter. It supports selectable SUCCESS, FAILED and PENDING outcomes without calling any external provider. It writes the same canonical payment identifiers and integer-poisha amount field used by the future adapters:

- `provider: E24_TEST_SIMULATOR`
- `providerPaymentId` and `paymentId`
- `amountMinor` (integer poisha) and `currency: BDT`
- `idempotencyKey`, `mode: DEMO`, and normalized `status`
- Merchant Payment History stores PENDING from creation and updates that record on completion; only SUCCESS contributes to Demo Balance.

The test simulator is not a provider sandbox and does not prove a real provider integration. It validates E24's checkout, persistence, status transitions, history, receipt and balance behavior. A future official provider adapter must map its verified response into this same canonical record and must never reuse the client-selected test outcome.

## Adapter interface

A provider-specific server module must implement:

1. `createPayment({ paymentId, amountMinor, currency, merchantReference, returnUrl, callbackUrl, idempotencyKey }, env)`
   - Calls provider's authenticated create-payment API.
   - Returns normalized `{ providerPaymentId, checkoutUrl, status }`.
2. `verifyPayment({ paymentId, providerPaymentId }, env)`
   - Calls provider's server-to-server status API.
   - Never trusts browser-submitted SUCCESS/status/amount.
   - Returns normalized verified status, amount, currency and provider transaction reference.
3. `verifyWebhook(request, rawBody, env)`
   - Validates provider signature/authentication, timestamp/replay window and event identity.
   - Rejects invalid signatures and duplicate event IDs.
4. `normalizeStatus(nativeStatus)`
   - Maps provider statuses into the canonical status enum.

## Required invariants

- A public browser return/redirect is not proof of payment.
- Only a valid provider webhook **and/or** a successful server-to-server verification may transition a payment to SUCCESS.
- Verify exact amount, currency, merchant/account reference and provider payment ID before crediting.
- Use Firestore transaction/precondition or an equivalent atomic conditional write so a payment can be finalized only once.
- Persist webhook event IDs and enforce idempotency on both create and finalize paths.
- Never overwrite a terminal status with a stale callback.
- Never credit wallet/merchant balance from a DEMO transaction.
- Keep `mode: DEMO` visibly marked in checkout, receipt and history. Demo's simulated result must never be returned by a live adapter.
- Store credentials only as Cloudflare Worker secrets, never in Git, HTML, JavaScript bundles, QR payloads or API responses.
- Add rate limits to public create/confirm endpoints and monitor provider failures.

## Configuration shape (names only; values are Worker secrets/vars)

- `PAYMENT_MODE=DEMO|LIVE`
- `PAYMENT_PROVIDER=BKASH|NAGAD|BANK_X`
- Provider-specific secrets and non-secret environment settings, documented by that provider's adapter.
- `PAYMENT_WEBHOOK_BASE_URL`

LIVE mode must fail closed unless the selected provider adapter is implemented, all required secrets are present, webhook verification is enabled, and the provider's server-side status verification is operational.

## Migration plan

1. Preserve the current Demo adapter and its existing QR/checkout/history behavior.
2. Introduce a provider adapter boundary in the Worker; do not change the public UI contract unnecessarily.
3. Implement one provider adapter against that provider's official current documentation and sandbox.
4. Add signed webhook handling, server-side verification, atomic/idempotent finalization and audit logging.
5. Run provider sandbox tests (success, failure, cancellation, timeout, duplicate callback, forged callback, amount mismatch, replay).
6. Keep DEMO as the default until live certification and explicit production configuration.
7. Only then add credentials as Worker secrets and switch the provider configuration. The frontend should not need provider secrets or provider-specific code.

## Current scope of this note

This contract is a design/implementation boundary, not a claim that live payments are already supported. The current Worker still uses its existing DEMO implementation. A provider-specific adapter cannot be completed safely without choosing the first provider and using its official API contract and sandbox credentials.
