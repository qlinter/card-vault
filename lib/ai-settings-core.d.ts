import type { AiProxySettings, PublicAiProxySettings } from "./ai-proxy-core.js";
export type CoreAiProvider = "openai" | "minimax" | "deepseek" | "custom";
export type BuiltInSettings = { endpoint: string; apiKey: string; model: string };
export type CoreCustomSettings = { id: string; name: string; endpoint: string; modelsEndpoint: string; apiKey: string; model: string; apiKeyHeader: string; apiKeyPrefix: string };
export const studioMiniMaxModels: readonly ["MiniMax-H3-Image", "MiniMax-H3-Image-Highspeed"];
export const studioStyles: readonly ["classic", "archive", "album", "match"];
export type StudioStyle = { style: typeof studioStyles[number]; archive: "navy" | "wine" | "olive"; album: "ivory" | "slate" };
export type StudioRoute = {
  readerProvider?: "openai" | "minimax"; imageProvider?: "openai" | "minimax";
  readerModel?: string; imageModel?: string;
};
export function studioModels(studio: Pick<StudioSettings, "provider" | "model" | "minimaxModel">, route?: StudioRoute): Required<StudioRoute>;
export function normalizeStudioRoute(value:unknown): StudioRoute;
export function validStudioRoute(value:unknown): boolean;
export type StudioSettings = StudioStyle & {
  routes: Partial<Record<StudioStyle["style"], StudioRoute>>;
  provider: "openai" | "minimax";
  automatic: boolean;
  model: string;
  keySource: "openai" | "independent";
  apiKey: string;
  minimaxModel: typeof studioMiniMaxModels[number];
  minimaxKeySource: "minimax" | "independent";
  minimaxApiKey: string;
};
export type CoreAiSettings = Record<BuiltInAiProvider, BuiltInSettings> & {
  studio: StudioSettings;
  provider: CoreAiProvider;
  activeCustomId: string;
  proxy: AiProxySettings;
  customProviders: CoreCustomSettings[];
};

export function normalizeEndpoint(value: unknown): string;
export function normalizeProvider(value: unknown): CoreAiProvider;
export function normalizeCustom(value?: unknown, fallbackId?: string): CoreCustomSettings;
export function normalizeCustomProviders(values?: unknown): CoreCustomSettings[];
export function normalizeSettings(value?: unknown): CoreAiSettings;

export type BuiltInAiProvider = Exclude<CoreAiProvider, "custom">;
export const builtInAiProviders: Readonly<Record<BuiltInAiProvider, Readonly<{ name: string; endpoint: string; model: string }>>>;
export function mapBuiltIns<T>(project: (provider: BuiltInAiProvider) => T): Record<BuiltInAiProvider, T>;
export const builtInEnv: Record<BuiltInAiProvider, Record<keyof BuiltInSettings, string>>;

type PublicProvider<T> = Omit<T, "apiKey"> & { hasApiKey: boolean };
export type CorePublicAiSettings = Record<BuiltInAiProvider, PublicProvider<BuiltInSettings>> & {
  studio: Omit<StudioSettings, "apiKey" | "minimaxApiKey"> & { hasApiKey: boolean; hasMinimaxApiKey: boolean };
  proxy: PublicAiProxySettings;
  provider: CoreAiProvider;
  activeCustomId: string;
  customProviders: PublicProvider<CoreCustomSettings>[];
};
export type CoreAiSettingsDraft = Partial<Record<BuiltInAiProvider, Partial<BuiltInSettings>>> & {
  studio?: Partial<StudioSettings>;
  proxy?: Partial<AiProxySettings>;
  provider?: CoreAiProvider;
  activeCustomId?: string;
  customProviders?: Array<Partial<CoreCustomSettings>>;
};
export function publicAiSettings(settings: CoreAiSettings): CorePublicAiSettings;
export function mergeAiSettings(current: CoreAiSettings, draft?: CoreAiSettingsDraft): CoreAiSettings;

export const studioImageService: Readonly<{ id: "openai"; name: string; defaultModel: string }>;
