import { NextResponse } from "next/server";
import { markCardEntryTemplateUsed } from "@/lib/card-entry-templates";
import { cardEntryItemRoute } from "@/lib/card-entry-route";

export const runtime = "nodejs";

export const POST = cardEntryItemRoute("template", "应用录入模板失败。", async (id) => {
  return NextResponse.json({ template: await markCardEntryTemplateUsed(id) });
});
