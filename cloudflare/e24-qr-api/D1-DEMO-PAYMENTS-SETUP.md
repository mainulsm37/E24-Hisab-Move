# QR Demo Payments on Cloudflare D1

This adds an optional D1 storage path for **new Demo Payment intents, confirmations, and merchant Payment History**. The existing Firebase Auth, QR application/KYC records, issued QR account lookup, and admin application review remain unchanged.

## One-time setup (not performed by this code change)

1. Create or select the intended Cloudflare D1 database.
2. In the Cloudflare Worker `e24-qr-api`, add a D1 binding named exactly `QR_PAYMENTS_DB` and point it to that database.
3. Apply `migrations/0001_qr_demo_payments.sql` to that same database.
4. Check `GET /health`; `configured.d1Payments` must be `true`.
5. Deploy this Worker only after the binding and schema are ready, with the user's separate deployment approval.

Example SQL migration command (replace the database name with the actual database):
```powershell
npx wrangler d1 execute e24-qr-payments --remote --file cloudflare/e24-qr-api/migrations/0001_qr_demo_payments.sql
```

Dashboard binding:
- Variable name: `QR_PAYMENTS_DB`
- Type: D1 database
- Database: the intended QR payments database

## Runtime behavior and compatibility

- When `QR_PAYMENTS_DB` is present, new Demo Payment rows and confirmations use D1; merchant Payment History reads the latest 100 rows from D1, filtered by the authenticated merchant UID.
- When the binding is absent, the Worker retains the existing Firestore Demo Payment behavior. This avoids breaking the current service before D1 setup is complete.
- QR account validation and the merchant's approved-application check remain on Firestore.
- Existing Firestore payment records are not deleted, rewritten, or automatically migrated. D1 history contains payments created after D1 is enabled; legacy Firestore history remains in Firestore and needs a separately approved migration plan if it must be consolidated.
- The frontend API endpoint and response shape remain unchanged; no UI redesign is required.

## Safety

- This is Demo-only storage. It does not process real money, create settlement records, or enable live payment acquiring.
- D1 is not a replacement for Firebase Auth or QR KYC data.
- Never put provider credentials or service-account keys in this database or in Git.
