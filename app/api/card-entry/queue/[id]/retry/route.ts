import { NextResponse } from "next/server";
import { retryCardEntryQueueItem } from "@/lib/card-entry-queue-service";
import { cardEntryItemRoute } from "@/lib/card-entry-route";

export const runtime = "nodejs";

export const POST = cardEntryItemRoute("queue", "重试图片预处理失败。", async (id) => {
  const item = await retryCardEntryQueueItem(id);
  return NextResponse.json({ status: item.status, error: item.errorMessage });
});
