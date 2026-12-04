import test from "node:test";
import assert from "node:assert/strict";
import { assertLedgerAmount, summarizeLiveLedgerEntries } from "./index.js";

const row = (type, amountPaisa, ownerUid = "merchant-1", mode = "LIVE") => ({
  type, amountPaisa, ownerUid, mode
});

test("ledger accepts only non-zero safe integer paisa amounts", () => {
  assert.equal(assertLedgerAmount(12500), 12500);
  assert.equal(assertLedgerAmount(-250), -250);
  for (const value of [0, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, "100"]) {
    assert.throws(() => assertLedgerAmount(value), /LEDGER_AMOUNT_INVALID/);
  }
});

test("summary separates receivable from settled and paid-out funds", () => {
  const summary = summarizeLiveLedgerEntries([
    row("PAYMENT_CREDIT", 10000),
    row("PROCESSING_FEE", 250),
    row("REFUND_DEBIT", 500),
    row("CHARGEBACK_DEBIT", 100),
    row("SETTLEMENT_RELEASE", 6000),
    row("PAYOUT_DEBIT", 1000),
    row("PAYOUT_REVERSAL", 200)
  ], "merchant-1");
  assert.equal(summary.grossPaisa, 10000);
  assert.equal(summary.feePaisa, 250);
  assert.equal(summary.refundPaisa, 500);
  assert.equal(summary.chargebackPaisa, 100);
  assert.equal(summary.netReceivablePaisa, 9150);
  assert.equal(summary.settledPaisa, 6000);
  assert.equal(summary.paidOutPaisa, 800);
  assert.equal(summary.availablePaisa, 5200);
  assert.equal(summary.withdrawablePaisa, 0);
  assert.equal(summary.withdrawableAmount, 0);
});

test("summary ignores other merchants and DEMO entries", () => {
  const summary = summarizeLiveLedgerEntries([
    row("PAYMENT_CREDIT", 9000, "merchant-2"),
    row("PAYMENT_CREDIT", 7000, "merchant-1", "DEMO"),
    row("SETTLEMENT_RELEASE", 3000)
  ], "merchant-1");
  assert.equal(summary.entryCount, 1);
  assert.equal(summary.grossPaisa, 0);
  assert.equal(summary.settledPaisa, 3000);
});

test("summary rejects unknown entry types and unsafe totals", () => {
  assert.throws(() => summarizeLiveLedgerEntries([
    row("UNKNOWN_TYPE", 100)
  ], "merchant-1"), /MERCHANT_LEDGER_ENTRY_INVALID/);
  assert.throws(() => summarizeLiveLedgerEntries([
    row("PAYMENT_CREDIT", Number.MAX_SAFE_INTEGER),
    row("PAYMENT_CREDIT", 1)
  ], "merchant-1"), /MERCHANT_LEDGER_TOTAL_OVERFLOW/);
  assert.throws(() => summarizeLiveLedgerEntries([
    row("PAYOUT_REVERSAL", 100)
  ], "merchant-1"), /MERCHANT_LEDGER_TOTAL_OVERFLOW/);
  assert.throws(() => summarizeLiveLedgerEntries([
    row("SETTLEMENT_RELEASE", -Number.MAX_SAFE_INTEGER),
    row("PAYOUT_DEBIT", Number.MAX_SAFE_INTEGER)
  ], "merchant-1"), /MERCHANT_LEDGER_TOTAL_OVERFLOW/);
});
