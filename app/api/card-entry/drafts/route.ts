import { isJsonObject, readBoundedFormData, readRequestText, RequestTooLargeError } from "@/lib/request-body";
import { NextRequest, NextResponse } from "next/server";
import { DraftConflictError } from "@/lib/card-write-guards";
import { listCardEntryDrafts, saveCardEntryDraft } from "@/lib/card-entry-drafts";
import { cardEntryErrorResponse } from "@/lib/card-entry-route";
import { maxCardImageRequestBytes } from "@/lib/card-image-limits.js";

export const runtime = "nodejs";
const maxDraftRequestBytes = 100_000;

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const page = Number(params.get("page") ?? 1);
  const query = (params.get("q") ?? "").trim();
  if (!Number.isSafeInteger(page) || page < 1 || page > 1_000_000 || query.length > 160) {
    return NextResponse.json({ error: "草稿查询无效。" }, { status: 400 });
  }
  try {
    return NextResponse.json(await listCardEntryDrafts(page, query), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "草稿列表暂时不可用。" }, { status: 500 });
  }
}

// Only multipart submissions can supply image files. Omitting images in JSON
// preserves previously saved draft media, while an empty multipart list clears it.
async function readDraftPayload(request: Request) {
  const tooLarge = "草稿内容过大。";
  if (!request.headers.get("content-type")?.includes("multipart/form-data")) {
    const text = await readRequestText(request, maxDraftRequestBytes, tooLarge);
    const input: unknown = JSON.parse(text || "{}");
    if (!isJsonObject(input)) throw new Error("草稿操作无效。");
    const { id, expectedVersion, queueItemId, queuedImageRotations, studioEntry, frontChoice, values, imageRotations } = input;
    return { id, expectedVersion, queueItemId, queuedImageRotations, studioEntry, frontChoice, values, imageRotations };
  }

  const form = await readBoundedFormData(request, maxCardImageRequestBytes, "草稿图片过大。");
  const values = String(form.get("values") || "{}");
  if (Buffer.byteLength(values) > maxDraftRequestBytes) throw new RequestTooLargeError(tooLarge);
  return {
    id: form.get("id") ?? undefined,
    expectedVersion: form.get("expectedVersion"),
    queueItemId: form.get("queueItemId"),
    queuedImageRotations: JSON.parse(String(form.get("queuedImageRotations") ?? "null")),
    studioEntry: form.get("studioEntry"),
    frontChoice: form.get("frontChoice"),
    values: JSON.parse(values),
    images: form.getAll("images").filter((file): file is File => file instanceof File),
    imageRotations: JSON.parse(String(form.get("imageRotations") || "[]"))
  };
}

export async function POST(request: NextRequest) {
  try {
    const draft = await saveCardEntryDraft(await readDraftPayload(request));
    return NextResponse.json(draft);
  } catch (error) {
    if (error instanceof DraftConflictError) return NextResponse.json({ error: error.message }, { status: 409 });
    if (error instanceof RequestTooLargeError) {
      return NextResponse.json({ error: error.message }, { status: 413 });
    }
    return cardEntryErrorResponse(error, "草稿保存失败。");
  }
}
