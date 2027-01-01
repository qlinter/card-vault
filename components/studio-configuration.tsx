"use client";
import { studioImageService, studioMiniMaxModels, studioModels, studioStyles } from "@/lib/ai-settings-core";
import { studioPalettes, studioSample, studioStyleNames } from "@/lib/studio-messages";
import { StudioRoutes } from "./studio-routes";
import { AiServiceActions } from "./ai-service-actions";
import { useState, type ReactNode } from "react";
import { useStudioModels } from "./use-studio-models";
import { useLanguage } from "./language-provider";
import type { PublicAiSettings } from "@/lib/ai-settings";

type Fields = PublicAiSettings["studio"];
type Props = {
  saveButton: ReactNode;
  sharedKey: boolean;
  saved: Fields;
  value: Fields; onChange: (patch: Partial<Fields>) => void;
  secret: string; onSecret: (key: string) => void;
  clear: boolean; onClear: (clear: boolean) => void; disabled: boolean;
};

export function StudioConfiguration({ saveButton, sharedKey, value, saved, onChange, secret, onSecret, clear, onClear, disabled }: Props) {
  const en = useLanguage().locale === "en";
  const mini = value.provider === "minimax";
  const source = mini ? value.minimaxKeySource : value.keySource;
  const hasKey = mini ? value.hasMinimaxApiKey : value.hasApiKey;
  const provider = mini ? "MiniMax" : "OpenAI";
  const [expanded,setExpanded] = useState(false);
  const [selectedStyle,setSelectedStyle] = useState<Fields["style"]>();
  const style = selectedStyle ?? value.style;
  const {busy,feedback,lists,check} = useStudioModels(value,expanded ? style : undefined,secret,clear,en);
  const models = lists[value.provider]?.models ?? [];
  const available = !disabled && !busy && !clear;
  const miniModels = models.length ? [...new Set([value.minimaxModel, ...models])] : studioMiniMaxModels;
  const otherService = studioStyles.filter(id => {
    const route = studioModels(value,value.routes[id]);
    return route.readerProvider !== value.provider || route.imageProvider !== value.provider;
  }).map(id => studioStyleNames[id][en ? 1 : 0]).join(en ? ", " : "、");
  function changeProvider(provider: Fields["provider"]) {
    if (provider === value.provider) return;
    const routes = {...value.routes};
    // A model chosen from one service must not be sent to the other service.
    // Keep explicit choices together, leaving default models free to follow.
    for (const id of studioStyles) {
      const route = routes[id];
      if (!route || route.imageProvider) continue;
      if (route.imageModel) routes[id] = {...route,imageProvider:value.provider};
      else if (route.readerModel && !route.readerProvider) routes[id] = {...route,readerProvider:value.provider};
    }
    onChange({provider,routes});
  }
  return <div className="studio-configuration">
    <div className="form-grid studio-connection">
      <label className="field"><span>{en ? "Image service" : "生图服务"}</span><select value={value.provider} disabled={disabled}
        onChange={e => changeProvider(e.target.value === "minimax" ? "minimax" : "openai")}>
        <option value="openai">OpenAI</option><option value="minimax">MiniMax</option>
      </select></label>
      <label className="field"><span>{en ? "Key source" : "密钥来源"}</span><select value={source} disabled={disabled} onChange={e => onChange(mini ?
        {minimaxKeySource:e.target.value === "independent" ? "independent" : "minimax"} : {keySource:e.target.value === "independent" ? "independent" : "openai"})}>
        <option value={value.provider}>{en ? "Use " + provider + " key" : "沿用 " + provider + " 密钥"}</option>
        <option value="independent">{en ? "Independent key" : "使用独立密钥"}</option>
      </select></label>
      {source === "independent" && <label className="field full"><span>{en ? "Image API key" : "生图专用密钥"}</span><input type="password" autoComplete="new-password" value={secret} disabled={disabled}
        placeholder={hasKey ? (en ? "Saved; leave blank to keep" : "已保存；留空则不修改") : "API Key"} onChange={e => onSecret(e.target.value)} /></label>}
      {source === "independent" && hasKey && <label className="field full"><span><input type="checkbox" checked={clear} disabled={disabled} onChange={e => onClear(e.target.checked)} /> {en ? "Clear independent key on save" : "保存时清除独立密钥"}</span></label>}
    </div>
    {source !== "independent" && !sharedKey && <div className="cv-auto-note">
      {en ? `Save your ${provider} key in Recognition and analysis, or choose Independent key here.` :
        `请先在「识别与分析」中保存 ${provider} 密钥，或在这里选择「使用独立密钥」。`}
    </div>}
    <div className="studio-auto-row">
      <label className="studio-auto"><input type="checkbox" checked={value.automatic} disabled={disabled}
        onChange={e => onChange({automatic:e.target.checked})} />
        {en ? "Auto-generate studio images" : "自动生成展馆图"}</label>
      <span>{value.automatic ?
        (en ? "On by default for new cards and cover changes. You can turn it off per card. Charges may apply." :
          "新增卡牌、更换或旋转首图时默认开启，可逐张关闭。发送照片到生图服务可能收费。") :
        (en ? "New cards save originals only. Turn on generation for individual cards as needed." :
          "新增卡牌默认仅保存原照，可在录入时逐张开启生图。")}</span>
    </div>
    <StudioStylePicker value={value} disabled={disabled} onChange={patch => {
      if (patch.style) setSelectedStyle(undefined);
      onChange(patch);
    }} en={en} />
    {otherService && <div className="cv-auto-note cv-other-service">
      {en ? `${mini ? "OpenAI" : "MiniMax"} is used for reading or generation in ${otherService}.` :
        `${otherService} 使用 ${mini ? "OpenAI" : "MiniMax"} 读图或生图。`}
    </div>}
    <StudioRoutes value={value} saved={saved} lists={lists} style={style} onStyle={setSelectedStyle}
      expanded={expanded} onExpand={setExpanded} disabled={disabled} loading={busy==="models"}
      keyChanged={Boolean(secret || clear || value.minimaxKeySource!==saved.minimaxKeySource || value.keySource!==saved.keySource)}
      onChange={onChange}>
      <div className="form-grid cv-default-model">
        <label className="field"><span>{en ? "Image model" : "图片模型"}</span>
          {mini ? <select disabled={disabled} value={value.minimaxModel} onChange={e=>onChange({minimaxModel:e.target.value as Fields["minimaxModel"]})}>
            {miniModels.map(model=><option key={model}>{model}</option>)}
          </select> : <input value={value.model} disabled={disabled} placeholder={studioImageService.defaultModel} onChange={e => onChange({ model: e.target.value })} />}
        </label>
        {!mini && models.length > 0 && <label className="field"><span>{en ? "Select image model" : "选择图片模型"}</span>
          <select disabled={disabled} title={value.model} value={models.includes(value.model) ? value.model : ""} onChange={e => onChange({model:e.target.value})}>
            <option value="" disabled>{en ? "Select" : "请选择"}</option>
            {models.map(model => <option key={model}>{model}</option>)}
          </select>
        </label>}
      </div>
    </StudioRoutes>
    <AiServiceActions showModels={expanded} onTest={() => check("test")} onModels={() => check("models")} testing={busy==="test"} loading={busy==="models"} canTest={available} canLoad={available}>
      {saveButton}
    </AiServiceActions>
    {feedback && <p className="muted" role="status">{feedback}</p>}
  </div>;
}

function StudioStylePicker({value,disabled,onChange,en}: Pick<Props,"value"|"disabled"|"onChange"> & {en:boolean}) {
  const variant = value.style === "archive" || value.style === "album" ? value.style : null;
  return <fieldset className="studio-styles" disabled={disabled}>
    <legend>{en ? "Default studio style" : "默认展馆图样式"}</legend>
    <div className="studio-style-grid">
      {studioStyles.map(style=><label key={style}>
        <span className="studio-sample"><img src={studioSample(style,value)} alt="" /></span>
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
    {value.style==="album" && <div className="cv-auto-note">
      {en?"For both sides, use Images → Double-sided album in card details.":
        "正背面拼图请用「卡牌详情 → 图片展示 → 双面画册」。"}
    </div>}
  </fieldset>;
}
