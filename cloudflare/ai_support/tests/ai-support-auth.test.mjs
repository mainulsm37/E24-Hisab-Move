import test from "node:test";
import assert from "node:assert/strict";
import worker from "../../ai_support_woker.js";

const originalFetch = globalThis.fetch;

function request(body = { message: "হিসাব কীভাবে যোগ করব?" }, token = "valid-token") {
  return new Request("https://ai.example.test/ai-support", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: JSON.stringify(body)
  });
}

function allowedLimiter(received = []) {
  return {
    limit: async ({ key }) => {
      received.push(key);
      return { success: true };
    }
  };
}

test("AI Support rejects requests without a Firebase bearer token", async () => {
  let fetchCalled = false;
  globalThis.fetch = async () => { fetchCalled = true; throw new Error("unexpected fetch"); };
  try {
    const response = await worker.fetch(request({}, null), {
      FIREBASE_WEB_API_KEY: "test-key",
      AI_SUPPORT_IP_LIMITER: allowedLimiter()
    });
    assert.equal(response.status, 401);
    assert.equal(fetchCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("AI Support rejects invalid or expired Firebase ID tokens", async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({
    error: { message: "INVALID_ID_TOKEN" }
  }), { status: 400, headers: { "Content-Type": "application/json" } });
  try {
    const response = await worker.fetch(request(), {
      FIREBASE_WEB_API_KEY: "test-key",
      AI_SUPPORT_IP_LIMITER: allowedLimiter(),
      AI_SUPPORT_USER_LIMITER: allowedLimiter()
    });
    assert.equal(response.status, 401);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("AI Support rate-limits by verified Firebase UID before provider access", async () => {
  const keys = [];
  let providerCalled = false;
  globalThis.fetch = async (url) => {
    if (String(url).includes("accounts:lookup")) {
      return Response.json({ users: [{ localId: "uid-user-42", email: "user@example.com", emailVerified: true }] });
    }
    providerCalled = true;
    throw new Error("AI provider must not be called");
  };
  try {
    const response = await worker.fetch(request(), {
      FIREBASE_WEB_API_KEY: "test-key",
      AI_SUPPORT_IP_LIMITER: allowedLimiter(),
      AI_SUPPORT_USER_LIMITER: { limit: async ({ key }) => { keys.push(key); return { success: false }; } }
    });
    assert.equal(response.status, 429);
    assert.deepEqual(keys, ["uid-user-42"]);
    assert.equal(providerCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("AI Support fails closed when the user rate limiter is missing", async () => {
  globalThis.fetch = async () => Response.json({
    users: [{ localId: "uid-user-42", email: "user@example.com", emailVerified: true }]
  });
  try {
    const response = await worker.fetch(request(), {
      FIREBASE_WEB_API_KEY: "test-key",
      AI_SUPPORT_IP_LIMITER: allowedLimiter()
    });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).code, "RATE_LIMITER_UNAVAILABLE");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("AI Support rejects oversized bodies after authentication and user limiting", async () => {
  globalThis.fetch = async () => Response.json({
    users: [{ localId: "uid-user-42", email: "user@example.com", emailVerified: true }]
  });
  try {
    const large = request({ message: "x".repeat(17000) });
    const response = await worker.fetch(large, {
      FIREBASE_WEB_API_KEY: "test-key",
      AI_SUPPORT_IP_LIMITER: allowedLimiter(),
      AI_SUPPORT_USER_LIMITER: allowedLimiter()
    });
    assert.equal(response.status, 413);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
