# E24 Hisab QR — Merchant Settlement & Withdrawal Architecture

**Status:** Architecture specification only  
**Current mode:** DEMO — no real money movement  
**Target repository:** `mainulsm37/E24-Hisab-Move`  
**Worker:** `e24-qr-api`

এই নথি ভবিষ্যৎ Acquirer/Bank integration-এর আগে সার্ভার, ডেটা মডেল, মার্চেন্ট ব্যালেন্স, settlement এবং withdrawal-এর নিয়ম নির্ধারণ করে। এটি নিজে কোনো live payment বা payout চালু করে না।

## 1. বর্তমান অবস্থা ও নিরাপদ সীমা

- বর্তমান QR payment flow হলো DEMO; `BKASH_DEMO`, `NAGAD_DEMO`, `BANK_DEMO` সফল হলেও বাস্তব টাকা আসে না।
- বর্তমান Merchant Balance হলো successful demo payment-এর মোট; এটি হিসাব দেখানোর জন্য, payable/withdrawable balance নয়।
- DEMO payment থেকে ledger credit, settlement batch বা payout তৈরি করা যাবে না।
- DEMO-তে `withdrawableAmount = 0` এবং withdrawal endpoint বন্ধ থাকবে।
- কোনো UI-তে “উত্তোলনযোগ্য” দেখালেও live payout চালু হয়েছে—এমন দাবি করা যাবে না।

## 2. মূল হিসাবের নিয়ম

সব আর্থিক হিসাব integer paisa-তে হবে; floating-point BDT দিয়ে ledger arithmetic করা যাবে না।

- `grossPaisa`: provider থেকে merchant-এর জন্য নিশ্চিত gross collection।
- `feePaisa`: acquiring/provider fee এবং প্রযোজ্য tax/charge।
- `refundPaisa`: সম্পন্ন refund।
- `chargebackPaisa`: provider-confirmed chargeback বা reversal।
- `netReceivablePaisa = grossPaisa - feePaisa - refundPaisa - chargebackPaisa`
- `availablePaisa = settledNetPaisa - reservedPaisa - paidOutPaisa`

শুধু provider-এর server-verified final success-ই merchant receivable তৈরি করতে পারবে। Browser redirect, screenshot, client-side “success” বা customer-এর দেওয়া Transaction ID প্রমাণ নয়।

## 3. প্রস্তাবিত Firestore collections

প্রতিটি document-এ `createdAt`, `updatedAt`, schema version এবং প্রয়োজনীয় ownership reference থাকবে। সংবেদনশীল provider secret বা পূর্ণ bank credential Firestore document-এ রাখা যাবে না।

### `qrPaymentTransactions` (বর্তমান history collection)

বর্তমান demo history বজায় থাকবে। Live transaction এলে একই collection-এ বা আলাদা versioned record-এ mode স্পষ্ট করতে হবে:

- `mode`: `DEMO` অথবা `LIVE`
- `status`: `PENDING`, `SUCCESS`, `FAILED`, `EXPIRED`, `REFUNDED`, `REVERSED`
- `provider`, `providerTransactionId`, `paymentId`, `ownerUid`, `applicationReference`
- `amountPaisa`, `currency`, `verifiedAt`

পুরোনো demo records-কে live হিসেবে migrate বা credit করা যাবে না।

### `qrMerchantLedgerEntries` (append-only ledger)

প্রতি verified আর্থিক ঘটনার জন্য immutable entry:

- `entryId` — server-generated unique ID
- `ownerUid`, `paymentId`, `settlementId`, `payoutId` (যেটি প্রযোজ্য)
- `type`: `PAYMENT_CREDIT`, `PROCESSING_FEE`, `REFUND_DEBIT`, `CHARGEBACK_DEBIT`, `SETTLEMENT_RELEASE`, `PAYOUT_DEBIT`, `PAYOUT_REVERSAL`, `ADJUSTMENT`
- `amountPaisa` — signed integer; currency `BDT`
- `idempotencyKey`, `sourceEventId`, `createdAt`
- `mode`: live ledger-এ কেবল `LIVE`

Ledger entry edit/delete করে balance ঠিক করা যাবে না। ভুল হলে নতুন compensating entry তৈরি করতে হবে। Admin adjustment-এর জন্য কারণ, actor এবং audit trail বাধ্যতামূলক।

### `qrSettlementBatches`

- `settlementId`, `ownerUid`, `provider`, `periodStart`, `periodEnd`
- `grossPaisa`, `feePaisa`, `refundPaisa`, `chargebackPaisa`, `netPaisa`
- `status`: `CALCULATED`, `SUBMITTED`, `SETTLED`, `FAILED`, `RECONCILIATION_REQUIRED`
- `providerSettlementReference`, `settledAt`, `createdAt`

Provider settlement report বা bank confirmation-এর সঙ্গে মিল না হওয়া পর্যন্ত batch-কে settled দেখানো যাবে না।

### `qrPayoutRequests`

- `payoutId`, `ownerUid`, `amountPaisa`, `currency`
- `destinationToken` বা provider-side beneficiary reference; raw account number নয়
- `status`: `REQUESTED`, `UNDER_REVIEW`, `APPROVED`, `PROCESSING`, `PAID`, `FAILED`, `CANCELLED`, `REVERSED`
- `idempotencyKey`, `providerPayoutReference`, `failureCode`
- `requestedAt`, `approvedAt`, `processedAt`, `paidAt`
- actor/audit fields

একটি payout request-এর জন্য একই সময়ে একাধিক payout execution চলতে পারবে না।

### `qrProviderEvents`

Webhook-এর raw payload সীমিত retention-এ, provider signature verification result, provider event ID, received time, processing status এবং payload hash রাখা হবে। অপ্রয়োজনীয় ব্যক্তিগত তথ্য log করা যাবে না। Duplicate provider event ID দ্বিতীয়বার ledger mutation করতে পারবে না।

## 4. Payment থেকে merchant balance — lifecycle

1. Client Worker-এ payment session তৈরি করে; Worker একটি internal payment ID ও provider checkout/session reference দেয়।
2. Provider callback/webhook এলে Worker raw body-এর উপর provider-নির্ধারিত signature/authentication যাচাই করে।
3. Worker provider-এর server-to-server status API দিয়ে amount, currency, merchant account, reference এবং final status পুনরায় যাচাই করে।
4. Verified success হলে Firestore transaction/atomic commit-এ payment status update এবং একবারই `PAYMENT_CREDIT` ledger entry তৈরি হয়।
5. Fee/refund/chargeback আলাদা ledger entry হিসেবে যুক্ত হয়।
6. Merchant balance ledger থেকে হিসাব হবে; cached aggregate থাকলে তা কেবল rebuildable projection হবে, source of truth নয়।
7. Provider settlement report বা bank confirmation মিলে গেলে settlement batch `SETTLED` হবে এবং সংশ্লিষ্ট net amount available হবে।

Webhook delivery order অনিশ্চিত হতে পারে। `PENDING` থেকে final status-এ transition server-side state machine দিয়ে নিয়ন্ত্রণ করতে হবে; final state-কে পুরোনো event দিয়ে overwrite করা যাবে না।

## 5. Withdrawal lifecycle

1. Merchant-এর KYC/QR account active, payout destination verified এবং account restrictions clear থাকতে হবে।
2. Server ledger থেকে available amount হিসাব করবে; client পাঠানো balance বিশ্বাস করা যাবে না।
3. Merchant minimum/maximum limit ও fee দেখার পর payout request করবে।
4. Server idempotency key ও atomic reservation ব্যবহার করে একই অর্থ দ্বিতীয়বার request হওয়া ঠেকাবে।
5. Risk checks এবং প্রয়োজনীয় admin approval শেষে provider payout API-তে request যাবে।
6. Provider status API/webhook দিয়ে final payout result যাচাই হবে।
7. `PAID` হলে payout debit final হবে; `FAILED` হলে reserved amount release হবে; পরে reversal হলে compensating ledger entry হবে।
8. Merchant-কে payout receipt/reference এবং status history দেখাতে হবে।

### Approval policy

- Main Admin/অনুমোদিত Full Admin: risk policy অনুযায়ী payout review/approval।
- Limited Admin: payout approve বা bank destination পরিবর্তন করতে পারবে না।
- যিনি payout request করেছেন, তিনি একই request approve করতে পারবেন না—যদি maker-checker policy প্রযোজ্য হয়।
- প্রতিটি manual action-এ actor, timestamp, reason এবং before/after state audit হবে।

## 6. প্রস্তাবিত API contract (এখনই চালু নয়)

| Method + route | উদ্দেশ্য | আবশ্যিক নিয়ন্ত্রণ |
|---|---|---|
| `POST /provider/webhooks/:provider` | Provider event গ্রহণ | Signature, timestamp/replay check, event dedupe |
| `GET /merchant/settlement/summary` | Pending/settled/available summary | Auth + owner scope |
| `GET /merchant/settlements` | Settlement history | Auth + pagination |
| `POST /merchant/payouts` | Withdrawal request | Available balance, idempotency, limits |
| `GET /merchant/payouts` | Payout history | Auth + owner scope |
| `GET /merchant/payouts/:id` | Receipt/status | Owner scope |
| `POST /admin/payouts/:id/review` | Approve/reject | Main/Full role + audit |
| `POST /internal/reconciliation/:provider` | Provider report reconcile | Service authentication only |

সব endpoint-এ strict input validation, rate limit, no-store response এবং consistent error code থাকতে হবে। Internal reconciliation route public client থেকে ব্যবহারযোগ্য হবে না।

## 7. Security, reliability ও reconciliation

- Provider secret Cloudflare Worker secrets-এ থাকবে; GitHub source, frontend bundle বা Firestore-এ নয়।
- Webhook signature verification provider-এর official specification অনুযায়ী করতে হবে; generic HMAC ধরে নেওয়া যাবে না।
- Event timestamp tolerance, replay protection, unique provider event ID এবং idempotency বাধ্যতামূলক।
- Payment amount/currency/merchant reference server session-এর expected values-এর সঙ্গে মেলাতে হবে।
- Payout beneficiary change-এ re-authentication, verification এবং cooling-off/risk checks বিবেচনা করতে হবে।
- Logs-এ access token, secret, পূর্ণ account/NID number বা raw sensitive payload রাখা যাবে না।
- Daily reconciliation-এ provider transaction report, settlement report, internal payment এবং bank credit মিলিয়ে unmatched item queue তৈরি করতে হবে।
- Mismatch হলে সংশ্লিষ্ট amount hold থাকবে; silently balance বাড়ানো বা কমানো যাবে না।
- Retry শুধুমাত্র idempotent operation-এ; timeout মানেই payment/payout failed নয়—status API দিয়ে resolve করতে হবে।

## 8. Dutch-Bangla Bank / অন্যান্য provider onboarding checklist

প্রতিটি provider-এর জন্য আলাদা adapter তৈরি হবে; UI বা merchant ledger provider-specific হবে না।

প্রয়োজন হবে:
- Signed merchant/acquirer agreement এবং অনুমোদিত use case
- Official API documentation, sandbox credentials এবং production credentials
- Checkout/session create, server-side status inquiry, webhook/callback verification
- Refund/void এবং settlement report API বা report delivery process
- Payout/disbursement API, beneficiary validation এবং status inquiry (যদি provider দেয়)
- Fee schedule, settlement cycle, reserve/hold policy, dispute/chargeback rules
- Sandbox test evidence এবং production go-live approval

শুধু API key বসালেই real payment বা withdrawal চালু হবে না; adapter, webhook verification, settlement reconciliation, payout approval এবং operational agreement সম্পন্ন করতে হবে।

## 9. বাস্তবায়নের ধাপ

1. **Phase A — Ledger foundation:** paisa-based immutable ledger, balance projection, migration policy; DEMO records excluded.
2. **Phase B — Provider payment adapter:** প্রথমে একটি contracted provider-এর sandbox, signed webhook এবং status verification।
3. **Phase C — Settlement reconciliation:** provider settlement report import/verify, fee/refund/chargeback accounting।
4. **Phase D — Payout:** beneficiary verification, reservation, maker-checker approval, provider payout, receipt ও reversal.
5. **Phase E — Production readiness:** security review, failure/replay tests, reconciliation operations, monitoring, support and legal/compliance sign-off.

প্রতিটি phase আলাদা backup, test এবং explicit go-live approval ছাড়া production-এ চালু করা যাবে না।

## 10. Acceptance tests (minimum)

- Demo successful payment balance-এ demo total দেখাবে, কিন্তু live ledger বা withdrawable balance-এ শূন্য অবদান রাখবে।
- Invalid signature, wrong amount/currency/reference বা duplicate webhook কোনো credit তৈরি করবে না।
- একই verified event বারবার এলে একটি মাত্র ledger credit হবে।
- Concurrent payout requests available balance-এর বেশি reserve করতে পারবে না।
- Provider timeout হলে payout status অনিশ্চিত থাকবে; blind retry-তে duplicate transfer হবে না।
- Failed payout reserve release করবে; confirmed payout debit একবারই হবে।
- Refund/chargeback negative balance বা hold policy অনুসারে প্রতিফলিত হবে।
- Merchant অন্য merchant-এর payment, ledger, settlement বা payout দেখতে পারবে না।
- Limited Admin payout approval বা beneficiary mutation করতে পারবে না।
- Reconciliation mismatch হলে funds hold ও audit record তৈরি হবে।

---

**Implementation guardrail:** এই architecture নথি যোগ করা মানে live payout feature চালু করা নয়। Provider-এর official API/contract ও sandbox details না পাওয়া পর্যন্ত current DEMO mode, existing payment history এবং `withdrawableAmount = 0` অপরিবর্তিত থাকবে।


## 11. Phase A implementation status (2026-12-03)

**Code foundation added to `cloudflare/e24-qr-api/src/index.js`:**

- Added integer-paisa validation and an internal append-only LIVE ledger writer using deterministic event-derived IDs and Firestore create-only writes.
- Duplicate retries verify that the existing record belongs to the same merchant, source event, type and LIVE mode.
- Added owner-scoped `qrMerchantLedgerEntries` reading with cursor paging and strict entry validation.
- `GET /merchant/balance` now preserves the existing `balance.amount` and successful Demo count, and also returns separate Demo and LIVE ledger summary fields.
- LIVE ledger totals are read only from documents marked `mode: "LIVE"`; DEMO transactions are never copied into the ledger.
- `withdrawableAmount` and `withdrawablePaisa` remain zero. No payout endpoint, provider webhook, provider API, or ledger-credit caller has been enabled.

**Not yet completed:** automated runtime tests, Firestore index verification under the production project, and Worker deployment. Deploy only after review and test; current deployed Worker behavior is unchanged until then.
