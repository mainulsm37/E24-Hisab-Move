import test from "node:test";
import assert from "node:assert/strict";
import { calculatePublicStatementBalances } from "../src/index.js";

test("public statement keeps a positive customer due as due", () => {
  const result = calculatePublicStatementBalances([
    { type: "বাকি", amount: 500, paid: 100, date: "2026-12-01" },
    { type: "জমা", amount: 150, date: "2026-12-02" }
  ]);
  assert.equal(result.due, 250);
  assert.equal(result.advance, 0);
  assert.equal(result.rows[0].balance, 250);
  assert.equal(result.rows[0].advance, 0);
});

test("public statement shows overpayment as advance instead of hiding it at zero", () => {
  const result = calculatePublicStatementBalances([
    { type: "বাকি", amount: 200, paid: 0, date: "2026-12-01" },
    { type: "জমা", amount: 350, date: "2026-12-02" }
  ]);
  assert.equal(result.due, 0);
  assert.equal(result.advance, 150);
  assert.equal(result.rows[0].balance, 0);
  assert.equal(result.rows[0].advance, 150);
});

test("public statement carries an earlier advance forward against later credit sales", () => {
  const result = calculatePublicStatementBalances([
    { type: "জমা", amount: 300, date: "2026-12-01" },
    { type: "বাকি", amount: 200, paid: 0, date: "2026-12-02" },
    { type: "বাকি", amount: 150, paid: 0, date: "2026-12-03" }
  ]);
  assert.equal(result.due, 50);
  assert.equal(result.advance, 0);
  assert.deepEqual(result.rows.map(row => ({ due: row.balance, advance: row.advance })), [
    { due: 50, advance: 0 },
    { due: 0, advance: 100 },
    { due: 0, advance: 300 }
  ]);
});
