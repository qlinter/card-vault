export class RequestTooLargeError extends Error {}

// A streamed request can omit Content-Length. Count bytes before decoding and
// preserve UTF-8 characters split across chunks.
export async function readRequestText(request: Request, limit: number, message = "请求超过大小限制。") {
  if (Number(request.headers.get("content-length")) > limit) throw new RequestTooLargeError(message);
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      bytes += value.byteLength;
      if (bytes > limit) {
        await reader.cancel().catch(() => {});
        throw new RequestTooLargeError(message);
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}
