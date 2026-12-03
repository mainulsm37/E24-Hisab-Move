# E24 Hisab QR — Multi-Provider Integration Matrix

This project will support multiple payment providers behind one server-side payment lifecycle. The current Demo remains the default and is not replaced.

## Provider coverage

| Provider | Integration type | Current implementation status | Required onboarding material |
|---|---|---|---|
| bKash | Direct Tokenized Checkout API | Not implemented; adapter required | Merchant PGW credentials, current official API version/spec, sandbox access, callback/return rules |
| Nagad | Direct merchant PGW API | Not implemented; adapter required | Merchant credentials, official current API specification, sandbox access, signature/encryption and verification requirements |
| SSLCommerz | Hosted gateway / aggregator | Not implemented; adapter required | Sandbox Store ID/password, merchant profile, IPN configuration, approved transaction and settlement rules |
| Bank / Acquirer | Bank-specific acquiring API / Bangla QR | Adapter slot only; cannot be generic | Exact acquiring bank/PSP/PSO, merchant onboarding, API specification, sandbox, signing and settlement contracts |

## Important distinction

bKash, Nagad, SSLCommerz and a bank acquirer do not share one API protocol. A single configuration selector can choose an already implemented adapter, but credentials alone cannot make an unknown provider compatible.

SSLCommerz may expose multiple payment channels through its hosted gateway, subject to the merchant's enabled channels. This is separate from a direct bKash or direct Nagad integration. It does not mean every MFS/bank channel is automatically available.

## Shared application contract

All adapters must preserve the same E24 QR payment intent, checkout return experience, merchant Payment History and receipt. Each adapter must provide:
- server-side payment initiation;
- server-side status verification;
- authenticated IPN/webhook or documented callback reconciliation;
- normalized payment statuses;
- exact amount/currency/order/merchant matching;
- idempotent, atomic finalization;
- audit and reconciliation data.

The customer browser redirect never marks a payment successful by itself.

## Rollout sequence

1. Keep DEMO as default and test it independently.
2. Implement and sandbox-test each adapter separately, without changing the merchant-facing UI.
3. Add a provider configuration selector that only allows adapters marked ready.
4. Keep LIVE mode fail-closed if credentials, provider contract, verification, or webhook/IPN configuration is incomplete.
5. Perform duplicate, forged callback, replay, amount mismatch, currency mismatch, timeout and reconciliation tests before enabling live traffic.

## Required details to complete all live adapters

- bKash: official PGW merchant sandbox credentials and current API specification from the merchant integration portal.
- Nagad: official merchant PGW integration package and sandbox credentials.
- SSLCommerz: sandbox Store ID/password and the enabled channel list.
- Bank/Acquirer: exact bank/acquirer name and its merchant API/Bangla QR specification.

Never paste production passwords, private keys, app secrets or API secrets into chat or commit them to Git. Configure them as Cloudflare Worker secrets after each adapter is tested. Use sandbox credentials first.

## Official documentation references

- bKash developer portal: https://developer.bka.sh/docs/checkout-process-overview
- bKash PGW information: https://www.bkash.com/en/page/tokenized_checkout
- SSLCommerz v4 integration documentation: https://developer.sslcommerz.com/doc/v4/
- SSLCommerz integration document: https://sslcommerz.com/integration-document/

Nagad and bank/acquirer specifications are merchant/onboarding dependent. Use the current official package supplied to the merchant rather than an unofficial or guessed API contract.
