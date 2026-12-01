# E24 Hisab QR API

Separate Cloudflare Worker for the QR application/KYC flow. It uses the existing Firebase project for Firestore metadata and a **private Firebase Storage bucket** for the four KYC images. It does not modify the existing Admin, OTP, or SMS/payment Workers.

## Endpoints

- `GET /health` — configuration check (does not expose secrets).
- `POST /applications` — authenticated, verified-email user submits application fields and four base64 image data URLs: `nidFront`, `nidBack`, `selfie`, `businessPhoto`.
- `GET /applications/me` — signed-in user's application/status.
- `GET /admin/applications` — Main Admin or Full Admin list.
- `POST /admin/applications/:uid/review` — Main Admin or Full Admin review with `{"status":"APPROVED"|"REJECTED","note":"..." }`.
- `GET /documents/:uid/:type` — private document stream; owner or Main/Full Admin only.

Applications are stored in Firestore collection `qrApplications`; images are stored in Firebase Storage using the Worker service account. The full NID number is validated in memory and only its last four digits are stored in Firestore. Each image is limited to 3 MiB and the complete JSON request to 18 MiB. CORS rejects origins outside the configured allowlist (the `null` origin is retained for the app WebView). Limited Admin is not granted QR application review or document access. Approval creates an internal application reference only; it does not issue a payment QR. Real payment acquiring, settlement and withdrawals are not enabled by this API.

## Firebase setup (do this later, when ready)

1. Enable Firebase Storage for the intended Firebase project and create/select its default bucket. Firebase may require the project to be on the Blaze plan with a billing account for Cloud Storage access; do not proceed if you want to remain strictly on Spark.
2. Copy the exact bucket name from Firebase Console → Storage. Common formats are `PROJECT_ID.firebasestorage.app` or `PROJECT_ID.appspot.com`.
3. Deploy the root `storage.rules` (or configure your Firebase project to use that file). These rules deny all direct client reads/writes. QR files are accessed only through the authenticated Worker.
4. Give the Worker service account bucket-level `Storage Object Admin` access (or a custom role with object create, read, update metadata and delete permissions). Keep its Firestore access as narrowly scoped as possible.
5. Set the non-secret Worker variable `FIREBASE_STORAGE_BUCKET` to the exact bucket name in `cloudflare/e24-qr-api/wrangler.toml` or the Worker dashboard.
6. Keep `FIREBASE_SERVICE_ACCOUNT` as an encrypted Worker secret. Never commit the JSON or private key.

## Deploy only this Worker

From the repository root:

```powershell
npx wrangler login
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT --config cloudflare/e24-qr-api/wrangler.toml
npx wrangler deploy --config cloudflare/e24-qr-api/wrangler.toml
```

The Android and Pages QR modules call `https://e24-qr-api.ah0788767.workers.dev` by default (override with `window.E24_QR_API_URL`). Check `/health`; it must report `firebaseApiKey`, `firebaseProjectId`, `serviceAccount`, and `firebaseStorageBucket` as true.

## Important

- The Storage bucket must remain private; do not enable public access or expose object URLs/keys.
- Firebase Storage Rules do not constrain the Worker service account; protect the Worker secret and its IAM permissions.
- NID and selfie data are sensitive. Restrict staff access, set a retention/deletion policy, and never log image data or full NID numbers.
- Do not deploy or modify the existing OTP, Admin, SMS-wallet, or payment Workers for this QR API setup.
- The Worker must be deployed and configured before live submission/status/review can work. Do not describe the current UI as a live application system until it has been tested end-to-end.
