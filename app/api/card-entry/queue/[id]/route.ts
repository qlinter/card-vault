import { NextResponse } from "next/server";
import { deleteCardEntryQueueItem } from "@/lib/card-entry-queue-service";
import { cardEntryItemRoute } from "@/lib/card-entry-route";

export const runtime = "nodejs";

export const DELETE = cardEntryItemRoute("queue", "移除待处理项失败。", async (id) => {
  await deleteCardEntryQueueItem(id);
  return NextResponse.json({ deleted: true });
});
