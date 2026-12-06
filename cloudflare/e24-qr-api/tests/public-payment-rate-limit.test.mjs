import test from "node:test";
import assert from "node:assert/strict";
import { enforceRateLimits } from "../src/index.js";

test("rate limit checks pass only when every configured limiter allows the request", async () => {
  const calls = [];
  const env = {
    FIRST: { limit: async ({ key }) => { calls.push(["FIRST", key]); return { success: true }; } },
    SECOND: { limit: async ({ key }) => { calls.push(["SECOND", key]); return { success: true }; } }
  };
  await enforceRateLimits(env, [["FIRST", "client-ip"], ["SECOND", "merchant-ref"]]);
  assert.deepEqual(calls, [["FIRST", "client-ip"], ["SECOND", "merchant-ref"]]);
});

test("rate limit checks fail closed when a required binding is missing", async () => {
  await assert.rejects(
    enforceRateLimits({}, [["MISSING_LIMITER", "client-ip"]]),
    error => error.message === "RATE_LIMITER_UNAVAILABLE" && error.status === 503
  );
});

test("rate limit checks reject requests when any limiter is exhausted", async () => {
  const env = {
    FIRST: { limit: async () => ({ success: true }) },
    SECOND: { limit: async () => ({ success: false }) }
  };
  await assert.rejects(
    enforceRateLimits(env, [["FIRST", "ip"], ["SECOND", "reference"]]),
    error => error.message === "RATE_LIMITED" && error.status === 429
  );
});
