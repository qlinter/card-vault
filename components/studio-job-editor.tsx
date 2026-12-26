"use client";

import { useState } from "react";
import { selectedAngle, type StudioFrame, type StudioEntry } from "@/lib/studio-framing";
import { studioReason, studioStyleNames } from "@/lib/studio-messages";
import { useLanguage } from "./language-provider";
import { StudioFrameEditor, StudioPhotoPicker } from "./studio-frame-editor";
import { StudioStyleSelect } from "./studio-entry-controls";
import { postStudio, updateStudioCard, type StudioStatus } from "./studio-client";

export function StudioJobEditor({id,status,adjust,disabled,expanded,onExpand,onSubmit}:{
  expanded:boolean; onExpand:(value:boolean)=>void;
  id:string;status:StudioStatus;adjust?:StudioStatus;disabled:boolean;onSubmit:(request:()=>Promise<Response>)=>Promise<boolean>
}) {
  const en=useLanguage().locale==="en";
  const {input,photos,defaults}=status;
  const recipe=adjust?.version===status.version ? adjust : status;
  const initial=photos.find(p=>p.version===recipe.photo?.version);
  const [choice,setChoice]=useState(initial?.id ?? photos[0]?.id);
  const [frame,setFrame]=useState<StudioFrame>(initial ? recipe.frame ?? {} : {});
  const [style,setStyle]=useState<StudioEntry["style"]>(recipe.style);
  const open=Boolean(input || expanded);
  const selected=photos.find(p=>p.id===choice);
  const sameCrop=selected && selected.version===initial?.version && JSON.stringify(frame.points)===JSON.stringify(status.frame?.points);
  const same=sameCrop && selectedAngle(frame,selected.rotation)===selectedAngle(status.frame ?? {},selected.rotation);
  const ready=defaults.available.includes(style ?? defaults.style);
  const needsChange=input && (input.reason==="angle" ? same : sameCrop && ["multiple","absent","unclear"].includes(input.reason));
  const activeStyle=style ?? defaults.style;
  async function run(action:"confirm"|"second-look"|"cancel"|"submit") {
    if (disabled || !status.jobToken && action!=="submit") return;
    if (action==="cancel") {
      await onSubmit(()=>postStudio({action:"cancel",token:status.jobToken}));
      return;
    }
    if (!selected || !ready) return;
    const photo={id:selected.id,version:selected.version};
    if (action==="submit") {
      await onSubmit(()=>updateStudioCard(id,status,status.ready || status.damaged ? "redo" : undefined,{style,frame,photo}));
      return;
    }
    if (action==="second-look" && !window.confirm(en
      ? "Send this photo for one more paid reading? If clear, the existing image job will continue."
      : "额外发送 1 次判卡请求，可能收费。通过后将继续原生图任务。确认继续吗？")) return;
    await onSubmit(()=>postStudio({id,action,token:status.jobToken!,inputToken:input?.token,
      acceptCost:action==="second-look",version:status.version,frame,photo}));
  }
  return <div className="cv-job-controls">
    {input ? <div className="cv-review-note">
      <strong>{en?"Saved · Check source photo":"档案已保存 · 待确认原照"}</strong>
      <span>{studioReason(input.reason,en)}</span>
    </div> : <button type="button" className="btn btn-secondary" disabled={disabled} aria-expanded={open}
      onClick={()=>onExpand(!open)}>{open ? (en?"Close framing":"收起取景") : (en?"Frame & choose style":"取景与样式")}</button>}
    {open && <>
      <div className="cv-toolbar">
        {input ? <strong>{studioStyleNames[activeStyle][en?1:0]}</strong> :
          <StudioStyleSelect style={style} onChange={setStyle} defaults={defaults}/>}
        {!ready && <a href="/settings?section=ai#ai-settings">{en?"Configure keys":"配置读图与生图密钥"}</a>}
      </div>
      {photos.length>1 && <StudioPhotoPicker photos={photos} active={choice} label={en?"Source photo":"生图原照"}
        onSelect={next=>{if (choice!==next) {setChoice(next);setFrame({});}}}/>}
      {selected ? <StudioFrameEditor key={selected.version} photo={selected} frame={frame} onChange={setFrame}
        regions={initial?.version===selected.version ? input?.regions : undefined}/> :
        <small>{en?"Save a clear photo first.":"请先保存一张清晰原照。"}</small>}
      <small>{en?"Only this studio copy changes. Remote reading, generation and verification can incur fees.":"只处理展馆图副本。远程判卡、生图和核对可能收费。"}</small>
      <div className="cv-toolbar">
        <button type="button" className="btn btn-primary" disabled={disabled || !selected || !ready || Boolean(needsChange)}
          onClick={()=>run(input?"confirm":"submit")}>{input ? (en?"Confirm & continue":"确认并继续") : (en?"Generate with selection":"按本次取景生成")}</button>
        {input?.canCheckAgain && same && <button type="button" className="btn btn-secondary" disabled={disabled || !ready}
          onClick={()=>run("second-look")}>{en?"Read again · may cost extra":"再判一次 · 可能收费"}</button>}
        {input && <button type="button" disabled={disabled} className="btn btn-secondary" onClick={()=>run("cancel")}>{en?"Save only":"仅保留档案"}</button>}
      </div>
    </>}
  </div>;
}
