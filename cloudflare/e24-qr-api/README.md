# E24 Hisab QR API

Separate Cloudflare Worker for the QR application/KYC flow. It uses the existing Firebase project's **Firestore** for application metadata and private image data, matching the app's existing `profilePhotoData` approach. It does not require a Firebase Storage bucket and does not modify the existing Admin, OTP, or SMS/payment Workers.

## Endpoints

- `GET /health` — configuration check (does not expose secrets).
- `POST /applications` — authenticated, verified-email user submits application fields and four base64 image data URLs: `nidFront`, `nidBack`, `selfie`, `businessPhoto`.
- `GET /applications/me` — signed-in user's application/status.
- `GET /admin/applications` — Main Admin or Full Admin list.
- `POST /admin/applications/:uid/review` — Main Admin or Full Admin review with `{"status":"APPROVED"|"REJECTED","note":"..." }`.
- `GET /documents/:uid/:type` — private document stream; owner or Main/Full Admin only.

Application metadata is stored in `qrApplications`. Each image is stored as a data URL in its own `qrApplicationDocuments` Firestore document so the images do not all inflate one document beyond Firestore's 1 MiB document limit. Each image data URL is limited to 600,000 characters (and decoded bytes to 450 KiB). The full NID number is validated in memory and only its last four digits are stored in application metadata. The complete JSON request is limited to 18 MiB. CORS rejects origins outside the configured allowlist (the `null` origin is retained for the app WebView). Limited Admin is not granted QR application review or document access.

The Worker uses the existing Firebase service account for Firestore access. It verifies Firebase ID tokens and checks ownership/role before returning image bytes. Image data URLs are never returned in application-list/status responses. Approval creates an internal application reference only; it does not issue a payment QR. Real payment acquiring, settlement and withdrawals are not enabled by this API.

## Required configuration

1. Use the existing Firebase project `e24-hisab`; no Storage bucket or Firebase Storage billing setup is needed for QR image storage.
2. Ensure the Worker service account has the required Firestore data access.
3. Set `FIREBASE_SERVICE_ACCOUNT` as an encrypted Cloudflare Worker secret. Never commit the JSON or private key.
4. Keep `FIREBASE_API_KEY`, `FIREBASE_PROJECT_ID`, and `ALLOWED_ORIGINS` configured in `wrangler.toml` or Worker settings.

## Deploy only this Worker

From the repository root:

```powershell
npx wrangler login
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT --config cloudflare/e24-qr-api/wrangler.toml
npx wrangler deploy --config cloudflare/e24-qr-api/wrangler.toml
```

The Android and Pages QR modules call `https://e24-qr-api.ah0788767.workers.dev` by default (override with `window.E24_QR_API_URL`). Check `/health`; `firebaseApiKey`, `firebaseProjectId`, and `serviceAccount` must be true.

## Privacy and limitations

- No Firebase Storage bucket, R2 bucket, public image URL, or bucket permission is used.
- Firestore's 1 MiB per-document limit is why each image has its own document. Large images are rejected; the frontend compresses images before upload.
- KYC images are sensitive. Keep Firestore access restricted, do not log image data or full NID numbers, and define a retention/deletion policy.
- The Worker service account must be protected. Server-side Firestore access is governed by IAM/service-account credentials, not client Firestore rules.
- Do not deploy or modify the existing OTP, Admin, SMS-wallet, or payment Workers for this QR API setup.
- The Worker must be deployed and configured before live submission/status/review can work. Do not describe the current UI as a live application system until it has been tested end-to-end.
