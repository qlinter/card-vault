import { readRequestText, RequestTooLargeError } from "@/lib/request-body";
import { NextRequest, NextResponse } from "next/server";
import { DraftConflictError } from "@/lib/card-write-guards";
import { saveCardEntryDraft } from "@/lib/card-entry-drafts";
import { normalizeCardEntryId } from "@/lib/card-entry-domain";
import { cardEntryErrorResponse } from "@/lib/card-entry-route";
import { maxCardImageRequestBytes } from "@/lib/card-image-limits.js";

export const runtime = "nodejs";
const maxDraftRequestBytes = 100_000;

async function readDraftPayload(
  request: NextRequest
): Promise<{ id?: unknown; expectedVersion?: unknown; queueItemId?: unknown; queuedImageRotations?: unknown; values?: unknown; frontChoice?: unknown; studioEntry?: unknown; imageRotations?: unknown }> {
  const text = await readRequestText(request, maxDraftRequestBytes, "草稿内容过大。");
  return text ? JSON.parse(text) : {};
}

export async function POST(request: NextRequest) {
  try {
    const contentLength = Number(request.headers.get("content-length") || 0);
    if (request.headers.get("content-type")?.includes("multipart/form-data")) {
      if (contentLength > maxCardImageRequestBytes) throw new RequestTooLargeError("草稿图片过大。");
      const form = await request.formData();
      const values = String(form.get("values") || "{}");
      if (Buffer.byteLength(values) > maxDraftRequestBytes) throw new RequestTooLargeError("草稿内容过大。");
      const id = normalizeCardEntryId(form.get("id"));
      if (form.has("id") && !id) throw new Error("草稿编号无效。");
      const images = form.getAll("images").filter((file): file is File => file instanceof File);
      const draft = await saveCardEntryDraft({ id, queueItemId: form.get("queueItemId"), queuedImageRotations: JSON.parse(String(form.get("queuedImageRotations") ?? "null")), expectedVersion: form.get("expectedVersion"), studioEntry:form.get("studioEntry"), frontChoice: form.get("frontChoice"), values: JSON.parse(values), images, imageRotations: JSON.parse(String(form.get("imageRotations") || "[]")) });
      return NextResponse.json(draft);
    }
    const payload = await readDraftPayload(request);
    const id = normalizeCardEntryId(payload.id);
    if (payload.id !== undefined && !id) {
      return NextResponse.json({ error: "草稿编号无效。" }, { status: 400 });
    }
    const draft = await saveCardEntryDraft({ id, queueItemId: payload.queueItemId, queuedImageRotations: payload.queuedImageRotations, expectedVersion: payload.expectedVersion, studioEntry:payload.studioEntry, frontChoice: payload.frontChoice, values: payload.values, imageRotations: payload.imageRotations });
    return NextResponse.json(draft);
  } catch (error) {
    if (error instanceof DraftConflictError) return NextResponse.json({ error: error.message }, { status: 409 });
    if (error instanceof RequestTooLargeError) {
      return NextResponse.json({ error: error.message }, { status: 413 });
    }
    return cardEntryErrorResponse(error, "草稿保存失败。");
  }
}
