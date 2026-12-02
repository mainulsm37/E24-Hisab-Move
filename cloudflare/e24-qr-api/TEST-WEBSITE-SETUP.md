# E24 Hisab QR Test Website

This branch is an isolated website preview for the QR Demo Payments D1 work.

## Isolation
- Website branch: `feature/qr-demo-payments-d1-test-site`
- QR API: `https://e24-qr-api-test.ah0788767.workers.dev`
- D1 database: `e24-qr-payments-test`
- The production GitHub Pages site and production Worker are not deployed or modified by this setup.
- The app still uses the existing Firebase project for sign-in, QR application records, and approved merchant checks. Do not use real customer/NID documents or production-sensitive test data.

## Create a separate Cloudflare Pages project

In Cloudflare Dashboard:
1. Open **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
2. Select repository `mainulsm37/E24-Hisab-Move`.
3. Set the production branch to `feature/qr-demo-payments-d1-test-site`.
4. Set the build command to:

```sh
bash scripts/build_liveness_assets.sh && python3 scripts/sync_shared_js.py && mkdir -p site && cp -R docs/. site/ && python3 scripts/assemble_pages.py --source-dir docs --output-file site/index.html
```

5. Set the build output directory to `site`.
6. Name the Pages project `e24-hisab-qr-test-site` (expected URL: `https://e24-hisab-qr-test-site.pages.dev`).
7. Save and deploy.

## Allow the test website in the Test Worker

After Cloudflare confirms the actual Pages URL, add that exact origin to the local Test Worker `cloudflare/e24-qr-api/wrangler.toml` value for `ALLOWED_ORIGINS`, preserving existing entries. Then deploy only from the Test Worker folder with the test Worker config/name `e24-qr-api-test`.

Do not add the test origin to the production Worker.

## Test limitations
- The page is configured to call the Test Worker, not the production QR Worker.
- Demo payment records are written to the Test D1 database.
- Firebase Authentication and QR application/merchant verification still use the existing Firebase project. This is not a fully isolated Firebase staging environment.
- Do not test with real payments or sensitive identity documents.
