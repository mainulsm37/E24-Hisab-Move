# E24 Hisab QR API

Separate Cloudflare Worker for the QR application/KYC flow. It uses the existing Firebase project `e24-hisab` and a private Cloudflare R2 bucket. It does not modify the existing Admin, OTP, or SMS/payment Workers.

## Endpoints

- `GET /health` — configuration check (does not expose secrets).
- `POST /applications` — authenticated, verified-email user submits application fields and four base64 image data URLs: `nidFront`, `nidBack`, `selfie`, `businessPhoto`.
- `GET /applications/me` — signed-in user's application/status.
- `GET /admin/applications` — Main Admin or Full Admin list.
- `POST /admin/applications/:uid/review` — Main Admin or Full Admin review with `{"status":"APPROVED"|"REJECTED","note":"..." }`.
- `GET /documents/:uid/:type` — private document stream; owner or Main/Full Admin only.

Applications are stored in Firestore collection `qrApplications`; images are stored privately in R2. The full NID number is validated in memory and only its last four digits are stored in Firestore. Each image is limited to 3 MiB and the complete JSON request to 18 MiB. CORS rejects origins outside the configured allowlist (the `null` origin is retained for the app WebView). Limited Admin is not granted QR application review access. Approval creates an internal application reference only; it does not issue a payment QR. Real payment acquiring, settlement and withdrawals are not enabled by this API.

## Configure once in Cloudflare

1. Create a **private** R2 bucket named `e24-hisab-qr-kyc` (do not enable public access).
2. In Worker settings, add encrypted secret `FIREBASE_SERVICE_ACCOUNT` using the existing E24 Firebase project's service-account JSON. Use a least-privilege service account with Firestore access.
3. Confirm plain-text variables in `wrangler.toml`: `FIREBASE_PROJECT_ID`, `FIREBASE_API_KEY`, `ALLOWED_ORIGINS`.
4. From the repository root, deploy only this new Worker:

```powershell
npx wrangler deploy --config cloudflare/e24-qr-api/wrangler.toml
```

5. The Android and Pages QR modules now call `https://e24-qr-api.ah0788767.workers.dev` by default (you can override with `window.E24_QR_API_URL`). Check `https://e24-qr-api.ah0788767.workers.dev/health`. It must report all four configuration flags true.

## Important

- Do not deploy or modify the existing OTP, Admin, SMS-wallet, or payment Workers for this QR API setup.
- Do not make the R2 bucket public.
- The Android and Pages QR application forms and admin review UI are wired to this API using the current Firebase ID token. The worker must still be deployed and configured before live submission/status/review can work. Do not describe the current UI as a live application system.
- NID and selfie data are sensitive personal data. Restrict staff access, set a retention/deletion policy, and do not expose R2 object keys or public URLs.
