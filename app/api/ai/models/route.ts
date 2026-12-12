import { fetchAi, redactAiError } from "@/lib/ai-fetch";
import { NextRequest, NextResponse } from "next/server";
import {
  AiSettingsDraft,
  getActiveAiSettingsFromDraft,
  getChatCompletionsHeaders,
  getModelsUrl
} from "@/lib/ai-settings";
import { extractModelIds, modelEntries } from "@/lib/ai-models";
import { errorMessage } from "@/lib/feedback-messages";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const payload = (await request.json().catch(() => ({}))) as AiSettingsDraft;
    const settings = getActiveAiSettingsFromDraft(payload);

    if (!settings.endpoint || (settings.provider !== "custom" && !settings.apiKey)) {
      throw new Error(settings.provider === "custom" ? "请先填写自定义 AI 的 Endpoint。" : "请先填写当前服务商的 Endpoint 和 API Key。");
    }

    const response = await fetchAi(getModelsUrl(settings), {
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(30000)]),
      method: "GET",
      headers: getChatCompletionsHeaders(settings)
    }, settings.proxy);

    if (!response.ok) {
      const detail = redactAiError(await response.text(), settings.apiKey);
      return NextResponse.json(
        { error: `读取模型失败：${response.status} ${detail.slice(0, 240)}` },
        { status: 502 }
      );
    }

    const data = await response.json();
    return NextResponse.json({ models: extractModelIds(modelEntries(data) ?? []) });
  } catch (error) {
    const message = error instanceof Error && error.name === "TimeoutError" ? "读取模型超时，请检查网络和代理设置。" : errorMessage(error, "读取模型失败。");
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
