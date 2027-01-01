import type { StudioStyle, StudioRoute } from "./ai-settings-core.js";
import type { AiProxySettings } from "./ai-proxy-core.js";
import fs from "fs";
import { normalizeCustom, normalizeCustomProviders, normalizeSettings, publicAiSettings, mergeAiSettings, studioModels, studioStyles, builtInAiProviders, mapBuiltIns, builtInEnv } from "./ai-settings-core.js";

import type { CoreAiProvider, CoreAiSettings, CoreAiSettingsDraft, BuiltInAiProvider, BuiltInSettings, CoreCustomSettings, CorePublicAiSettings } from "./ai-settings-core.js";

export type AiProvider = CoreAiProvider;
export type PublicAiSettings = CorePublicAiSettings;
export type PublicCustomProviderSettings = PublicAiSettings["customProviders"][number];
export type AiSettingsDraft = CoreAiSettingsDraft;
export type ActiveAiSettings = { proxy?: AiProxySettings } & (
  | ({ provider: BuiltInAiProvider } & BuiltInSettings)
  | ({ provider: "custom" } & CoreCustomSettings));

function loadSettingsFile(): AiSettingsDraft {
  const configPath = process.env.CARD_VAULT_AI_CONFIG_PATH;
  if (!configPath) return {};
  try {
    return JSON.parse(fs.readFileSync(configPath, "utf8")) as AiSettingsDraft;
  } catch {
    return {};
  }
}

function parseRuntimeCustomProviders(): CoreCustomSettings[] | undefined {
  const raw = process.env.CARD_VAULT_CUSTOM_AI_PROFILES_JSON;
  if (raw === undefined) return undefined;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? normalizeCustomProviders(parsed as Array<Partial<CoreCustomSettings>>) : [];
  } catch {
    return [];
  }
}

function runtimeProxySettings(): Partial<AiProxySettings> | undefined {
  const raw = process.env.CARD_VAULT_AI_PROXY_JSON;
  if (!raw) return undefined;
  try { return JSON.parse(raw) as Partial<AiProxySettings>; } catch { throw new Error("AI 代理环境配置不是有效的 JSON。"); }
}

function getAiSettingsFile(): CoreAiSettings {
  const fileSettings = normalizeSettings(loadSettingsFile());
  const provider = process.env.CARD_VAULT_AI_PROVIDER || fileSettings.provider;
  const runtimeCustomProviders = parseRuntimeCustomProviders();
  const customEnvProfile = runtimeCustomProviders === undefined && (process.env.CARD_VAULT_CUSTOM_AI_ENDPOINT || process.env.CARD_VAULT_CUSTOM_AI_MODEL)
    ? [{
        id: process.env.CARD_VAULT_CUSTOM_AI_ACTIVE_ID || "custom-env",
        name: process.env.CARD_VAULT_CUSTOM_AI_NAME,
        endpoint: process.env.CARD_VAULT_CUSTOM_AI_ENDPOINT,
        modelsEndpoint: process.env.CARD_VAULT_CUSTOM_AI_MODELS_ENDPOINT,
        apiKey: process.env.CARD_VAULT_CUSTOM_AI_API_KEY,
        model: process.env.CARD_VAULT_CUSTOM_AI_MODEL,
        apiKeyHeader: process.env.CARD_VAULT_CUSTOM_AI_API_KEY_HEADER,
        apiKeyPrefix: process.env.CARD_VAULT_CUSTOM_AI_API_KEY_PREFIX
      }]
    : undefined;

  return normalizeSettings({
    provider,
    studio: { ...fileSettings.studio, minimaxApiKey: process.env.CARD_VAULT_STUDIO_MINIMAX_KEY ?? fileSettings.studio.minimaxApiKey, apiKey: process.env.CARD_VAULT_STUDIO_API_KEY ?? fileSettings.studio.apiKey },
    proxy: runtimeProxySettings() ?? fileSettings.proxy,
    activeCustomId: process.env.CARD_VAULT_CUSTOM_AI_ACTIVE_ID || fileSettings.activeCustomId,
    ...mapBuiltIns(id => {
      const env = builtInEnv[id];
      const saved = fileSettings[id];
      return {
        endpoint: process.env[env.endpoint] || saved.endpoint,
        apiKey: process.env[env.apiKey] || saved.apiKey,
        model: process.env[env.model] || saved.model
      };
    }),
    ...(process.env.AZURE_OPENAI_ENDPOINT || process.env.AZURE_OPENAI_API_KEY || process.env.AZURE_OPENAI_DEPLOYMENT ? { azure: { endpoint: process.env.AZURE_OPENAI_ENDPOINT, apiKey: process.env.AZURE_OPENAI_API_KEY, deployment: process.env.AZURE_OPENAI_DEPLOYMENT } } : {}),
    customProviders: runtimeCustomProviders ?? customEnvProfile ?? fileSettings.customProviders
  });
}

function activeAiSettings(settings: CoreAiSettings): ActiveAiSettings {
  if (settings.provider === "custom") {
    const active = settings.customProviders.find((item) => item.id === settings.activeCustomId) ?? settings.customProviders[0];
    return { provider: "custom", ...normalizeCustom(active, settings.activeCustomId || "custom-1"), proxy: settings.proxy };
  }
  return { provider: settings.provider, ...settings[settings.provider], proxy: settings.proxy };
}

type ImageService = "openai" | "minimax";
type StudioConnection = {
  apiKey:string; provider:ImageService; source:"openai"|"minimax"|"independent"; imageBase:string;
};
export type StudioRuntime = StudioConnection & StudioStyle & {
  automatic: boolean; imageModel:string; proxy: AiProxySettings;
  reader?: StudioConnection & { model: string };
};

function studioConnection(saved: CoreAiSettings, provider: ImageService): StudioConnection {
  const { studio, openai, minimax } = saved;
  const source = provider === "minimax" ? studio.minimaxKeySource : studio.keySource;
  const apiKey = provider === "minimax"
    ? (source === "independent" ? studio.minimaxApiKey : minimax.apiKey)
    : (source === "independent" ? studio.apiKey : openai.apiKey);
  const regional = /^https:\/\/(api\.minimax\.cn|api\.minimaxi\.com)(?:\/|$)/i.exec(minimax.endpoint);
  const imageBase = provider==="minimax" && regional ? "https://"+regional[1]+"/v1"
    : builtInAiProviders[provider].endpoint.replace(/\/chat\/completions$/, "");
  return {apiKey, provider, source, imageBase};
}

function resolveStudio(saved: CoreAiSettings, style: StudioStyle["style"], route: StudioRoute): StudioRuntime {
  const {studio,proxy}=saved;
  const {imageProvider, readerProvider, readerModel, imageModel} = studioModels(studio,route);
  return {
    ...studioConnection(saved, imageProvider), style, proxy, automatic:studio.automatic, archive:studio.archive, album:studio.album,
    imageModel,
    reader:{...studioConnection(saved,readerProvider),model:readerModel}
  };
}

// Connection checks and group photos use the global service. A style override
// never changes the credentials used by those endpoints or by card recognition.
export function getStudioAiSettings(draft?: AiSettingsDraft["studio"]): StudioRuntime {
  const current = getAiSettingsFile();
  const saved = draft ? mergeAiSettings(current, { studio:draft }) : current;
  return resolveStudio(saved, saved.studio.style, {});
}

export function studioSettingsForStyle(style?: StudioStyle["style"], override?: StudioRoute): StudioRuntime {
  const saved=getAiSettingsFile();
  const selected = style ?? saved.studio.style;
  return resolveStudio(saved,selected,override ?? saved.studio.routes[selected] ?? {});
}

export function studioConfigured(settings:StudioRuntime) {
  return Boolean(settings.apiKey && (!settings.reader || settings.reader.apiKey));
}

export function getStudioEntrySettings(revisionOf: (runtime: StudioRuntime) => string) {
  const saved = getAiSettingsFile();
  const { style, routes, automatic, archive, album } = saved.studio;
  const services: Partial<Record<StudioStyle["style"], string>> = {};
  const revisions: typeof services = {};
  const available = studioStyles.filter(id => {
    const runtime = resolveStudio(saved, id, routes[id] ?? {});
    revisions[id] = revisionOf(runtime);
    const providers = new Set([runtime.reader?.provider ?? runtime.provider, runtime.provider]);
    services[id] = Array.from(providers, provider => provider === "minimax" ? "MiniMax" : "OpenAI").join(" + ");
    return studioConfigured(runtime);
  });
  return { style, available, automatic, services, revisions, archive, album };
}

export function getAiSettings(): ActiveAiSettings {
  return activeAiSettings(getAiSettingsFile());
}

export function getActiveAiSettingsFromDraft(payload: AiSettingsDraft): ActiveAiSettings {
  return activeAiSettings(mergeAiSettings(getAiSettingsFile(), payload));
}

export function getPublicAiSettings(): PublicAiSettings {
  return publicAiSettings(getAiSettingsFile());
}

export function ensureCompleteAiSettings(settings: ActiveAiSettings): ActiveAiSettings {
  const missing = settings.provider === "custom"
    ? [!settings.name ? "名称" : null, !settings.endpoint ? "Endpoint" : null, !settings.model ? "Model" : null, settings.apiKey && !isValidHeaderName(settings.apiKeyHeader) ? "有效的 API Key Header" : null]
    : [!settings.endpoint ? "Endpoint" : null, !settings.apiKey ? "API Key" : null, !settings.model ? "Model" : null];
  const missingLabels = missing.filter(Boolean);
  if (missingLabels.length > 0) {
    const providerName = settings.provider === "custom" ? settings.name : builtInAiProviders[settings.provider].name;
    throw new Error(`${providerName} 设置不完整：缺少 ${missingLabels.join("、")}。`);
  }
  return settings;
}

export function ensureAiSettings(): ActiveAiSettings {
  return ensureCompleteAiSettings(getAiSettings());
}

export function getChatCompletionsUrl(settings: ActiveAiSettings): string {
  return settings.endpoint;
}

export function getChatCompletionsHeaders(settings: ActiveAiSettings): Record<string, string> {
  if (settings.provider === "custom") {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (settings.apiKey) {
      if (!isValidHeaderName(settings.apiKeyHeader)) throw new Error("自定义 AI 的 API Key Header 无效。");
      headers[settings.apiKeyHeader] = [settings.apiKeyPrefix, settings.apiKey].filter(Boolean).join(" ");
    }
    return headers;
  }
  return { "Content-Type": "application/json", Authorization: `Bearer ${settings.apiKey}` };
}

export function getModelsUrl(settings: ActiveAiSettings): string {
  if (settings.provider === "custom") {
    if (settings.modelsEndpoint) return settings.modelsEndpoint;
    const inferred = settings.endpoint.replace(/\/chat\/completions\/?$/i, "/models");
    if (inferred === settings.endpoint) throw new Error("无法从 Chat Completions Endpoint 推断模型列表地址，请填写“模型列表 Endpoint”。");
    return inferred;
  }
  return settings.endpoint.replace(/\/chat\/completions\/?$/i, "/models");
}

export function isReasoningModel(settings: ActiveAiSettings): boolean {
  return (settings.provider === "openai" || settings.provider === "custom") && /^(?:gpt-[5-9](?:$|[-.])|o[1-9](?:$|-))/i.test(settings.model.trim());
}

function isValidHeaderName(value: string): boolean {
  return /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(value);
}
