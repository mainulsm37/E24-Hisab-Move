# E24 Hisab QR API

Separate Cloudflare Worker for the QR application/KYC flow. It uses the existing Firebase project `e24-hisab` and stores the four QR KYC images in Firestore, using the same data-URL approach already used for profile photos. It does not require Cloudflare R2 or Firebase Storage and does not modify the existing Admin, OTP, or SMS/payment Workers.

## Endpoints

- `GET /public/qr/:reference` — public lookup of an issued business identity QR (returns limited business details only).\n- `POST /customer-links` — authenticated creation of a random, unguessable customer statement link for one customer.\n- `GET /public/customer-statement/:token` — public, read-only statement for only the customer attached to that link.
- `GET /health` — configuration check (does not expose secrets).
- `POST /applications` — authenticated, verified-email user submits application fields and four base64 image data URLs: `nidFront`, `nidBack`, `selfie`, `businessPhoto`.
- `GET /applications/me` — signed-in user's application/status.
- `GET /admin/applications` — Main Admin or Full Admin list.
- `POST /admin/applications/:uid/review` — Main Admin or Full Admin review with `{"status":"APPROVED"|"REJECTED","note":"..." }`.
- `GET /documents/:uid/:type` — private document stream; owner or Main/Full Admin only.

Application metadata is stored in Firestore collection `qrApplications`. Each image is stored as a data URL in its own `qrApplicationDocuments` document to stay below Firestore's 1 MiB per-document limit. Each image data URL is limited to 600,000 characters and decoded image bytes to 450 KiB. The frontend compresses images before upload. The full NID number is validated in memory and only its last four digits are stored in application metadata. The complete JSON request is limited to 18 MiB. CORS rejects origins outside the configured allowlist (the `null` origin is retained for the app WebView). Limited Admin is not granted QR application review or document access.

Public customer statement links are stored in the `customerPublicLinks` collection with a 192-bit random token. The public endpoint returns only that customer's name/phone, the business name/phone, due amount, transaction rows and configured payment method labels; it never returns the full account data, other customers, profile photo, or account credentials. Treat the link as private: anyone who receives it can view that customer's statement. To disable a link, set its `active` field to `false` in Firestore. The public page is `https://mainulsm37.github.io/E24-Hisab-Move/public-statement.html`; its base URL is configured by `PUBLIC_STATEMENT_BASE_URL` in `wrangler.toml`.\n\nThe Worker uses the existing Firebase service account for Firestore access. It verifies Firebase ID tokens and checks ownership/role before returning image bytes. Image data URLs are never returned in application-list/status responses. Approval creates an internal application reference only; it does not issue a payment QR. Real payment acquiring, settlement and withdrawals are not enabled by this API.

## Configure and deploy only this Worker

1. No R2 bucket or Firebase Storage bucket is needed.
2. Ensure the Worker service account has Firestore data access (for example, the required Cloud Datastore/Firestore role).
3. Add encrypted Worker secret `FIREBASE_SERVICE_ACCOUNT` using the existing E24 Firebase project's service-account JSON. Never commit the JSON/private key.
4. Confirm `FIREBASE_PROJECT_ID`, `FIREBASE_API_KEY`, and `ALLOWED_ORIGINS` in `wrangler.toml`.
5. From the repository root, deploy:

```powershell
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT --config cloudflare/e24-qr-api/wrangler.toml
npx wrangler deploy --config cloudflare/e24-qr-api/wrangler.toml
```

The Android and Pages QR modules call `https://e24-qr-api.ah0788767.workers.dev` by default (override with `window.E24_QR_API_URL`). Check `/health`; `firebaseApiKey`, `firebaseProjectId`, `serviceAccount`, and `firestoreImageStorage` must be true.

## Important

- Do not deploy or modify the existing OTP, Admin, SMS-wallet, or payment Workers for this QR API setup.
- No public image URLs or bucket permissions are used. KYC image data is returned only through the authenticated Worker route.
- Firestore has a 1 MiB limit per document, so large images are compressed/rejected and each image uses its own document.
- NID and selfie data are sensitive. Restrict Firestore access, set a retention/deletion policy, and never log image data or full NID numbers.
- The Worker must be deployed and tested end-to-end before live submission/status/review can work.
