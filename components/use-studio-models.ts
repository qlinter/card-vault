"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { builtInAiProviders, studioModels, type StudioStyle } from "@/lib/ai-settings-core";
import type { PublicAiSettings } from "@/lib/ai-settings";

type Fields = PublicAiSettings["studio"];
type Provider = Fields["provider"];
type Action = "test" | "models";
type Options = { models: string[]; readerModels: string[] };
export type StudioModelLists = Partial<Record<Provider, Options>>;
type Lookup = { provider: Provider; options?: Options; error?: string };

const ids = (list: unknown): string[] => Array.isArray(list)
  ? [...new Set(list.filter((value): value is string => typeof value === "string" && /^[\w./:-]{1,128}$/.test(value)))] : [];

async function lookup(action: Action, provider: Provider, fields: Fields, secret: string, signal: AbortSignal): Promise<Lookup> {
  const source = provider === "minimax" ? fields.minimaxKeySource : fields.keySource;
  // The unsaved independent key belongs only to the currently edited service.
  const key = source === "independent" && provider === fields.provider ? secret.trim() || undefined : undefined;
  try {
    const response = await fetch("/api/studio/connection", {
      method: "POST", signal, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({action, provider, source, key})
    });
    const data = await response.json();
    if (!response.ok || data.result !== "ready") return {provider, error: data.result || "network"};
    return {provider, options: {models: ids(data.models), readerModels: ids(data.readerModels)}};
  } catch {
    return {provider, error:"network"};
  }
}

function describe(item: Lookup, action: Action, en: boolean) {
  const messages: Record<string,string> = en ? {
    key:"Configure the service key first.", access:"Check the key and permissions.", limit:"Request limit reached.",
    unsupported:"Model listing unavailable.", network:"Check the network and proxy."
  } : {
    key:"请先配置该服务的密钥。", access:"请检查密钥及权限。", limit:"请求受限，请稍后重试。",
    unsupported:"服务未开放模型列表。", network:"请检查网络和代理。"
  };
  if (!item.options) return messages[item.error ?? ""] ?? (en ? "Connection failed." : "连接失败。");
  if (action === "test") return en ? "Connection successful." : "连接测试通过。";
  const reads = item.options.readerModels.length, images = item.options.models.length;
  if (!reads && !images) return en ? "No matching models listed. You can enter a model ID." : "未列出适用模型，可手动输入模型名。";
  return en ? `Reading models: ${reads} · Image models: ${images}` : `已读取 ${reads} 个读图模型、${images} 个生图模型。`;
}

export function useStudioModels(value: Fields, style: StudioStyle["style"] | undefined, secret: string, clear: boolean, en: boolean) {
  const [busy,setBusy] = useState<Action | null>(null);
  const [feedback,setFeedback] = useState("");
  const [lists,setLists] = useState<StudioModelLists>({});
  const active = useRef<AbortController | null>(null);
  const {readerProvider,imageProvider} = studioModels(value,style ? value.routes[style] : undefined);
  // A credential edit invalidates all menus. Changing styles or opening the
  // advanced panel can reuse a loaded list, but cannot accept a late response.
  useLayoutEffect(() => {
    setLists({});
    setFeedback("");
    setBusy(null);
    return () => active.current?.abort();
  }, [value.provider,value.minimaxKeySource,value.keySource,secret,clear]);
  useLayoutEffect(() => {
    setBusy(null);
    setFeedback("");
    return () => active.current?.abort();
  }, [imageProvider,readerProvider,style,en]);

  async function check(action: Action) {
    if (clear) return;
    active.current?.abort();
    const request = new AbortController();
    active.current = request;
    setBusy(action);
    setFeedback("");
    const providers = new Set<Provider>([value.provider]);
    if (action === "models" && style) {
      providers.add(readerProvider);
      providers.add(imageProvider);
    }
    const results = await Promise.all([...providers].map(id => lookup(action,id,value,secret,request.signal)));
    if (request.signal.aborted || request !== active.current) return;
    if (action === "models") setLists(previous => {
      const next = {...previous};
      for (const item of results) next[item.provider] = item.options;
      return next;
    });
    setFeedback(results.map(item => (results.length > 1 ? builtInAiProviders[item.provider].name+" · " : "") +
      describe(item,action,en)).join("  "));
    setBusy(null);
  }
  return {busy, feedback, lists, check};
}
