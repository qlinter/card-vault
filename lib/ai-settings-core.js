const { normalizeAiProxy } = require("./ai-proxy-core");
const studioImageService = Object.freeze({ id: "openai", name: "OpenAI", defaultModel: "gpt-image-2" });
const studioStyles = Object.freeze(["classic", "archive", "album", "match"]);
const studioMiniMaxModels = Object.freeze(["MiniMax-H3-Image", "MiniMax-H3-Image-Highspeed"]);
const builtInAiProviders = Object.freeze({
  openai: Object.freeze({ name: "OpenAI", endpoint: "https://api.openai.com/v1/chat/completions", model: "gpt-5.4-mini" }),
  minimax: Object.freeze({ name: "MiniMax", endpoint: "https://api.minimax.io/v1/chat/completions", model: "MiniMax-VL-01" }),
  deepseek: Object.freeze({ name: "DeepSeek", endpoint: "https://api.deepseek.com/chat/completions", model: "deepseek-flash" })
});

function mapBuiltIns(project) {
  return Object.fromEntries(Object.keys(builtInAiProviders).map(id => [id, project(id)]));
}

const builtInEnv = mapBuiltIns(provider => {
  const prefix = provider.toUpperCase();
  return { endpoint: prefix + "_API_ENDPOINT", apiKey: prefix + "_API_KEY", model: prefix + "_MODEL" };
});

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeEndpoint(value) {
  return text(value).replace(/\/+$/, "");
}

function normalizeProvider(value) {
  return value === "custom" || (typeof value === "string" && Object.hasOwn(builtInAiProviders, value)) ? value : "openai";
}

function normalizeBuiltIn(provider, value = {}) {
  const defaults = builtInAiProviders[provider];
  return {
    endpoint: normalizeEndpoint(value?.endpoint || defaults.endpoint),
    apiKey: text(value?.apiKey),
    model: text(value?.model) || defaults.model
  };
}

function normalizeCustom(value = {}, fallbackId = "custom-1") {
  return {
    id: text(value?.id) || fallbackId,
    name: text(value?.name) || "未命名配置",
    endpoint: normalizeEndpoint(value?.endpoint),
    modelsEndpoint: normalizeEndpoint(value?.modelsEndpoint),
    apiKey: text(value?.apiKey),
    model: text(value?.model),
    apiKeyHeader: text(value?.apiKeyHeader) || "Authorization",
    apiKeyPrefix: value?.apiKeyPrefix === undefined ? "Bearer" : text(value.apiKeyPrefix)
  };
}

function normalizeCustomProviders(values = []) {
  const usedIds = new Set();
  return (Array.isArray(values) ? values : []).map((value, index) => {
    const normalized = normalizeCustom(value, `custom-${index + 1}`);
    let id = normalized.id;
    let suffix = 2;
    while (usedIds.has(id)) {
      id = `${normalized.id}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(id);
    return { ...normalized, id };
  });
}

function normalizeStudioRoute(value) {
  const route = {};
  for (const part of ["reader", "image"]) {
    const provider = value?.[part + "Provider"];
    const model = text(value?.[part + "Model"]);
    if (provider === "openai" || provider === "minimax") route[part + "Provider"] = provider;
    if (model && /^[\w./:-]{1,128}$/.test(model)) route[part + "Model"] = model;
  }
  return route;
}

// A draft must round-trip before a user can save or approve a paid test.
// Otherwise a misspelled model could silently revert to the default model.
function validStudioRoute(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const normalized = normalizeStudioRoute(value);
  return Object.entries(value).every(([key, item]) =>
    /^(reader|image)(Provider|Model)$/.test(key) && (item === undefined || normalized[key] === item)
  );
}

// Use the same effective defaults for the controls, comparisons and queued jobs.
function studioModels(studio, route = {}) {
  const imageProvider = route.imageProvider ?? studio.provider;
  const readerProvider = route.readerProvider ?? imageProvider;
  const image = imageProvider === "minimax" ? studio.minimaxModel : text(studio.model) || studioImageService.defaultModel;
  const reader = readerProvider === "minimax" ? "MiniMax-M4" : builtInAiProviders.openai.model;
  return { imageProvider, readerProvider, imageModel: route.imageModel || image, readerModel: route.readerModel || reader };
}

function studioRoutes(routes) {
  const result = {};
  for (const style of studioStyles) {
    const route = normalizeStudioRoute(routes?.[style]);
    if (Object.keys(route).length) result[style] = route;
  }
  return result;
}

function normalizeSettings(value = {}) {
  const customProviders = normalizeCustomProviders(value?.customProviders);
  // Preserve existing Azure credentials under their original host, never under OpenAI.
  const azure = value?.azure;
  let legacyId;
  if (azure && [azure.endpoint, azure.deployment, azure.apiKey].some(text)) {
    legacyId = "legacy-azure";
    while (customProviders.some(item => item.id === legacyId)) legacyId += "-2";
    const endpoint = normalizeEndpoint(azure.endpoint);
    const base = endpoint.match(/^(.*\/openai\/v1)(?:\/(?:chat\/completions|responses|models))?$/i)?.[1] || `${endpoint}/openai/v1`;
    customProviders.push(normalizeCustom({ id: legacyId, name: "Azure OpenAI", endpoint: endpoint ? `${base}/chat/completions` : "", model: azure.deployment, apiKey: azure.apiKey, apiKeyHeader: "api-key", apiKeyPrefix: "" }));
  }
  const provider = value?.provider === "azure" && legacyId ? "custom" : normalizeProvider(value?.provider);
  const requestedActiveId = value?.provider === "azure" && legacyId ? legacyId : text(value?.activeCustomId);
  const activeCustomId = customProviders.some((item) => item.id === requestedActiveId)
    ? requestedActiveId
    : customProviders[0]?.id || "";

  return {
    provider,
    activeCustomId,
    studio: {
      routes: studioRoutes(value?.studio?.routes),
      provider: value?.studio?.provider === "minimax" ? "minimax" : "openai",
      style: studioStyles.includes(value?.studio?.style) ? value.studio.style : "classic",
      archive: ["olive", "wine"].includes(value?.studio?.archive) ? value.studio.archive : "navy",
      album: value?.studio?.album === "slate" ? "slate" : "ivory",
      automatic: value?.studio?.automatic !== false,
      minimaxModel: studioMiniMaxModels.includes(value?.studio?.minimaxModel) ? value.studio.minimaxModel : studioMiniMaxModels[0],
      minimaxKeySource: value?.studio?.minimaxKeySource === "independent" ? "independent" : "minimax",
      minimaxApiKey: text(value?.studio?.minimaxApiKey),
      model: text(value?.studio?.model) || studioImageService.defaultModel,
      keySource: value?.studio?.keySource === "independent" ? "independent" : "openai",
      apiKey: text(value?.studio?.apiKey)
    },
    proxy: normalizeAiProxy(value?.proxy),
    ...mapBuiltIns(id => normalizeBuiltIn(id, value?.[id])),
    customProviders
  };
}

function publicAiSettings(settings) {
  const redact = ({ apiKey, ...fields }) => ({ ...fields, hasApiKey: Boolean(apiKey) });
  const { minimaxApiKey, ...studio } = settings.studio;
  const { password, ...proxy } = settings.proxy;
  return {
    studio: { ...redact(studio), hasMinimaxApiKey: Boolean(minimaxApiKey) },
    provider: settings.provider,
    activeCustomId: settings.activeCustomId,
    proxy: { ...proxy, hasPassword: Boolean(password) },
    ...mapBuiltIns(id => redact(settings[id])),
    customProviders: settings.customProviders.map(redact)
  };
}

// Undefined means unchanged; an explicit empty key clears the saved credential.
function mergeAiSettings(current, draft = {}) {
  const mergeDefined = (saved, patch) => ({ ...saved, ...Object.fromEntries(Object.entries(patch || {}).filter(([, value]) => value !== undefined)) });
  const customById = new Map(current.customProviders.map(item => [item.id, item]));
  return normalizeSettings({
    studio: mergeDefined(current.studio, draft.studio),
    proxy: mergeDefined(current.proxy, draft.proxy),
    provider: draft.provider ?? current.provider,
    activeCustomId: draft.activeCustomId ?? current.activeCustomId,
    ...mapBuiltIns(id => mergeDefined(current[id], draft[id])),
    customProviders: Array.isArray(draft.customProviders)
      ? draft.customProviders.map(item => mergeDefined(customById.get(item.id), item))
      : current.customProviders
  });
}

module.exports = {
  studioImageService,
  studioStyles,
  normalizeStudioRoute,
  studioModels,
  validStudioRoute,
  studioMiniMaxModels,
  builtInAiProviders,
  mapBuiltIns,
  builtInEnv,
  publicAiSettings,
  mergeAiSettings,
  normalizeCustom,
  normalizeCustomProviders,
  normalizeEndpoint,
  normalizeProvider,
  normalizeSettings
};
