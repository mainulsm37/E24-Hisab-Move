import test from "node:test";
import assert from "node:assert/strict";
import worker from "../../worker.js";

test("OTP Worker rejects oversized declared request bodies with HTTP 413", async () => {
  const request = new Request("https://otp.example.test/forgot-password/send-otp", {
    method: "POST",
    headers: { "Content-Length": String(16 * 1024 + 1) },
    body: "{}"
  });
  const response = await worker.fetch(request, {});
  assert.equal(response.status, 413);
  assert.match((await response.json()).message, /too large/i);
});

test("OTP Worker enforces the body limit while streaming without Content-Length", async () => {
  const request = new Request("https://otp.example.test/verify-email-otp", {
    method: "POST",
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"otp":"'));
        controller.enqueue(new Uint8Array(17 * 1024).fill(49));
        controller.enqueue(new TextEncoder().encode('"}'));
        controller.close();
      }
    }),
    duplex: "half"
  });
  const response = await worker.fetch(request, {});
  assert.equal(response.status, 413);
  assert.match((await response.json()).message, /too large/i);
});
