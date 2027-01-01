import { NextRequest, NextResponse } from "next/server";
import { createCardEntryImageBatch } from "@/lib/card-entry-queue-service";
import { cardEntryErrorResponse } from "@/lib/card-entry-route";

import { maxBatchRequestBytes } from "@/lib/card-image-limits.js";
import { readBoundedFormData, RequestTooLargeError } from "@/lib/request-body";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const formData = await readBoundedFormData(request, maxBatchRequestBytes, "单次导入图片总大小不能超过 100MB。");
    const files = formData
      .getAll("images")
      .filter((value): value is File => value instanceof File && value.size > 0);
    const result = await createCardEntryImageBatch({
      files,
      pairingMode: formData.get("pairingMode"),
      label: formData.get("label")
    });
    return NextResponse.json(result);
  } catch (error) {
    return cardEntryErrorResponse(error, "批量图片导入失败。", error instanceof RequestTooLargeError ? 413 : 400);
  }
}
