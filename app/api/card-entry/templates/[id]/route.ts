import { NextResponse } from "next/server";
import {
  deleteCardEntryTemplate,
  updateCardEntryTemplate
} from "@/lib/card-entry-templates";
import { cardEntryItemRoute } from "@/lib/card-entry-route";

export const runtime = "nodejs";

export const PATCH = cardEntryItemRoute("template", "更新录入模板失败。", async (id, request) => {
  const body = await request.json() as { name?: unknown; values?: unknown };
  return NextResponse.json({ template: await updateCardEntryTemplate(id, body) });
});

export const DELETE = cardEntryItemRoute("template", "删除录入模板失败。", async (id) => {
  await deleteCardEntryTemplate(id);
  return NextResponse.json({ deleted: true });
});
