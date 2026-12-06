import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const rules = await readFile(new URL("../../../../firestore.rules", import.meta.url), "utf8");

test("browser clients cannot read or write admin role records", () => {
  assert.match(rules, /match \/adminRoles\/\{adminUid\}[\s\S]*?allow read, write: if false;/);
});

test("browser clients cannot write SMS recharge request documents", () => {
  assert.match(rules, /match \/smsRechargeRequests\/\{requestId\}[\s\S]*?allow write: if false;/);
});

test("user profile reads are owner-scoped while listing requires Full/Main Admin", () => {
  assert.match(rules, /allow get: if signedIn\(\) && \(request\.auth\.uid == userId \|\| canManageUser\(userId\)\);/);
  assert.match(rules, /allow list: if isFullAdmin\(\);/);
});

test("only Full/Main Admin can manage another user's ledger", () => {
  assert.match(rules, /function canManageUser\(userId\) \{\s*return isFullAdmin\(\);/);
  assert.match(rules, /function isFullAdmin\(\) \{\s*return isMainAdmin\(\) \|\| hasAdminRole\('full'\);/);
});

test("unverified non-admin users cannot create or update profiles", () => {
  assert.match(rules, /request\.auth\.uid == userId\s*&& \(isMainAdmin\(\) \|\| request\.auth\.token\.email_verified == true\)/);
});

test("SMS Wallet and recharge request fields cannot be changed by browser ledger updates", () => {
  assert.match(rules, /smsWalletFieldsUnchangedOrInitialized\(\)/);
  assert.match(rules, /!request\.resource\.data\.diff\(resource\.data\)\.affectedKeys\(\)\.hasAny\(\['smsRechargeRequests'\]\)/);
});
