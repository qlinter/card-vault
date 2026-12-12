import { NextResponse } from "next/server";
import { swapCardEntryQueueItemImages } from "@/lib/card-entry-queue-service";
import { cardEntryItemRoute } from "@/lib/card-entry-route";

export const runtime = "nodejs";

export const POST = cardEntryItemRoute("queue", "交换正反面失败。", async (id) => {
  await swapCardEntryQueueItemImages(id);
  return NextResponse.json({ swapped: true });
});
