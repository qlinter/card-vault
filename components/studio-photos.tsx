"use client";

import { StudioComparison } from "./studio-comparison";
import { useState } from "react";
import { studioImageUrl, studioPreviewUrl } from "@/lib/showcase-source";
import type { ReviewAction, StudioStatus } from "./studio-client";
import { studioStyleLabel } from "@/lib/studio-messages";
import { useLanguage } from "./language-provider";
import { ShowcaseImage } from "./showcase-image";
import { ShowcaseLightbox } from "./showcase-lightbox";

type Props = {
  id: string;
  status: StudioStatus;
  front: { url:string; rotation:number };
  disabled: boolean;
  onReview: (action: ReviewAction) => void;
  showFront?: boolean;
  onAdjust?:()=>void;
};

export function StudioPhotos({id, status, front, disabled, onReview, showFront=false,onAdjust}: Props) {
  const en = useLanguage().locale === "en";
  const [index,setIndex] = useState<number|null>(null);
  const [loaded,setLoaded] = useState(false);
  const [comparing,setComparing]=useState(false);
  const saved = status.evidence ? {id:"source",path:status.evidence,rotation:0,label:en?"Source photo":"生图原照"} : {id:"front", path:front.url, rotation:front.rotation, label:en?"Front photo":"录入首图"};
  const current = status.ready ? {id:"current",path:studioPreviewUrl(status.version,{version:status.assetVersion}),rotation:0,label:en?"Current studio image":"当前展馆图"} : null;
  const proposed = status.candidate ? {id:"preview",path:studioPreviewUrl(status.version,{candidate:status.candidate}),rotation:0,label:en?"Proposed studio image":"待采用的展馆图"} : null;
  const images = [saved,...(current?[current]:[]),...(proposed?[proposed]:[])];
  const active = index===null ? null : images[index];

  function zoomButton(image:typeof saved, thumbnail?:string) {
    const origin = image === proposed ? status.previewOrigin : image === current ? status.origin : null;
    const source = origin?.kind === "upload" ? (en ? "Local upload" : "本机上传")
      : origin?.kind === "ai" ? [origin.provider === "openai" ? "OpenAI" : "MiniMax", origin.imageModel, studioStyleLabel(origin, en)].join(" · ") : undefined;
    return <button type="button" className="studio-zoom" title={source} aria-label={image.label} aria-haspopup="dialog" onClick={()=>setIndex(images.indexOf(image))}>
      {showFront
        ? <ShowcaseImage src={image.path} alt={image.label} rotation={image.rotation} eager shadow={false}
          onStatus={image===proposed ? state=>setLoaded(state==="loaded") : undefined} />
        : <img className={thumbnail?"studio-current-photo":undefined} src={thumbnail ?? image.path} alt={image.label}
          onLoad={image===proposed ? ()=>setLoaded(true) : undefined} />}
    </button>;
  }
  const discardButton = <button type="button" className="btn btn-secondary" disabled={disabled} onClick={()=>onReview("discard")}>
    {current ? (en ? "Keep original image" : "保留原图") : (en ? "Discard preview" : "放弃新图")}
  </button>;

  return <>
    {proposed ? <div className="studio-compare">
      {showFront && <figure>{zoomButton(saved)}
        <figcaption>{current ? saved.label : discardButton}</figcaption>
      </figure>}
      {current && <figure>{zoomButton(current)}
        <figcaption>{discardButton}</figcaption>
      </figure>}
      <figure>{zoomButton(proposed)}
        <figcaption>
          <button type="button" className="btn btn-secondary" disabled={disabled || !loaded || status.sourceChanged} onClick={()=>onReview("adopt")}>{en ? "Use new image" : "采用新图"}</button>
          {!showFront && !current && discardButton}
        </figcaption>
      </figure>
    </div> : current && <div className="studio-photo-frame">{zoomButton(current,studioImageUrl(id,true,status.assetVersion))}</div>}
    {status.sourceChanged ? <small role="alert">{proposed ?
      (en?"Source changed. Discard this preview and choose a current photo.":"原照已变更，请放弃旧候选图并重新选择照片。") :
      (en?"The original selection changed. Pick a new source before regenerating.":"原照已变更，重新生成前请选择新的生图来源。")}</small> : (proposed || current) && <div className="cv-toolbar cv-review-actions">
      <button type="button" className="btn btn-secondary" aria-haspopup="dialog" onClick={()=>setComparing(true)}>
        {en?"Compare details":"细节对照"}{status.issues?.length ? " · "+status.issues.length : ""}
      </button>
      {proposed && onAdjust && <button type="button" className="btn btn-secondary" disabled={disabled} onClick={onAdjust}>
        {en?"Discard & reframe":"放弃新图并调整取景"}
      </button>}
      {status.canRecheck && <button type="button" className="btn btn-secondary" disabled={disabled}
        onClick={()=>{if (window.confirm(en?"Verify this result once more? One reading may be billed. No new image is generated.":
          "仅重新核对已有成图，额外调用 1 次读图服务，可能收费。确认继续吗？")) onReview("recheck");}}>
        {en?"Verify again":"仅重试核对"}
      </button>}
    </div>}
    {comparing && (proposed || current) && <StudioComparison left={saved} right={(proposed ?? current)!}
      issues={status.issues} onClose={()=>setComparing(false)}/>}
    {index!==null && active && <ShowcaseLightbox cardTitle={active.label} images={images} activeIndex={index}
      rotation={active.rotation} onSelect={setIndex} onClose={()=>setIndex(null)} />}
  </>;
}
