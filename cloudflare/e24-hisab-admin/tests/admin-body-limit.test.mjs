import test from "node:test";
import assert from "node:assert/strict";
import { readJsonBody } from "../src/index.js";

test("parses a valid bounded JSON object", async () => {
  const request = new Request("https://admin.example.test/action", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "approve" })
  });
  assert.deepEqual(await readJsonBody(request, 1024), { action: "approve" });
});

test("rejects an oversized declared Content-Length before reading the body", async () => {
  const request = new Request("https://admin.example.test/action", {
    method: "POST",
    headers: { "Content-Length": "2048" },
    body: "{}"
  });
  await assert.rejects(readJsonBody(request, 1024), { message: "REQUEST_BODY_TOO_LARGE" });
});

test("enforces the limit while streaming when Content-Length is absent", async () => {
  const request = new Request("https://admin.example.test/action", {
    method: "POST",
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"payload":"'));
        controller.enqueue(new Uint8Array(2048).fill(97));
        controller.enqueue(new TextEncoder().encode('"}'));
        controller.close();
      }
    }),
    duplex: "half"
  });
  await assert.rejects(readJsonBody(request, 1024), { message: "REQUEST_BODY_TOO_LARGE" });
});

test("rejects malformed JSON and non-object JSON values", async () => {
  const malformed = new Request("https://admin.example.test/action", {
    method: "POST", body: "{"
  });
  const array = new Request("https://admin.example.test/action", {
    method: "POST", body: "[]"
  });
  await assert.rejects(readJsonBody(malformed), { message: "INVALID_JSON_BODY" });
  await assert.rejects(readJsonBody(array), { message: "INVALID_JSON_BODY" });
});

test("Admin API maps oversized request bodies to HTTP 413", async () => {
  const source = await import("node:fs/promises").then(fs =>
    fs.readFile(new URL("../src/index.js", import.meta.url), "utf8")
  );
  assert.ok(source.includes('message === "REQUEST_BODY_TOO_LARGE" ? 413'));
});

test("accepts a valid numeric Content-Length header", async () => {
  const request = new Request("https://admin.example.test/action", {
    method: "POST",
    headers: { "Content-Length": "11", "Content-Type": "application/json" },
    body: '{"ok":true}'
  });
  assert.deepEqual(await readJsonBody(request, 1024), { ok: true });
});

test("rejects a non-numeric Content-Length header", async () => {
  const request = new Request("https://admin.example.test/action", {
    method: "POST",
    headers: { "Content-Length": "unknown" },
    body: "{}"
  });
  await assert.rejects(readJsonBody(request, 1024), { message: "REQUEST_BODY_TOO_LARGE" });
});
