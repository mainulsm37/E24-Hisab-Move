import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../src/index.js", import.meta.url), "utf8");

function section(start, end) {
  const from = source.indexOf(start);
  assert.notEqual(from, -1, `Missing section: ${start}`);
  const to = source.indexOf(end, from + start.length);
  assert.notEqual(to, -1, `Missing section boundary: ${end}`);
  return source.slice(from, to);
}

test("QR payment creation is demo-only and validates amount, currency, and method", () => {
  const create = section("async function createDemoPayment(", "async function confirmDemoPayment(");
  for (const expected of [
    'env.PAYMENT_MODE || "DEMO"', 'LIVE_PAYMENT_PROVIDER_NOT_CONFIGURED',
    'amount < 1', 'amount > 1000000', 'Math.round(amount * 100)',
    'INVALID_PAYMENT_AMOUNT', 'INVALID_PAYMENT_METHOD', 'currency: "BDT"',
    'mode: "DEMO"'
  ]) assert.ok(create.includes(expected), `Missing payment guard: ${expected}`);
});

test("payment intent and transaction are committed together with create-only semantics", () => {
  const create = section("async function createDemoPayment(", "async function confirmDemoPayment(");
  for (const expected of [
    'qrPaymentIntents/', 'qrPaymentTransactions/', 'currentDocument: { exists: false }',
    'fields: encodeFields(intent)', 'fields: encodeFields(pendingTransaction)',
    'writes: [', 'PAYMENT_CREATE_FAILED'
  ]) assert.ok(create.includes(expected), `Missing atomic-create contract: ${expected}`);
});

test("confirmation only processes pending demo intents and allowed simulator outcomes", () => {
  const confirm = section("async function confirmDemoPayment(", "function decodeCursor(");
  for (const expected of [
    '"SUCCESS", "FAILED", "PENDING"', 'intent.mode !== "DEMO"',
    'intent.status !== "PENDING"', 'currentDocument: { updateTime: current.data.updateTime }',
    'currentDocument: { exists: false }', 'DEMO_ONLY_NO_REAL_MONEY',
    'PAYMENT_CONFIRM_FAILED'
  ]) assert.ok(confirm.includes(expected), `Missing confirmation guard: ${expected}`);
});

test("duplicate callbacks preserve final status and use compare-and-set", () => {
  const confirm = section("async function confirmDemoPayment(", "function decodeCursor(");
  const finalGuard = confirm.indexOf('if (intent.status !== "PENDING")');
  const pendingOutcome = confirm.indexOf('if (outcome === "PENDING")');
  const compareAndSet = confirm.indexOf("currentDocument: { updateTime: current.data.updateTime }");
  assert.ok(finalGuard >= 0 && pendingOutcome > finalGuard && compareAndSet > pendingOutcome);
  assert.ok(confirm.includes("latest = await firestore"));
  assert.ok(confirm.includes('value.status !== "PENDING"'));
});

test("merchant payment history is owner-scoped, newest-first, and paginated", () => {
  const history = section("async function merchantTransactions(", "const LEDGER_ENTRY_TYPES");
  for (const expected of [
    'fieldPath: "ownerUid"', 'value: { stringValue: uid }',
    'direction: "DESCENDING"', 'limit: pageSize + 1',
    'nextCursor', 'const { ownerUid, ...row }'
  ]) assert.ok(history.includes(expected), `Missing history contract: ${expected}`);
});

test("public session and confirmation routes call the demo simulator", () => {
  const routes = section("async function handle(request, env)", "export default");
  for (const expected of [
    'url.pathname.match(/^\\/public\\/pay\\/([^/]+)\\/session$/)',
    'createDemoPayment(request, env, publicToken, reference)',
    'url.pathname.match(/^\\/public\\/pay\\/session\\/([^/]+)\\/confirm$/)',
    'confirmDemoPayment(env, publicToken'
  ]) assert.ok(routes.includes(expected), `Missing public route: ${expected}`);
});
