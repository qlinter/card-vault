import { NextRequest, NextResponse } from "next/server";
import { portfolioDestination } from "@/lib/portfolio-analysis-destination";
import { ensureAiSettings } from "@/lib/ai-settings";
import { AiUpstreamError, aiProviderName, requestAiChatTextResult } from "@/lib/ai-chat-client";
import { extractJsonRecord } from "@/lib/ai-response-parsing";
import { errorMessage } from "@/lib/feedback-messages";
import { loadPortfolioSummary } from "@/lib/portfolio-snapshot-service";
import {
  buildFallbackPortfolioAnalysis,
  buildPortfolioClientSnapshot,
  completePortfolioAnalysis,
  normalizePortfolioAnalysis,
  portfolioAnalysisPrompt,
  type PortfolioAnalysis,
  type PortfolioSnapshot
} from "@/lib/portfolio-analysis";

export const runtime = "nodejs";

type AiSettings = ReturnType<typeof ensureAiSettings>;

async function requestedSnapshot(value: unknown): Promise<PortfolioSnapshot> {
  return (await loadPortfolioSummary(value)).snapshot;
}

function parseAnalysis(rawText: string, snapshot: PortfolioSnapshot, en: boolean): PortfolioAnalysis {
  return completePortfolioAnalysis(normalizePortfolioAnalysis(extractJsonRecord(rawText)), snapshot, en);
}

async function remoteAnalysis(settings: AiSettings, snapshot: PortfolioSnapshot, signal: AbortSignal, en: boolean) {
  // A lost or malformed response can still be billable. Do not send the
  // provider output for repair or generate a second report without consent.
  const result = await requestAiChatTextResult(settings, {
    messages: [
      { role: "system", content: en
        ? "Analyze only the supplied aggregate collection statistics. Return strict JSON. Write all user-facing text in English."
        : "你是严谨的收藏卡组合分析助手，只使用提供的汇总数据，并只输出严格 JSON 对象。" },
      { role: "user", content: portfolioAnalysisPrompt(snapshot, "compact") }
    ],
    maxTokens: 6000,
    temperature: settings.provider === "openai" ? 0.1 : 0.2,
    responseFormat: "json_object",
    timeoutMs: 120000,
    compatibilityOnly: true,
    operation: "组合分析",
    signal
  });
  return parseAnalysis(result.text, snapshot, en);
}

export async function POST(request: NextRequest) {
  let snapshot: PortfolioSnapshot | undefined;
  try {
    const body = await request.json() as Record<string, unknown>;
    if (body.mode === "destination") return NextResponse.json(portfolioDestination());
    const en = body.locale === "en";
    snapshot = await requestedSnapshot(body.query);
    const clientSnapshot = buildPortfolioClientSnapshot(snapshot);
    if (body.mode === "local") {
      return NextResponse.json({ analysis: buildFallbackPortfolioAnalysis(snapshot, en), snapshot: clientSnapshot, local: true });
    }
    const settings = ensureAiSettings();
    if (body.mode !== "remote" || body.destination !== portfolioDestination(settings).version) {
      throw new Error("请重新打开组合分析并确认发送范围和服务商。");
    }
    const provider = aiProviderName(settings.provider, settings.provider === "custom" ? settings.name : undefined);
    try {
      request.signal.throwIfAborted();
      const analysis = await remoteAnalysis(settings, snapshot, request.signal, en);
      return NextResponse.json({ analysis, snapshot: clientSnapshot, provider, fallback: false });
    } catch {
      request.signal.throwIfAborted();
      return NextResponse.json({
        analysis: buildFallbackPortfolioAnalysis(snapshot, en),
        snapshot: clientSnapshot,
        provider,
        fallback: true,
        warning: "AI 未返回完整结果。本次已尝试发送汇总，未自动重试，以下报告由本机生成。"
      });
    }
  } catch (error) {
    const message = errorMessage(error, "组合分析失败，请稍后重试。");
    return NextResponse.json({ error: message, snapshot: snapshot ? buildPortfolioClientSnapshot(snapshot) : undefined }, { status: error instanceof AiUpstreamError ? 502 : 400 });
  }
}
