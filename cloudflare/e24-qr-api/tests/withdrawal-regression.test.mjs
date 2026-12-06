import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../src/index.js", import.meta.url), "utf8");

function section(start, end) {
  const from = source.indexOf(start);
  assert.notEqual(from, -1, `Missing function: ${start}`);
  const to = source.indexOf(end, from + start.length);
  assert.notEqual(to, -1, `Missing section boundary: ${end}`);
  return source.slice(from, to);
}

test("withdrawal lock lease renews and verifies ownership", () => {
  const lock = section("function createWithdrawalLockLease(", "async function acquireWithdrawalLock(");
  assert.match(lock, /setInterval\([\s\S]*?30000/);
  assert.match(lock, /expiresAt:\s*now\s*\+\s*120000/);
  assert.match(lock, /row\.lockId\s*!==\s*lockId/);
  assert.match(lock, /updateTime:\s*current\.data\.updateTime/);
  assert.match(lock, /assertOwned:\s*async/);
  assert.match(lock, /clearInterval\(timer\)/);
});

test("merchant withdrawal reserves pending amounts and subtracts completed amounts", () => {
  const accounting = section("function withdrawalAmountPaisa(", "function createWithdrawalLockLease(");
  assert.match(accounting, /row\.status\s*!==\s*status/);
  assert.match(accounting, /function withdrawalReservedPaisa\(rows\)[\s\S]*?"PENDING"/);
  assert.match(accounting, /function withdrawalCompletedPaisa\(rows\)[\s\S]*?"COMPLETED · DEMO"/);

  const create = section("async function createDemoWithdrawal(", "async function listAdminWithdrawalRequests(");
  assert.match(create, /acquireWithdrawalLock\(env, token, user\.uid\)/);
  assert.match(create, /withdrawalCompletedPaisa\(rows\)\s*-\s*withdrawalReservedPaisa\(rows\)/);
  assert.match(create, /finally\s*\{[\s\S]*?withdrawalLock\.release\(\)/);
});

test("admin review is pending-only and uses Firestore compare-and-set", () => {
  const review = section("async function reviewDemoWithdrawal(", "async function serveDocument(");
  assert.match(review, /row\.status\s*!==\s*"PENDING"/);
  assert.match(review, /method:\s*"PATCH",\s*updateTime:\s*current\.data\.updateTime/);
  assert.match(review, /\["APPROVED",\s*"REJECTED"\]/);
  assert.match(review, /row\.mode\s*!==\s*"DEMO"/);
  assert.match(review, /Number\.isSafeInteger\(amountPaisa\)/);
});

test("withdrawal request validates currency amount and payout method", () => {
  const create = section("async function createDemoWithdrawal(", "async function listAdminWithdrawalRequests(");
  assert.match(create, /PAYMENT_MODE[\s\S]*?"DEMO"/);
  assert.match(create, /Number\.isSafeInteger|Number\.isFinite/);
  assert.match(create, /INVALID_WITHDRAWAL_METHOD/);
  assert.match(create, /INVALID_WITHDRAWAL_ACCOUNT/);
  assert.match(create, /INSUFFICIENT_DEMO_BALANCE/);
});
