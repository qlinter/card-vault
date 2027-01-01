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

export async function readBoundedFormData(request: Request, limit: number, message: string) {
  if (Number(request.headers.get("content-length")) > limit) throw new RequestTooLargeError(message);
  if (!request.body) throw new Error("请求中没有文件。");
  let bytes = 0;
  const bounded = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      bytes += chunk.byteLength;
      if (bytes > limit) throw new RequestTooLargeError(message);
      controller.enqueue(chunk);
    }
  }));
  try {
    return await new Response(bounded, { headers: { "Content-Type": request.headers.get("content-type") ?? "" } }).formData();
  } catch {
    if (bytes > limit) throw new RequestTooLargeError(message);
    throw new Error("未能读取上传文件，请重新选择文件后重试。");
  }
}

export function isJsonObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export async function readJsonObject(request: Request, limit: number): Promise<
  { status: 200; body: Record<string, unknown> } | { status: 400 | 413 }
> {
  try {
    const body: unknown = JSON.parse(await readRequestText(request, limit));
    return isJsonObject(body) ? { status: 200, body } : { status: 400 };
  } catch (error) {
    return { status: error instanceof RequestTooLargeError ? 413 : 400 };
  }
}

export function isCardIdBatch(value: unknown, maxCount: number, maxIdLength: number): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.length <= maxCount &&
    value.every(id => typeof id === "string" && id.length > 0 && id.length <= maxIdLength) &&
    new Set(value).size === value.length;
}
