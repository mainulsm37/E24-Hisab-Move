import test from "node:test";
import assert from "node:assert/strict";
import { enforceRateLimits } from "../../shared/rate-limit.js";

test("empty policy permits the request without requiring bindings", async () => {
  assert.deepEqual(await enforceRateLimits({}, []), {
    allowed: true, status: 200, code: "OK"
  });
});

test("normalizes limiter keys and caps them at 256 characters", async () => {
  let received;
  const env = {
    LIMITER: {
      limit: async ({ key }) => {
        received = key;
        return { success: true };
      }
    }
  };
  await enforceRateLimits(env, [{ binding: "LIMITER", key: "x".repeat(300) }]);
  assert.equal(received.length, 256);
});

test("uses a stable fallback key for empty or missing keys", async () => {
  const received = [];
  const env = {
    LIMITER: {
      limit: async ({ key }) => {
        received.push(key);
        return { success: true };
      }
    }
  };
  await enforceRateLimits(env, [
    { binding: "LIMITER", key: "" },
    { binding: "LIMITER" }
  ]);
  assert.deepEqual(received, ["unknown", "unknown"]);
});

test("stops at the first rejected limiter and does not call later bindings", async () => {
  const calls = [];
  const env = {
    FIRST: { limit: async () => { calls.push("FIRST"); return { success: false }; } },
    SECOND: { limit: async () => { calls.push("SECOND"); return { success: true }; } }
  };
  assert.deepEqual(await enforceRateLimits(env, [
    { binding: "FIRST", key: "ip" },
    { binding: "SECOND", key: "uid" }
  ]), { allowed: false, status: 429, code: "RATE_LIMITED" });
  assert.deepEqual(calls, ["FIRST"]);
});

test("fails closed when a limiter returns a malformed response", async () => {
  const env = { LIMITER: { limit: async () => ({}) } };
  assert.deepEqual(await enforceRateLimits(env, [
    { binding: "LIMITER", key: "client" }
  ]), { allowed: false, status: 429, code: "RATE_LIMITED" });
});
