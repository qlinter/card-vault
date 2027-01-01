import test from "node:test";
import assert from "node:assert/strict";
import { isCardIdBatch, readBoundedFormData, readJsonObject, readRequestText, RequestTooLargeError } from "../lib/request-body.ts";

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

test("JSON requests accept only objects and distinguish bad input from oversized streams", async () => {
  const bytes = Buffer.from('{"q":"球星卡"}');
  assert.deepEqual(await readJsonObject(streamed([bytes.subarray(0, 7), bytes.subarray(7)]), bytes.length),
    { status: 200, body: { q: "球星卡" } });
  assert.deepEqual(await readJsonObject(streamed([bytes]), bytes.length - 1), { status: 413 });
  for (const value of ["", "{", "1", "null", "[]", '"text"']) {
    assert.deepEqual(await readJsonObject(streamed([Buffer.from(value)]), 1024), { status: 400 });
  }
});

test("card ID requests require distinct non-empty strings within both route limits", () => {
  assert.ok(isCardIdBatch(["abc", "b"], 2, 3));
  for (const input of [null, "a", [], [""], [1], ["a", "a"], ["a", "b", "c"], ["abcd"]]) {
    assert.equal(isCardIdBatch(input, 2, 3), false);
  }
});

test("multipart uploads enforce the same byte limit on declared and streamed bodies", async () => {
  const data = new FormData();
  data.set("file", new File(["收藏"], "collection.csv"));
  const source = new Request("http://localhost", { method: "POST", body: data });
  const bytes = Buffer.from(await source.arrayBuffer());
  function upload(length?: number) {
    const split = bytes.indexOf("收藏") + 1;
    const req = streamed([bytes.subarray(0, split), bytes.subarray(split)]);
    req.headers.set("content-type", source.headers.get("content-type")!);
    if (length !== undefined) req.headers.set("content-length", String(length));
    return req;
  }
  const result = await readBoundedFormData(upload(), bytes.length, "oversize");
  assert.equal(await (result.get("file") as File).text(), "收藏");
  const declared = upload(bytes.length);
  for (const req of [declared, upload(), upload(1)]) {
    await assert.rejects(readBoundedFormData(req, bytes.length - 1, "oversize"), RequestTooLargeError);
  }
  assert.equal(declared.bodyUsed, false);
  await assert.rejects(readBoundedFormData(streamed([bytes]), bytes.length, "oversize"), /未能读取上传文件/);
});
