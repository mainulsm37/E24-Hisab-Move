import test from "node:test";
import assert from "node:assert/strict";
import { confirmDemoPayment, paymentAmountPaisa } from "../src/index.js";

function encodeValue(value) {
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "number") return Number.isInteger(value)
    ? { integerValue: String(value) } : { doubleValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (value === null || value === undefined) return { nullValue: null };
  throw new TypeError("Unsupported test Firestore value");
}
function encodeFields(fields) {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, encodeValue(value)]));
}
function decodeValue(value) {
  if ("stringValue" in value) return value.stringValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return Number(value.doubleValue);
  if ("booleanValue" in value) return value.booleanValue;
  if ("nullValue" in value) return null;
  return undefined;
}
function decodeFields(fields) {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, decodeValue(value)]));
}

test("balance uses canonical integer poisha and rejects inconsistent amount fields", () => {
  assert.equal(paymentAmountPaisa({ amount: 123.45, amountMinor: 12345 }), 12345);
  assert.equal(paymentAmountPaisa({ amount: 12.34 }), 1234, "legacy records remain readable");
  assert.throws(
    () => paymentAmountPaisa({ amount: 123.45, amountMinor: 12346 }),
    /MERCHANT_BALANCE_PAYMENT_AMOUNT_MISMATCH/
  );
  assert.throws(
    () => paymentAmountPaisa({ amount: 1, amountMinor: 1.5 }),
    /MERCHANT_BALANCE_INVALID_PAYMENT/
  );
});

test("concurrent duplicate Firestore confirmations commit only once and keep intent/history aligned", async () => {
  const paymentId = "E24PAY-0123456789ABCDEF0123456789ABCDEF";
  const intentPath = "/documents/qrPaymentIntents/" + paymentId;
  const transactionPath = "/documents/qrPaymentTransactions/" + paymentId;
  let updateTime = "2026-12-07T00:00:00.000000Z";
  let intent = {
    paymentId, mode: "DEMO", status: "PENDING", amount: 123.45, amountMinor: 12345,
    currency: "BDT", method: "BKASH_DEMO", ownerUid: "merchant-test",
    businessName: "Integration Test Merchant", createdAt: "2026-12-07T00:00:00.000Z"
  };
  let transaction = null;
  let acceptedCommits = 0;
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url.endsWith("/documents:commit")) {
      const request = JSON.parse(init.body);
      const writes = request.writes || [];
      const intentWrite = writes[0];
      if (!intentWrite || intentWrite.currentDocument?.updateTime !== updateTime) {
        return new Response(JSON.stringify({ error: { status: "ABORTED" } }), { status: 409 });
      }
      const updatedIntent = decodeFields(intentWrite.update.fields);
      if (intent.status !== "PENDING" || updatedIntent.status !== "SUCCESS") {
        return new Response(JSON.stringify({ error: { status: "ABORTED" } }), { status: 409 });
      }
      intent = updatedIntent;
      updateTime = "2026-12-07T00:00:01.000000Z";
      transaction = decodeFields(writes[1].update.fields);
      acceptedCommits += 1;
      return new Response(JSON.stringify({ writeResults: [{ updateTime }] }), { status: 200 });
    }
    if (url.endsWith(intentPath)) {
      return new Response(JSON.stringify({
        name: "projects/test/databases/(default)" + intentPath,
        fields: encodeFields(intent), updateTime
      }), { status: 200 });
    }
    if (url.endsWith(transactionPath)) {
      if (!transaction) return new Response(JSON.stringify({ error: { status: "NOT_FOUND" } }), { status: 404 });
      return new Response(JSON.stringify({
        name: "projects/test/databases/(default)" + transactionPath,
        fields: encodeFields(transaction), updateTime
      }), { status: 200 });
    }
    throw new Error("Unexpected Firestore test request: " + url);
  };

  try {
    const results = await Promise.all([
      confirmDemoPayment({ FIREBASE_PROJECT_ID: "test" }, "test-token", paymentId, "SUCCESS"),
      confirmDemoPayment({ FIREBASE_PROJECT_ID: "test" }, "test-token", paymentId, "SUCCESS")
    ]);
    assert.equal(acceptedCommits, 1, "only one compare-and-set commit may win");
    assert.equal(intent.status, "SUCCESS");
    assert.equal(transaction.status, "SUCCESS");
    assert.equal(transaction.paymentId, paymentId);
    assert.equal(transaction.amountMinor, 12345);
    assert.deepEqual(results.map(result => result.payment.status), ["SUCCESS", "SUCCESS"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
