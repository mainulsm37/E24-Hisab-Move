export async function enforceRateLimits(env, checks) {
  for (const check of checks) {
    const limiter = env && env[check.binding];
    if (!limiter || typeof limiter.limit !== "function") {
      return { allowed: false, status: 503, code: "RATE_LIMITER_UNAVAILABLE" };
    }
    let result;
    try {
      result = await limiter.limit({ key: String(check.key || "unknown").slice(0, 256) });
    } catch (_) {
      return { allowed: false, status: 503, code: "RATE_LIMITER_UNAVAILABLE" };
    }
    if (!result || result.success !== true) {
      return { allowed: false, status: 429, code: "RATE_LIMITED" };
    }
  }
  return { allowed: true, status: 200, code: "OK" };
}
