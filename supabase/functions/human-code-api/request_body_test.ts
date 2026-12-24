import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { MAX_JSON_BODY_BYTES, readJsonBodyLimited } from "./request_body.ts";

Deno.test("parses valid JSON", async () => {
  const request = new Request("https://example.test", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "ping", count: 2 }),
  });
  assertEquals(await readJsonBodyLimited(request), { action: "ping", count: 2 });
});

Deno.test("rejects malformed JSON", async () => {
  const request = new Request("https://example.test", { method: "POST", body: "{" });
  await assertRejects(() => readJsonBodyLimited(request), Error, "INVALID_JSON_BODY");
});

Deno.test("rejects invalid UTF-8", async () => {
  const request = new Request("https://example.test", {
    method: "POST",
    body: new Uint8Array([0xff, 0xfe]),
  });
  await assertRejects(() => readJsonBodyLimited(request), Error, "INVALID_JSON_BODY");
});

Deno.test("rejects a declared body larger than the cap", async () => {
  const request = new Request("https://example.test", {
    method: "POST",
    headers: { "content-length": String(MAX_JSON_BODY_BYTES + 1) },
    body: "{}",
  });
  await assertRejects(() => readJsonBodyLimited(request), Error, "REQUEST_BODY_TOO_LARGE");
});

Deno.test("rejects an oversized streamed body without content-length", async () => {
  const oversized = new Uint8Array(MAX_JSON_BODY_BYTES + 1);
  const request = new Request("https://example.test", {
    method: "POST",
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(oversized);
        controller.close();
      },
    }),
  });
  await assertRejects(() => readJsonBodyLimited(request), Error, "REQUEST_BODY_TOO_LARGE");
});

Deno.test("rejects malformed content-length", async () => {
  const request = new Request("https://example.test", {
    method: "POST",
    headers: { "content-length": "not-a-number" },
    body: "{}",
  });
  await assertRejects(() => readJsonBodyLimited(request), Error, "INVALID_JSON_BODY");
});
