import { aiServiceLimit } from "./ai-service-limit.ts";
import { fetchAi, redactAiError, type AiRouteDiagnostic } from "./ai-fetch.ts";
import type { ActiveAiSettings } from "./ai-settings.ts";
import {
  getChatCompletionsHeaders,
  getChatCompletionsUrl,
  isReasoningModel
} from "./ai-settings.ts";
import { responseFinishReason, responseToText, safeText } from "./ai-response-parsing.ts";
import { errorMessage } from "./feedback-messages.ts";
import { setTimeout as delay } from "node:timers/promises";

export type AiChatMessage = {
  role: "system" | "user" | "assistant";
  content: unknown;
};

export type AiChatRequest = {
  messages: AiChatMessage[];
  maxTokens: number;
  temperature?: number;
  operation: string;
  timeoutMs?: number;
  // For chargeable actions, only negotiate parameters rejected before generation.
  compatibilityOnly?: boolean;
  singleAttempt?: boolean;
  signal?: AbortSignal;
  responseFormat?: "json_object";
  onRoute?: (route: AiRouteDiagnostic) => void;
};

export type AiChatTextResult = {
  text: string;
  finishReason: string | null;
};

export class AiUpstreamError extends Error {
  readonly status?: number;
  readonly limit?: "access" | "quota";
  constructor(message: string, status?: number, limit?: "access" | "quota") {
    super(message);
    this.status = status;
    this.limit = limit;
    this.name = "AiUpstreamError";
  }
}

function serviceLimit(detail: string, status?: number) {
  try { return aiServiceLimit(JSON.parse(detail),status); }
  catch { return aiServiceLimit(null,status); }
}

export function aiProviderName(provider: string, customName?: string): string {
  if (provider === "custom") return safeText(customName) || "自定义 AI";
  if (provider === "deepseek") return "DeepSeek";
  return provider === "minimax" ? "MiniMax" : "OpenAI";
}

function activeProviderName(settings: ActiveAiSettings): string {
  return aiProviderName(settings.provider, settings.provider === "custom" ? settings.name : undefined);
}

function isUnsupportedParameter(detail: string, parameter: string): boolean {
  const text = safeText(detail).toLowerCase();
  const parameterName = parameter.toLowerCase();
  return (
    text.includes(parameterName) &&
    (text.includes("unsupported parameter") || text.includes("not supported") || text.includes("does not support"))
  );
}

const transientStatuses = new Set([408, 409, 429, 500, 502, 503, 504]);

function retryDelay(response: Response | null, retryIndex: number): number {
  const retryAfter = response?.headers.get("retry-after")?.trim();
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds)) return Math.min(3000, Math.max(0, seconds * 1000));
    const date = Date.parse(retryAfter);
    if (Number.isFinite(date)) return Math.min(3000, Math.max(0, date - Date.now()));
  }
  return retryIndex === 0 ? 200 : 700;
}

async function wait(milliseconds: number, signal: AbortSignal): Promise<void> {
  await delay(milliseconds, undefined, { signal });
}

export async function requestAiChat(settings: ActiveAiSettings, request: AiChatRequest): Promise<unknown> {
  const url = getChatCompletionsUrl(settings);
  const headers = getChatCompletionsHeaders(settings);
  const { model } = settings;
  const controller = new AbortController();
  const signal = request.signal ? AbortSignal.any([controller.signal, request.signal]) : controller.signal;
  const timeout = setTimeout(() => controller.abort(), request.timeoutMs ?? 60000);

  const requestInit = (
    tokenField: "max_completion_tokens" | "max_tokens",
    includeTemperature: boolean,
    includeResponseFormat: boolean
  ) => ({
    method: "POST",
    headers,
    signal,
    body: JSON.stringify({
      ...(model ? { model } : {}),
      messages: request.messages,
      ...(settings.provider === "deepseek" ? { thinking: { type: "disabled" } } : {}),
      [tokenField]: request.maxTokens,
      ...(!includeTemperature || request.temperature === undefined ? {} : { temperature: request.temperature }),
      ...(!includeResponseFormat ? {} : { response_format: { type: request.responseFormat } })
    })
  });

  try {
    signal.throwIfAborted();
    let tokenField: "max_completion_tokens" | "max_tokens" = settings.provider === "deepseek" ? "max_tokens" : "max_completion_tokens";
    let includeTemperature = request.temperature !== undefined && !isReasoningModel(settings);
    let includeResponseFormat = request.responseFormat !== undefined;
    let response: Response | null = null;
    let detail = "";
    let transientRetryCount = 0;
    let compatibilityRetryCount = 0;

    while (transientRetryCount <= 2 && compatibilityRetryCount <= 3) {
      try {
        response = await fetchAi(url, requestInit(tokenField, includeTemperature, includeResponseFormat), settings.proxy, request.onRoute);
        detail = response.ok ? "" : redactAiError(await response.text(), settings.apiKey);
        if (response.ok || request.singleAttempt || (request.compatibilityOnly && ![400, 422].includes(response.status))) break;
        if (includeTemperature && isUnsupportedParameter(detail, "temperature")) {
          includeTemperature = false;
          compatibilityRetryCount += 1;
          continue;
        }
        if (tokenField === "max_completion_tokens" && isUnsupportedParameter(detail, "max_completion_tokens")) {
          tokenField = "max_tokens";
          compatibilityRetryCount += 1;
          continue;
        }
        if (includeResponseFormat && isUnsupportedParameter(detail, "response_format")) {
          includeResponseFormat = false;
          compatibilityRetryCount += 1;
          continue;
        }
        if (transientStatuses.has(response.status) && transientRetryCount < 2 && !serviceLimit(detail)) {
          await wait(retryDelay(response, transientRetryCount), signal);
          transientRetryCount += 1;
          continue;
        }
        break;
      } catch (error) {
        if (request.singleAttempt || request.compatibilityOnly || signal.aborted || transientRetryCount >= 2) throw error;
        await wait(retryDelay(null, transientRetryCount), signal);
        transientRetryCount += 1;
      }
    }

    if (!response?.ok) {
      throw new AiUpstreamError(
        `${activeProviderName(settings)} ${request.operation}失败：${response?.status ?? "未知状态"} ${detail.slice(0, 320)}`, response?.status, serviceLimit(detail,response?.status)
      );
    }

    try {
      const body = await response.json();
      const limit = aiServiceLimit(body);
      if (limit) throw new AiUpstreamError(`${activeProviderName(settings)} ${request.operation}失败。`, response.status, limit);
      return body;
    }
    catch (error) {
      if (error instanceof SyntaxError) throw new AiUpstreamError(`${activeProviderName(settings)} 返回了无效 JSON。`);
      throw error;
    }
  } catch (error) {
    if (request.signal?.aborted) throw new DOMException("已取消 AI 请求。", "AbortError");
    if (error instanceof AiUpstreamError) {
      throw error;
    }
    if (controller.signal.aborted) {
      throw new AiUpstreamError(`${activeProviderName(settings)} ${request.operation}超时，请稍后重试。`);
    }

    const message = errorMessage(error, "未知网络错误");
    const detail = message === "Failed to fetch"
      ? "无法连接 AI 服务，请检查网络、Endpoint 和代理设置"
      : message;
    throw new AiUpstreamError(`${activeProviderName(settings)} ${request.operation}失败：${detail}`);
  } finally {
    clearTimeout(timeout);
  }
}

export async function requestAiChatText(
  settings: ActiveAiSettings,
  request: AiChatRequest
): Promise<string> {
  return (await requestAiChatTextResult(settings, request)).text;
}

export async function requestAiChatTextResult(
  settings: ActiveAiSettings,
  request: AiChatRequest
): Promise<AiChatTextResult> {
  const response = await requestAiChat(settings, request);
  const content = responseToText(response);
  if (!safeText(content)) {
    throw new AiUpstreamError(`${activeProviderName(settings)} 没有返回可用${request.operation}结果。`);
  }

  return { text: content, finishReason: responseFinishReason(response) };
}
