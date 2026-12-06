import test from "node:test";
import assert from "node:assert/strict";
import { enforceRateLimits } from "../../shared/rate-limit.js";

test("allows requests when every configured limiter allows", async () => {
  const env = {
    IP: { limit: async ({ key }) => ({ success: key === "203.0.113.1" }) },
    USER: { limit: async ({ key }) => ({ success: key === "user-1" }) }
  };
  assert.deepEqual(await enforceRateLimits(env, [
    { binding: "IP", key: "203.0.113.1" },
    { binding: "USER", key: "user-1" }
  ]), { allowed: true, status: 200, code: "OK" });
});

test("fails closed when a limiter binding is missing", async () => {
  assert.deepEqual(await enforceRateLimits({}, [{ binding: "MISSING", key: "x" }]),
    { allowed: false, status: 503, code: "RATE_LIMITER_UNAVAILABLE" });
});

test("fails closed when a limiter throws", async () => {
  const env = { BROKEN: { limit: async () => { throw new Error("unavailable"); } } };
  assert.deepEqual(await enforceRateLimits(env, [{ binding: "BROKEN", key: "x" }]),
    { allowed: false, status: 503, code: "RATE_LIMITER_UNAVAILABLE" });
});

test("returns 429 when any limiter rejects a request", async () => {
  const env = {
    IP: { limit: async () => ({ success: true }) },
    USER: { limit: async () => ({ success: false }) }
  };
  assert.deepEqual(await enforceRateLimits(env, [
    { binding: "IP", key: "ip" },
    { binding: "USER", key: "uid" }
  ]), { allowed: false, status: 429, code: "RATE_LIMITED" });
});
