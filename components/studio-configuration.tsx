"use client";
import { studioImageService, studioMiniMaxModels } from "@/lib/ai-settings-core";
import { studioPalettes, studioStyleNames } from "@/lib/studio-messages";
import { AiServiceActions } from "./ai-service-actions";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useLanguage } from "./language-provider";
import type { PublicAiSettings } from "@/lib/ai-settings";

type Fields = PublicAiSettings["studio"];
type Props = {
  saveButton: ReactNode;
  value: Fields; onChange: (patch: Partial<Fields>) => void;
  secret: string; onSecret: (key: string) => void;
  clear: boolean; onClear: (clear: boolean) => void; disabled: boolean;
};

export function StudioConfiguration({ saveButton, value, onChange, secret, onSecret, clear, onClear, disabled }: Props) {
  const en = useLanguage().locale === "en";
  const mini = value.provider === "minimax";
  const source = mini ? value.minimaxKeySource : value.keySource;
  const hasKey = mini ? value.hasMinimaxApiKey : value.hasApiKey;
  const provider = mini ? "MiniMax" : "OpenAI";
  const [busy, setBusy] = useState<"test" | "models" | null>(null);
  const [feedback, setFeedback] = useState("");
  const [models, setModels] = useState<string[]>([]);
  const active = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    setModels([]);
    setFeedback("");
    setBusy(null);
    return () => active.current?.abort();
  }, [value.provider, source, secret, clear]);

  async function check(action: "test" | "models") {
    active.current?.abort();
    const request = new AbortController();
    active.current = request;
    setBusy(action);
    setFeedback("");
    if (action === "models") setModels([]);
    try {
      const response = await fetch("/api/studio/connection", {
        method: "POST", signal: request.signal, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, provider: value.provider, source,
          key: source === "independent" ? (clear ? "" : secret.trim() || undefined) : undefined })
      });
      const data = await response.json();
      if (request.signal.aborted) return;
      if (!response.ok || data.result !== "ready") {
        const messages: Record<string, string> = en
          ? { key: "Enter an image key first.", access: "Check your key and access.", limit: "Request limit reached.", unsupported: "Model listing unavailable." }
          : { key: "请先配置生图密钥。", access: "请检查密钥及权限。", limit: "请求受限，请稍后重试。", unsupported: "服务未开放模型列表。" };
        setFeedback(messages[data.result] ?? (en ? "Connection failed." : "连接失败。"));
      } else if (action === "test") {
        setFeedback(en ? "Connection successful." : "连接测试通过。");
      } else {
        const list: string[] = data.models;
        setModels(list);
        setFeedback(list.length
          ? (en ? "Found " + list.length + " image model" + (list.length === 1 ? "." : "s.") : "已读取 " + list.length + " 个图片模型。")
          : (en ? "No compatible image models listed." : "服务未列出适用的图片模型。"));
      }
    } catch {
      if (!request.signal.aborted) setFeedback(en ? "Check the connection and proxy." : "请检查网络和代理。");
    } finally {
      if (!request.signal.aborted) setBusy(null);
    }
  }
  const available = !disabled && !busy && !clear;
  const miniModels = models.length ? [...new Set([value.minimaxModel, ...models])] : studioMiniMaxModels;
  return <div className="studio-configuration">
    <div className="form-grid">
      <label className="field"><span>{en ? "Image service" : "生图服务"}</span><select value={value.provider} disabled={disabled}
        onChange={e => { setFeedback(""); onChange({provider:e.target.value === "minimax" ? "minimax" : "openai"}); }}>
        <option value="openai">OpenAI</option><option value="minimax">MiniMax</option>
      </select></label>
      <label className="field"><span>{en ? "Image model" : "图片模型"}</span>
        {mini ? <select disabled={disabled} value={value.minimaxModel} onChange={e=>onChange({minimaxModel:e.target.value as Fields["minimaxModel"]})}>
          {miniModels.map(model=><option key={model}>{model}</option>)}
        </select> : <input value={value.model} disabled={disabled} placeholder={studioImageService.defaultModel} onChange={e => onChange({ model: e.target.value })} />}
      </label>
      {!mini && models.length > 0 && <label className="field full"><span>{en ? "Select image model" : "选择图片模型"}</span>
        <select disabled={disabled} title={value.model} value={models.includes(value.model) ? value.model : ""} onChange={e => onChange({model:e.target.value})}>
          <option value="" disabled>{en ? "Select" : "请选择"}</option>
          {models.map(model => <option key={model}>{model}</option>)}
        </select>
      </label>}
      <label className="field"><span>{en ? "Key source" : "密钥来源"}</span><select value={source} disabled={disabled} onChange={e => onChange(mini ?
        {minimaxKeySource:e.target.value === "independent" ? "independent" : "minimax"} : {keySource:e.target.value === "independent" ? "independent" : "openai"})}>
        <option value={value.provider}>{en ? "Use " + provider + " key" : "沿用 " + provider + " 密钥"}</option>
        <option value="independent">{en ? "Independent key" : "使用独立密钥"}</option>
      </select></label>
      {source === "independent" && <label className="field"><span>{en ? "Image API key" : "生图专用密钥"}</span><input type="password" autoComplete="new-password" value={secret} disabled={disabled}
        placeholder={hasKey ? (en ? "Saved; leave blank to keep" : "已保存；留空则不修改") : "API Key"} onChange={e => onSecret(e.target.value)} /></label>}
      {source === "independent" && hasKey && <label className="field full"><span><input type="checkbox" checked={clear} disabled={disabled} onChange={e => onClear(e.target.checked)} /> {en ? "Clear independent key on save" : "保存时清除独立密钥"}</span></label>}
    </div>
    <StudioStylePicker value={value} disabled={disabled} onChange={onChange} en={en} />
    <AiServiceActions onTest={() => check("test")} onModels={() => check("models")} testing={busy==="test"} loading={busy==="models"} canTest={available} canLoad={available}>
      {saveButton}
    </AiServiceActions>
    {feedback && <p className="muted" role="status">{feedback}</p>}
  </div>;
}

function StudioStylePicker({value,disabled,onChange,en}: Pick<Props,"value"|"disabled"|"onChange"> & {en:boolean}) {
  const files = { classic:"classic", archive:"archive-"+value.archive, album:"album-"+value.album, match:"team" };
  const choices = Object.keys(files) as Fields["style"][];
  const variant = value.style === "archive" || value.style === "album" ? value.style : null;
  return <fieldset className="studio-styles" disabled={disabled}>
    <legend>{en ? "Studio style" : "展馆图样式"}</legend>
    <div className="studio-style-grid">
      {choices.map(style=><label key={style}>
        <span className="studio-sample"><img src={"/studio-style/sample-"+files[style]+".jpg"} alt="" /></span>
        <span><input type="radio" name="studio-style" checked={value.style===style}
          onChange={()=>onChange({style})} />{studioStyleNames[style][en ? 1 : 0]}</span>
      </label>)}
    </div>
    {variant && <div className="studio-palettes" role="radiogroup" aria-label={en?"Palette":"配色"}>
      {studioPalettes[variant].map(([key,zh,name,color])=><label key={key}>
        <input type="radio" name="studio-color" checked={value[variant]===key} onChange={()=>onChange({[variant]:key})} />
        <i style={{background:color}} />{en ? name : zh}
      </label>)}
    </div>}
    <label className="studio-auto"><input type="checkbox" checked={value.automatic} onChange={e=>onChange({automatic:e.target.checked})} />
      {en ? "Auto-generate studio images" : "自动生成展馆图"}</label>
  </fieldset>;
}
