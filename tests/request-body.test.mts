import test from "node:test";
import assert from "node:assert/strict";
import { readRequestText, RequestTooLargeError } from "../lib/request-body.ts";

function streamed(chunks: Uint8Array[], onCancel?: () => void) {
  const body = new ReadableStream({
    pull(controller) {
      const chunk = chunks.shift();
      if (chunk) controller.enqueue(chunk);
      else controller.close();
    },
    cancel: onCancel
  });
  return new Request("http://localhost", { method: "POST", body, duplex: "half" } as RequestInit);
}

test("request bounds count UTF-8 bytes across split characters", async () => {
  const bytes = Buffer.from("球星卡");
  const request = streamed([bytes.subarray(0, 2), bytes.subarray(2)]);
  assert.equal(await readRequestText(request, bytes.length), "球星卡");
  assert.equal(request.body?.locked, false);
});

test("oversized requests are rejected both with and without a declared length", async () => {
  const declared = new Request("http://localhost", { method: "POST", headers: { "content-length": "12" }, body: "test" });
  await assert.rejects(readRequestText(declared, 10), RequestTooLargeError);
  assert.equal(declared.bodyUsed, false);
  let cancelled = false;
  const request = streamed([Buffer.from("123"), Buffer.from("卡"), Buffer.alloc(10)], () => { cancelled = true; });
  await assert.rejects(readRequestText(request, 5), RequestTooLargeError);
  assert.ok(cancelled);
  assert.equal(request.body?.locked, false);
});
