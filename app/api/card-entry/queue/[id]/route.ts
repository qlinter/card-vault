import { NextResponse } from "next/server";
import { deleteCardEntryQueueItem, reviewQueueRemoval } from "@/lib/card-entry-queue-service";
import { cardEntryItemRoute } from "@/lib/card-entry-route";

export const runtime = "nodejs";

export const GET = cardEntryItemRoute("queue", "读取关联草稿失败。", async id =>
  NextResponse.json(await reviewQueueRemoval(id)));

export const DELETE = cardEntryItemRoute("queue", "移除待处理项失败。", async (id, request) => {
  await deleteCardEntryQueueItem(id, request.headers.get("x-drafts-version"));
  return NextResponse.json({ deleted: true });
});
