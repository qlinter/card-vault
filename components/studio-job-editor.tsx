"use client";

import { useState } from "react";
import { selectedAngle, type StudioFrame, type StudioEntry } from "@/lib/studio-framing";
import { studioReason } from "@/lib/studio-messages";
import { useLanguage } from "./language-provider";
import { StudioImageOptions, studioFeeNote } from "./studio-entry-controls";
import { postStudio, updateStudioCard, type StudioStatus } from "./studio-client";

export function StudioJobEditor({id,status,adjust,disabled,onClose,onSubmit}:{
  onClose:()=>void;
  id:string;status:StudioStatus;adjust?:StudioStatus;disabled:boolean;onSubmit:(request:()=>Promise<Response>)=>Promise<boolean>
}) {
  const en=useLanguage().locale==="en";
  const {input,photos,defaults}=status;
  const recipe=adjust?.version===status.version ? adjust : status;
  const initial=photos.find(p=>p.version===recipe.photo?.version);
  const [choice,setChoice]=useState(initial?.id ?? photos[0]?.id);
  const [frame,setFrame]=useState<StudioFrame>(initial ? recipe.frame ?? {} : {});
  const [style,setStyle]=useState<StudioEntry["style"]>(recipe.style);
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
      await onSubmit(()=>updateStudioCard(id,status,status.ready || status.damaged ? "redo" : undefined,{style,frame,photo,revision:defaults.revisions?.[activeStyle]}));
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
    </div> : null}
    {selected ? <StudioImageOptions defaults={defaults} style={style} photos={photos} photo={selected} frame={frame}
      onStyle={input ? undefined : setStyle} onPhoto={next => { setChoice(next); setFrame({}); }} onFrame={setFrame}
      regions={initial?.version === selected.version ? input?.regions : undefined}>
      {ready ? <small>{studioFeeNote(defaults, activeStyle, en)}</small> :
        <a href="/settings?section=ai#studio-photos">{en ? "Set up the key for this style" : "为此样式配置密钥"}</a>}
    </StudioImageOptions> : <small>{en ? "Save a clear photo first." : "请先保存一张清晰原照。"}</small>}
    <div className="cv-toolbar">
        <button type="button" className="btn btn-primary" disabled={disabled || !selected || !ready || Boolean(needsChange)}
          onClick={()=>run(input?"confirm":"submit")}>{input ? (en?"Confirm & continue":"确认并继续") : (en?"Confirm generation":"确认生成")}</button>
        {!input && <button type="button" className="btn btn-secondary" onClick={onClose}>{en?"Cancel":"取消"}</button>}
        {input?.canCheckAgain && same && <button type="button" className="btn btn-secondary" disabled={disabled || !ready}
          onClick={()=>run("second-look")}>{en?"Read again · may cost extra":"再判一次 · 可能收费"}</button>}
        {input && <button type="button" disabled={disabled} className="btn btn-secondary" onClick={()=>run("cancel")}>{en?"Save only":"仅保留档案"}</button>}
    </div>
  </div>;
}
