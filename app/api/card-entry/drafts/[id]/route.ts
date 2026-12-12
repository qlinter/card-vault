import { NextResponse } from "next/server";
import { deleteCardEntryDraft } from "@/lib/card-entry-drafts";
import { cardEntryItemRoute } from "@/lib/card-entry-route";

export const runtime = "nodejs";

export const DELETE = cardEntryItemRoute("draft", "草稿删除失败。", async (id, request) => {
  const result = await deleteCardEntryDraft(id, request.headers.get("x-draft-version"));
  return NextResponse.json(result, { status: result.deleted ? 200 : 409 });
});
