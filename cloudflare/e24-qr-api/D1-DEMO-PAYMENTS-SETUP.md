# QR Demo Payments on Cloudflare D1

This change moves **new Demo Payment intents, confirmations, and merchant payment history** from Firestore to Cloudflare D1. QR application/KYC records, issued QR account lookup, identity verification, and admin application review remain on the existing Firebase setup.

## Required one-time setup (not performed by this code change)

1. Create a Cloudflare D1 database, for example `e24-qr-payments`.
2. In the Cloudflare Worker `e24-qr-api`, add a D1 binding named exactly `QR_PAYMENTS_DB` pointing to that database.
3. Apply `migrations/0001_qr_demo_payments.sql` using Wrangler or the Cloudflare dashboard SQL console.
4. Deploy this Worker version only after the binding and schema are ready.
5. Check `GET /health`; `configured.d1Payments` must be `true`.

Example Wrangler commands (run from repository root after replacing the database name/ID as appropriate):

```powershell
npx wrangler d1 create e24-qr-payments
npx wrangler d1 execute e24-qr-payments --remote --file cloudflare/e24-qr-api/migrations/0001_qr_demo_payments.sql
```

Then add the returned D1 database binding in the Worker dashboard:
- Variable name: `QR_PAYMENTS_DB`
- Type: D1 database
- Database: the database created above

## Data and compatibility

- Existing Firestore payment records are not deleted or migrated.
- New Demo Payment sessions are inserted into D1 with `PENDING` status.
- Confirmation updates that same row to `SUCCESS` or `FAILED`; a conditional update prevents two concurrent confirmations from overwriting one another.
- Merchant history reads up to the latest 100 rows from D1, filtered by the authenticated merchant UID.
- The frontend endpoint and response shape remain unchanged, so no QR UI rewrite is required.
- The existing Firebase Auth email verification and Firestore QR-account/application checks remain in place. Therefore this change removes Firestore reads/writes for payment intent creation, confirmation, and merchant transaction listing, but it does **not** make the entire QR/KYC system Firebase-free.
- The legacy QR-account fallback may still read the QR applications collection if an issued account has no `ownerUid`.

## Safety

This is Demo-only storage. It does not process real money, create settlement records, or enable live payment acquiring. Do not use this table as a real-money ledger.
