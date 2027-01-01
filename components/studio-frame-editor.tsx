"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { angles, fullFrame, selectedAngle, turnPoint, validQuad, type Quad, type StudioFrame, type StudioPhoto } from "@/lib/studio-framing";
import { useLanguage } from "./language-provider";

type Props={
  photo:StudioPhoto; frame:StudioFrame; onChange:(frame:StudioFrame)=>void;
  regions?:Quad[]; fixed?:boolean; label?:string;
};

const clamp=(n:number)=>Math.min(1,Math.max(0,n));
const indices=[0,2,4,6];

export function StudioFrameEditor({photo,frame,onChange,regions=[],fixed=false,label}:Props) {
  const en=useLanguage().locale==="en";
  const box=useRef<HTMLDivElement>(null);
  const [size,setSize]=useState({src:"",ratio:1});
  const angle=selectedAngle(frame,photo.rotation);
  const rotation=angle ?? 0;
  const aspect=size.src===photo.url ? size.ratio : 1;
  const ratio=rotation%180 ? 1/aspect : aspect;
  const points=frame.points ?? fullFrame;
  const at=(quad:Quad,i:number)=>turnPoint(quad[i],quad[i+1],rotation);
  const polygon=(quad:Quad)=>indices.map(i=>at(quad,i).join(",")).join(" ");
  function move(i:number,x:number,y:number) {
    const next=points.slice() as Quad;
    [next[i],next[i+1]]=turnPoint(clamp(x),clamp(y),(360-rotation)%360);
    if (validQuad(next)) onChange({...frame,points:next});
  }
  function drag(e:PointerEvent<HTMLButtonElement>,i:number) {
    if (!box.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const rect=box.current.getBoundingClientRect();
    move(i,(e.clientX-rect.left)/rect.width,(e.clientY-rect.top)/rect.height);
  }
  function nudge(e:KeyboardEvent<HTMLButtonElement>,i:number) {
    const directions:Record<string,[number,number]>={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
    const dir=directions[e.key];
    if (!dir) return;
    e.preventDefault();
    const [x,y]=at(points,i);
    const unit=e.shiftKey ? .02 : .003;
    move(i,x+dir[0]*unit,y+dir[1]*unit);
  }
  return <div className="cv-frame">
    <div className="cv-frame-stage">
      <div className="cv-frame-box" ref={box} style={{aspectRatio:ratio,width:"min(100%, "+(ratio*398)+"px, "+(ratio*44)+"vh)"}}>
        <img alt={label ?? (en?"Source photo":"生图原照")} src={photo.url} draggable={false}
          onLoad={e=>setSize({src:photo.url,ratio:e.currentTarget.naturalWidth/e.currentTarget.naturalHeight || 1})}
          style={{width:rotation%180 ? (100/ratio)+"%" : "100%",height:rotation%180 ? (100*ratio)+"%" : "100%",
            transform:"translate(-50%, -50%) rotate("+rotation+"deg)"}} />
        <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
          {frame.points && <path d={"M0,0 H1 V1 H0 Z M"+polygon(points)+" Z"} fillRule="evenodd" fill="rgba(11,21,28,.47)" />}
          {regions.map((quad,i)=><polygon key={i} points={polygon(quad)} vectorEffect="non-scaling-stroke"
            className="cv-detected" onClick={()=>onChange({...frame,points:quad})} />)}
          <polygon points={polygon(points)} vectorEffect="non-scaling-stroke" className="cv-boundary" />
        </svg>
        {indices.map((i,number)=>{
          const [x,y]=at(points,i);
          return <button key={i} type="button" className="cv-handle" style={{left:x*100+"%",top:y*100+"%"}}
            aria-label={(en?"Corner ":"取景角 ")+(number+1)}
            onPointerDown={e=>{e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);}}
            onPointerMove={e=>drag(e,i)} onKeyDown={e=>nudge(e,i)} />;
        })}
      </div>
    </div>
    {regions.length>0 && <div className="cv-toolbar">
      {regions.map((region,i)=><button type="button" className="btn btn-secondary" key={i}
        aria-pressed={JSON.stringify(region)===JSON.stringify(frame.points)}
        onClick={()=>onChange({...frame,points:region})}>{en?"Select card ":"选择实物 "}{i+1}</button>)}
    </div>}
    <div className="cv-toolbar cv-directions" role="group" aria-label={en?"Reading direction":"正读方向"}>
      {!fixed && <button type="button" aria-pressed={angle===null} onClick={()=>onChange({...frame,rotation:null})}>{en?"Auto":"自动"}</button>}
      {angles.map(value=><button type="button" key={value} aria-pressed={angle===value}
        onClick={()=>onChange({...frame,rotation:value})}>{value}°</button>)}
      <button type="button" className="cv-reset" onClick={()=>onChange({rotation:frame.rotation})}>{en?"Full photo":"恢复整图"}</button>
    </div>
    <small>{en ? "Drag corners or use arrow keys. Keep the holder and label in frame." : "拖动四角或用方向键微调，保留卡壳和评级签。"}
      {!fixed && (en ? " Auto detects orientation. 0° keeps the original." : "自动判断方向，0° 保持原方向。")}</small>
  </div>;
}

export function StudioPhotoPicker({photos,active,onSelect,label}:{
  photos:StudioPhoto[]; active:string; onSelect:(id:string)=>void;label:string
}) {
  const en=useLanguage().locale==="en";
  return <div className="cv-photo-picker" role="group" aria-label={label}>
    {photos.map((photo,i)=><button key={photo.id} type="button" aria-pressed={active===photo.id} onClick={()=>onSelect(photo.id)}>
      <img src={photo.url} alt="" style={{transform:"rotate("+photo.rotation+"deg)"}}/>
      <span>{en?"Photo "+(i+1):"照片 "+(i+1)}</span>
    </button>)}
  </div>;
}
