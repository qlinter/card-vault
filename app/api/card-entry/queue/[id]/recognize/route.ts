import { NextResponse } from "next/server";
import { AiUpstreamError } from "@/lib/ai-chat-client";
import { recognizeCardEntryQueueItem, RecognitionConflict } from "@/lib/card-entry-recognition-service";
import { cardEntryItemRoute } from "@/lib/card-entry-route";

export const runtime = "nodejs";

export const POST = cardEntryItemRoute("queue", "AI 识别失败，请稍后重试。", async (id, request) => {
  return NextResponse.json({ recognition: await recognizeCardEntryQueueItem(id, request.signal, request.headers.get("x-recognition-attempt")) });
}, error => error instanceof AiUpstreamError ? 502 : error instanceof RecognitionConflict ? 409 : 400);
