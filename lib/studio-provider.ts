import { aiServiceLimit } from "./ai-service-limit.ts";
import { fetchAi, redactAiError } from "./ai-fetch.ts";
import { builtInAiProviders } from "./ai-settings-core.js";
import type { getStudioAiSettings } from "./ai-settings.ts";
import sharp from "sharp";

type StudioSettings = ReturnType<typeof getStudioAiSettings>;

export function studioVisionSettings(settings: StudioSettings) {
  const reader = settings.reader;
  if (reader) return { provider:reader.provider, endpoint:reader.imageBase+"/chat/completions", model:reader.model, apiKey:reader.apiKey, proxy:settings.proxy };
  if (settings.provider === "minimax") return { provider:"minimax" as const, endpoint:settings.imageBase+"/chat/completions",
    model:"MiniMax-M4",apiKey:settings.apiKey,proxy:settings.proxy };
  return { provider: "openai" as const, endpoint: settings.imageBase+"/chat/completions", model: builtInAiProviders.openai.model, apiKey: settings.apiKey, proxy: settings.proxy };
}

export class StudioModerationError extends Error {
  readonly requestId: string | null;
  readonly stage: "input" | "output" | "unknown" | null;
  readonly categories: string[];
  constructor(requestId: string | null, details?: { moderation_stage?: unknown; categories?: unknown }) {
    super("OpenAI 安全审核已拦截此次生图请求。如需复核，请联系 help.openai.com。" + (requestId ? " 请求 ID " + requestId : ""));
    this.requestId = requestId;
    const stage = details?.moderation_stage;
    this.stage = stage === "input" || stage === "output" || stage === "unknown" ? stage : null;
    this.categories = Array.isArray(details?.categories)
      ? details.categories.filter((item): item is string => typeof item === "string" && /^[a-z][a-z0-9_/-]{0,47}$/.test(item)).slice(0, 10) : [];
  }

  failureRecord() {
    return ["moderation_blocked", this.requestId, this.stage && "stage=" + this.stage,
      ...this.categories.map(category => "category=" + category)].filter(Boolean).join(" ");
  }
}

export class StudioServiceError extends Error {
  readonly reason: "access" | "quota" | "generation" | "review";
  constructor(message: string, reason: StudioServiceError["reason"]) { super(message); this.reason = reason; }
}

async function studioRequestError(response: Response, apiKey: string, provider: StudioSettings["provider"]) {
  const payload = await response.json().catch(() => null);
  const error = payload?.error;
  function safeText(value: unknown, limit: number) {
    if (typeof value !== "string") return "";
    const text = redactAiError(value, apiKey)
      .replace(/Bearer\s+[^\s,;]+/gi, "[REDACTED]")
      .replace(/[A-Za-z0-9+/=_-]{80,}/g, "[…]").replace(/\s+/g, " ").trim();
    return text.slice(0, limit);
  }
  if (error?.code === "moderation_blocked" || error?.code === "content_policy_violation") {
    if (provider === "minimax") return new StudioServiceError("MiniMax 内容审核未通过。","review");
    const header = response.headers.get("x-request-id") || "";
    const id = /^req_[a-zA-Z0-9_-]{1,96}$/.test(header) ? header
      : safeText(error.message, 1000).match(/\breq_[a-zA-Z0-9_-]{1,96}\b/)?.[0];
    return new StudioModerationError(id ?? null, error.moderation_details);
  }
  const details = [
    safeText(error?.message, 350),
    safeText(error?.code, 80),
    safeText(error?.param, 80),
    safeText(response.headers.get("x-request-id"), 100)
  ].filter(Boolean);
  const reason = aiServiceLimit(payload,response.status) ?? (response.status===404 ? "access" : "generation");
  return new StudioServiceError(builtInAiProviders[provider].name + " 图片生成失败（HTTP " + response.status + "）。" + details.join(" · "),reason);
}

export async function editStudioImage(settings: StudioSettings, prompt: string, size: string, images: { name: string; png: Buffer }[], signal?: AbortSignal) {
  const provider = settings.provider;
  const headers = new Headers({Authorization: "Bearer " + settings.apiKey});
  let body: FormData | string;
  if (provider === "minimax") {
    const references = await Promise.all(images.map(async ({png}) => {
      const {width,height} = await sharp(png).metadata();
      const jpeg = await sharp(png).resize(Math.max(128,width,Math.ceil(height/4)), Math.max(128,height,Math.ceil(width/4)),
        {fit:"contain",background:"#fff"}).jpeg({quality:96,chromaSubsampling:"4:4:4"}).toBuffer();
      return {image_url:"data:image/jpeg;base64,"+jpeg.toString("base64")};
    }));
    headers.set("Content-Type","application/json");
    body = JSON.stringify({ model:settings.imageModel, images:references, prompt, n:1, response_format:"b64_json",
      size:size === "1088x1456" ? "1728x2304" : "2304x1536" });
  } else {
    const form = new FormData();
    // Fixed-size models accept the standard portrait size only. Keep the existing landscape canvas for group photos.
    const fixed = /^(?:gpt-image-1(?:[.-]|$)|chatgpt-image-latest$)/.test(settings.imageModel);
    const outputSize = fixed && size==="1088x1456" ? "1024x1536" : size;
    for (const [key,value] of Object.entries({ model:settings.imageModel,size:outputSize,quality:"high",output_format:"png",n:"1",prompt })) form.set(key,value);
    for (const image of images) form.append("image[]",new Blob([new Uint8Array(image.png)],{type:"image/png"}),image.name);
    body = form;
  }
  const timeout = AbortSignal.timeout(360000);
  const response = await fetchAi(settings.imageBase + "/images/edits", {
    method: "POST", headers, body, redirect: "error",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout
  }, settings.proxy);
  if (!response.ok) {
    throw await studioRequestError(response, settings.apiKey, provider);
  }
  const payload = await response.json();
  const limit = aiServiceLimit(payload);
  if (limit) throw new StudioServiceError(limit==="access" ? "请检查密钥与模型权限。" : "请检查额度或请求频率。",limit);
  const encoded = payload?.data?.[0]?.b64_json;
  if (typeof encoded !== "string" || !encoded) throw new Error("服务商未返回图片。");
  // Studio photos and stages are full scenes. Some providers attach a soft
  // cutout mask to intact RGB pixels. Flattening it would bake in white patches.
  return sharp(Buffer.from(encoded, "base64"),{limitInputPixels:32_000_000,failOn:"warning"})
    .removeAlpha().png().toBuffer();
}
