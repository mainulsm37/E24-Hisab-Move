# Firestore Daily Read Optimization — Project Note

**Short Code:** `E24-READ-AUDIT-01`  
**Status:** PARKED / NOT STARTED  
**Branch:** `main`  
**Scope:** Web + Android APK source, plus the related Cloudflare Workers.

## Goal
Find and reduce the recurring Firestore document reads that cause the project's daily read quota to run out repeatedly (not only on one particular day).

## Findings to investigate
1. **Admin recharge polling:** `docs/js/notification.js` calls the recharge status check every 30 seconds. For admins it also calls `e24RenderAdminRechargeRequests()` every 30 seconds.
2. **Admin recharge Worker scan:** `cloudflare/e24-hisab-admin/src/index.js`, route `GET /admin/recharge`, lists all users and then reads each user's ledger, profile, and `smsRechargeRequests` subcollection. This can multiply reads by the number of users and is the highest-priority suspected source.
3. **Regular-user polling:** the same 30-second notification poll reads `users/{uid}/data/main`.
4. **QR application refresh:** `cloudflare/e24-qr-api/src/index.js` has `GET /applications/me` and `GET /admin/applications`; frontend event wiring may trigger duplicate refreshes.
5. **Legacy QR account fallback:** payment session creation can scan up to 10 pages of `qrApplications` when an old `qrAccounts` document has no `ownerUid`.
6. **Other reads:** admin user lists, role lookups, QR document retrieval, and payment settings should be reviewed for frequency and pagination.

## Planned work (when resumed)
- Map every Firestore read/write in all active Workers and frontend code; distinguish one-time reads from polling and repeated scans.
- Replace the all-users recharge scan with a safe indexed request query or a migration-compatible data model. Preserve visibility of existing pending requests.
- Reduce/stop polling when the app is hidden or the relevant panel is inactive; consider a longer interval and refresh-on-demand. Keep notification behavior understandable.
- Prevent duplicate QR application refresh calls and add pagination to large admin lists.
- Migrate/repair legacy QR account ownership safely so old records do not repeatedly trigger collection scans.
- Keep Web and APK copies synchronized.
- Preserve authentication, authorization, Wallet balances, ledger data, and approval/cancellation rules. Do not weaken security to save reads.
- Add request/read instrumentation where feasible and verify with Firebase usage metrics before/after.

## Safety boundaries
- Do not change Firestore Security Rules, Firebase project/database, Cloudflare secrets/variables, or deploy any Worker without explicit authorization.
- Do not delete, rewrite, or migrate existing user/recharge/payment data without explicit authorization and a backup plan.
- Do not assume the 30-second polling is the only cause. Confirm actual usage in Firebase/Google Cloud metrics.
- The QR merchant transaction query optimization already present in the current main branch should be retained.

## Completion criteria
- A documented read map for active frontend and Worker paths.
- Safe code changes tested for Web and APK parity.
- Existing pending recharge requests and QR/payment history remain accessible.
- Before/after Firestore read metrics reviewed over a representative period.
- Worker deployment remains a separate, user-controlled step.

## Resume instruction
When the user says **`E24-READ-AUDIT-01`**, resume this parked task from the current `main` branch, re-check the latest code before editing, and complete the full Read optimization audit and implementation.
