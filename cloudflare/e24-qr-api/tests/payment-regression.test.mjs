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

test("public QR payment creation is demo-only and rejects invalid amounts", () => {
  const create = section("async function createDemoPayment(", "async function confirmDemoPayment(");
  assert.match(create, /PAYMENT_MODE[\\s\\S]*?\"DEMO\"/);
  assert.match(create, /LIVE_PAYMENT_PROVIDER_NOT_CONFIGURED/);
  assert.match(create, /amount < 1/);
  assert.match(create, /amount > 1000000/);
  assert.match(create, /Math\\.abs\\(amount \\* 100 - Math\\.round\\(amount \\* 100\\)\\)/);
  assert.match(create, /INVALID_PAYMENT_METHOD/);
  assert.match(create, /currency: \"BDT\"/);
});

test("payment intent and initial transaction are created atomically and as unique documents", () => {
  const create = section("async function createDemoPayment(", "async function confirmDemoPayment(");
  assert.match(create, /qrPaymentIntents\\/["+]\\s*id/);
  assert.match(create, /qrPaymentTransactions\\/["+]\\s*id/);
  assert.match(create, /currentDocument: \\{ exists: false \\}/);
  assert.match(create, /writes: \\[\\s*\\{ update: \\{ name, fields: encodeFields\\(intent\\) \\}/);
  assert.match(create, /update: \\{ name: txName, fields: encodeFields\\(pendingTransaction\\) \\}/);
  assert.match(create, /if \\(!response\\.ok\\) throw fail\\(\"PAYMENT_CREATE_FAILED\"/);
});

test("confirmation accepts only simulator outcomes and pending demo intents", () => {
  const confirm = section("async function confirmDemoPayment(", "function decodeCursor(");
  assert.match(confirm, /\[\\"SUCCESS\\", \\"FAILED\\", \\"PENDING\\"\]/);
  assert.match(confirm, /intent\\.mode !== \\"DEMO\\"/);
  assert.match(confirm, /intent\\.status !== \\"PENDING\\"/);
  assert.match(confirm, /currentDocument: \\{ updateTime: current\\.data\\.updateTime \\}/);
  assert.match(confirm, /currentDocument: \\{ exists: false \\}/);
  assert.match(confirm, /DEMO_ONLY_NO_REAL_MONEY/);
  assert.match(confirm, /PAYMENT_CONFIRM_FAILED/);
});

test("duplicate confirmation callbacks cannot overwrite an already-final payment", () => {
  const confirm = section("async function confirmDemoPayment(", "function decodeCursor(");
  const finalGuard = confirm.indexOf("if (intent.status !== \"PENDING\")");
  const pendingGuard = confirm.indexOf("if (outcome === \"PENDING\")");
  const cas = confirm.indexOf("currentDocument: { updateTime: current.data.updateTime }");
  assert.ok(finalGuard >= 0 && pendingGuard > finalGuard && cas > pendingGuard);
  assert.match(confirm, /if \\(!response\\.ok\\)[\\s\\S]*?latest = await firestore/);
  assert.match(confirm, /value\\.status !== \\"PENDING\\"/);
});

test("payment history is merchant-scoped, newest-first, and paginated safely", () => {
  const history = section("async function merchantTransactions(", "const LEDGER_ENTRY_TYPES");
  assert.match(history, /fieldPath: \\"ownerUid\\"/);
  assert.match(history, /value: \\{ stringValue: uid \\}/);
  assert.match(history, /direction: \\"DESCENDING\\"/);
  assert.match(history, /limit: pageSize \\+ 1/);
  assert.match(history, /nextCursor/);
  assert.match(history, /const \\{ ownerUid, \\.\\.\\.row \\}/);
});

test("public payment session and confirmation routes return demo payment receipts", () => {
  const routes = section("async function handle(request, env)", "export default");
  assert.match(routes, /public\\/pay\\/\(\[\^/\]\+\)\\/session/);
  assert.match(routes, /createDemoPayment\\(request, env, publicToken, reference\\)/);
  assert.match(routes, /public\\/pay\\/session\\/\(\[\^/\]\+\)\\/confirm/);
  assert.match(routes, /confirmDemoPayment\\(env, publicToken/);
});
