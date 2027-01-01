import { NextResponse } from "next/server";
import { repairDraft } from "@/lib/card-entry-draft-recovery";
import { deleteCardEntryDraft } from "@/lib/card-entry-drafts";
import { cardEntryItemRoute } from "@/lib/card-entry-route";

export const runtime = "nodejs";

export const POST = cardEntryItemRoute("draft", "草稿恢复失败。", async (id, request) => {
  if (request.headers.get("x-draft-action") !== "repair") throw new Error("草稿操作无效。");
  await repairDraft(id, request.headers.get("x-draft-version"), request.headers.get("x-replacement-queue"));
  return NextResponse.json({ repaired: true });
});

export const DELETE = cardEntryItemRoute("draft", "草稿删除失败。", async (id, request) => {
  const result = await deleteCardEntryDraft(id, request.headers.get("x-draft-version"));
  return NextResponse.json(result, { status: result.deleted ? 200 : 409 });
});
