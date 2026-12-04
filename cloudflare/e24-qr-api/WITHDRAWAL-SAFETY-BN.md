# E24 Hisab — LIVE Withdrawal নিরাপত্তা নকশা

## বর্তমান অবস্থা

এই নথি Withdrawal-এর নিরাপদ workflow নির্ধারণ করে। এটি কোনো টাকা পাঠানোর ব্যবস্থা চালু করে না। Provider API, merchant onboarding/contract, verified webhook এবং payout reconciliation না পাওয়া পর্যন্ত সব payout endpoint বন্ধ থাকবে।

- DEMO balance কখনো withdrawal-যোগ্য নয়।
- LIVE ledger-এ verified provider event ছাড়া PAYMENT_CREDIT লেখা যাবে না।
- বর্তমান `withdrawablePaisa` এবং `withdrawableAmount` সর্বদা 0 থাকবে।
- `availablePaisa`-কে withdrawable balance হিসেবে দেখানো যাবে না; এটি কেবল settled ledger balance থেকে recorded payout বাদ দিয়ে হিসাব করা একটি ভিত্তি।

## প্রস্তাবিত Withdrawal Request ডেটা

Collection: `qrMerchantWithdrawalRequests`

প্রতি request-এ server-generated ID এবং নিচের fields থাকবে:
- `requestId`, `ownerUid`, `amountPaisa`, `currency: "BDT"`
- `status`, `createdAt`, `updatedAt`
- `destinationToken` (provider/bank-এর tokenized beneficiary reference; raw account secret নয়)
- `idempotencyKey`, `schemaVersion`
- `reviewedBy`, `reviewedAt`, `reviewNote`
- `providerPayoutId`, `paidAt`, `failureCode`

NID, full bank account number, PIN, OTP বা provider secret request document-এ রাখা যাবে না।

## Status state machine

`REQUESTED → APPROVED → PROCESSING → PAID`

বিকল্প পথ:
- `REQUESTED → REJECTED`
- `PROCESSING → FAILED`
- `FAILED → APPROVED` কেবল নতুন explicit admin retry action এবং provider idempotency যাচাইয়ের পর।

Terminal status `PAID`, `REJECTED` এবং `CANCELLED` থেকে সাধারণ update দিয়ে ফেরত যাওয়া যাবে না। প্রতিটি transition server-side allowlist দিয়ে যাচাই করতে হবে; client কখনো status, ownerUid, payout ID বা ledger entry নিজে নির্ধারণ করতে পারবে না।

## Admin permission

- Main Admin / Full Admin: request review করতে পারবে।
- Limited Admin: withdrawal approve, reject বা payout করতে পারবে না।
- Request owner: নিজের request দেখতে পারবে; অন্য merchant-এর request নয়।
- Admin action-এ actor UID, timestamp এবং note audit record-এ থাকবে।

## টাকা ও ledger-এর নিয়ম

1. Request তৈরি করলেই ledger থেকে টাকা কাটা যাবে না।
2. ভবিষ্যৎ real payout চালুর আগে atomic reservation entry এবং duplicate-safe idempotency বাধ্যতামূলক।
3. `PAYOUT_DEBIT` কেবল provider-এর server-verified success ও reconciliation-এর পর লেখা যাবে।
4. Provider failure হলে verified reversal/release ছাড়া reserved fund ফেরত দেখানো যাবে না।
5. একই provider event বা admin retry একাধিকবার এলে একই ফল দিতে হবে।
6. Client-side success response বা screenshot কখনো payout proof নয়।

## চালুর আগে বাধ্যতামূলক শর্ত

- Provider-এর লিখিত API/merchant agreement ও production credentials
- Server-to-server signature verification এবং webhook replay protection
- Atomic reservation / concurrency test
- Provider idempotency এবং payout status reconciliation
- Admin audit trail, alerting, refund/chargeback handling
- Production Firestore query/index ও access-control পরীক্ষা

**এই commit-এ withdrawal API বা payout route যোগ করা হচ্ছে না।** আগে workflow ও ledger arithmetic test করা হচ্ছে; provider integration ও নিরাপদ reservation transaction আলাদা reviewed কাজ হবে।
