"use client";

import { useState, type ReactNode } from "react";
import type { PublicAiSettings } from "@/lib/ai-settings";
import { studioStyleNames } from "@/lib/studio-messages";
import { studioModels, studioStyles, studioMiniMaxModels, validStudioRoute, type StudioRoute } from "@/lib/ai-settings-core";
import type { StudioModelLists } from "./use-studio-models";
import { StudioTrialActions } from "./studio-trial";
import { useLanguage } from "./language-provider";

type Fields = PublicAiSettings["studio"];
type Props = {
  children: ReactNode;
  value: Fields; saved: Fields; disabled: boolean; loading: boolean; keyChanged: boolean;
  expanded: boolean; onExpand: (open: boolean) => void; onChange: (patch: Partial<Fields>) => void;
  style: Fields["style"]; onStyle: (style: Fields["style"]) => void; lists: StudioModelLists;
};

function ModelChoice({label,value,fallback,models,disabled,onChange}:{
  label:string; value?:string; fallback:string; models:string[]; disabled:boolean;
  onChange:(value?:string)=>void;
}) {
  const en=useLanguage().locale==="en";
  const [manual,setManual]=useState(false);
  // A saved or typed model stays selectable even when it is not in a refreshed list.
  const options=[...new Set(value ? [value,...models] : models)];
  return <div className="cv-model-choice">
    <label className="field">
      <span>{label}</span>
      {manual ? <input type="text" maxLength={128} placeholder={fallback} disabled={disabled}
        value={value ?? ""} onChange={e=>onChange(e.target.value.trim() || undefined)}/> :
        <select value={value ?? ""} disabled={disabled} title={value || fallback} onChange={e=>{
          if (e.target.value==="@manual") setManual(true);
          else onChange(e.target.value || undefined);
        }}>
          <option value="">{en?"Default":"默认"} · {fallback}</option>
          {options.map(id=><option key={id} value={id}>{id}</option>)}
          <option value="@manual">{en?"Enter model ID…":"手动输入模型名…"}</option>
        </select>}
    </label>
    {manual && <button type="button" className="btn btn-secondary" disabled={disabled}
      onClick={()=>setManual(false)}>{en?"Use list":"从列表选择"}</button>}
  </div>;
}

export function StudioRoutes({children,value,saved,style,onStyle,expanded,onExpand,disabled,loading,keyChanged,onChange,lists}:Props) {
  const en=useLanguage().locale==="en";
  const [reset,setReset]=useState(0);
  const route=value.routes?.[style] ?? {};
  const chosen=studioModels(value,route);
  const defaults=studioModels(value,{imageProvider:chosen.imageProvider,readerProvider:chosen.readerProvider});
  const original=studioModels(saved,saved.routes?.[style]);
  const changed=Object.keys(chosen).some(key=>chosen[key as keyof StudioRoute]!==original[key as keyof StudioRoute]);
  const custom=Object.values(route).some(Boolean);
  function setRoute(next:StudioRoute) {
    const routes={...value.routes};
    if (Object.values(next).some(Boolean)) routes[style]=next;
    else delete routes[style];
    onChange({routes});
  }
  function controls(part:"reader"|"image") {
    const vision=part==="reader";
    const providerKey=vision?"readerProvider":"imageProvider";
    const modelKey=vision?"readerModel":"imageModel";
    const provider=chosen[providerKey];
    const listing=lists[provider];
    const models=vision ? listing?.readerModels ?? [] :
      listing?.models.length ? listing.models : provider==="minimax" ? [...studioMiniMaxModels] : [];
    return <div className="cv-route-row">
      <label className="field">
        <span>{vision ? (en?"Reading & verification":"判卡与核对") : (en?"Image generation":"单卡生图")}</span>
        <select value={route[providerKey] ?? ""} disabled={disabled} onChange={e=>{
          const next={...route,[providerKey]:e.target.value || undefined};
          const resolved=studioModels(value,next);
          if (resolved.imageProvider!==chosen.imageProvider) delete next.imageModel;
          if (resolved.readerProvider!==chosen.readerProvider) delete next.readerModel;
          setRoute(next);
        }}>
          <option value="">{vision ? (en?"Match generator":"跟随生图服务") : (en?"Use default service":"跟随默认服务")} · {
            (vision?chosen.imageProvider:value.provider)==="minimax" ? "MiniMax" : "OpenAI"}</option>
          <option value="openai">OpenAI</option>
          <option value="minimax">MiniMax</option>
        </select>
      </label>
      <ModelChoice key={style+part+provider+reset} label={vision ? (en?"Reading model":"读图模型") : (en?"Generation model":"生图模型")}
        value={route[modelKey]} fallback={defaults[modelKey]} models={models} disabled={disabled || loading}
        onChange={id=>setRoute({...route,[modelKey]:id})}/>
    </div>;
  }
  return <div className="cv-routes">
    <button type="button" className="cv-advanced-toggle" aria-expanded={expanded} onClick={()=>onExpand(!expanded)}>
      {en?"Advanced · Image and style models":"高级设置 · 图片模型与样式"}<span aria-hidden="true">{expanded?"−":"+"}</span>
    </button>
    {expanded && <div className="cv-routes-body">
      {children}
      <strong>{en ? "Models for individual styles" : "按样式指定模型"}</strong>
      <div className="cv-toolbar cv-route-style">
        <label>{en?"Style to edit":"要设置的样式"}
          <select disabled={disabled} value={style} onChange={e=>onStyle(e.target.value as Fields["style"])}>
            {studioStyles.map(id=><option key={id} value={id}>{studioStyleNames[id][en?1:0]}{id===value.style?(en?" (default)":"（默认）"):""}</option>)}
          </select>
        </label>
        <button type="button" className="btn btn-secondary" disabled={disabled || !custom}
          onClick={()=>{ setRoute({}); setReset(r=>r+1); }}>{en?"Reset style models":"恢复默认模型"}</button>
      </div>
      {controls("reader")}{controls("image")}
      <StudioTrialActions value={{style,archive:value.archive,album:value.album}} route={chosen} changed={changed}
        disabled={disabled || !validStudioRoute(route)} keyChanged={keyChanged}/>
    </div>}
  </div>;
}
