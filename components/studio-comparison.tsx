"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { StudioIssue } from "@/lib/studio-assessment";
import type { Box } from "@/lib/studio-framing";
import { studioChecks } from "@/lib/studio-messages";
import { useLanguage } from "./language-provider";

type Photo={path:string;rotation:number;label:string};
type Point=[number,number];
type View={zoom:number;centers:[Point,Point];issue?:StudioIssue};
const whole=():View=>({zoom:1,centers:[[.5,.5],[.5,.5]]});
const clamp=(n:number)=>Math.max(0,Math.min(1,n));
const center=(b:Box):Point=>[(b[0]+b[2])/2,(b[1]+b[3])/2];
function focused(issue?:StudioIssue):View {
  if (!issue?.original || !issue.candidate) return {...whole(),issue};
  const span=Math.max(...[issue.original,issue.candidate].map(b=>Math.max(b[2]-b[0],b[3]-b[1])));
  return {zoom:Math.max(1,Math.min(8,.68/span)),centers:[center(issue.original),center(issue.candidate)],issue};
}

function Pane({photo,box,point,zoom,pan,changeZoom}:{
  photo:Photo;box?:Box;point:Point;zoom:number;pan:(dx:number,dy:number)=>void;changeZoom:(delta:number)=>void
}) {
  const en=useLanguage().locale==="en";
  const ref=useRef<HTMLButtonElement>(null);
  const prev=useRef<Point | null>(null);
  const [ratio,setRatio]=useState(1);
  const [size,setSize]=useState({width:1,height:1});
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    const el=ref.current!;
    const observer=new ResizeObserver(([entry])=>setSize({width:entry.contentRect.width,height:entry.contentRect.height}));
    observer.observe(el);
    function wheel(event:WheelEvent) {
      event.preventDefault();
      changeZoom(event.deltaY<0 ? .5 : -.5);
    }
    el.addEventListener("wheel",wheel,{passive:false});
    return ()=>{ observer.disconnect();el.removeEventListener("wheel",wheel); };
  },[changeZoom]);
  const turned=Boolean(photo.rotation%180);
  const display=turned ? 1/ratio : ratio;
  const width=Math.min(size.width,size.height*display)*zoom;
  const height=width/display;
  function keys(e:KeyboardEvent) {
    if (!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","+","=","-"].includes(e.key)) return;
    e.preventDefault();
    if (e.key.length===1) changeZoom(e.key==="-" ? -.5 : .5);
    else pan((e.key==="ArrowRight" ? 1 : e.key==="ArrowLeft" ? -1 : 0)*.18/zoom,
      (e.key==="ArrowDown" ? 1 : e.key==="ArrowUp" ? -1 : 0)*.18/zoom);
  }
  return <section className="cv-compare-photo">
    <strong>{photo.label}</strong>
    <button type="button" className="cv-pan" ref={ref} aria-label={photo.label} onKeyDown={keys}
      onClick={e=>{if (e.detail===0 || e.detail===2) changeZoom(zoom>1 ? 1-zoom : 1);}}
      onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);prev.current=[e.clientX,e.clientY];}}
      onPointerMove={e=>{
        if (!prev.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        pan((prev.current[0]-e.clientX)/width,(prev.current[1]-e.clientY)/height);
        prev.current=[e.clientX,e.clientY];
      }} onLostPointerCapture={()=>{prev.current=null;}}>
      {failed ? <span role="alert">{en?"Image unavailable. Reload to check the source.":"无法读取图片，请刷新后核对原照。"}</span> :
        <span className="cv-compare-position" style={{width,height,transform:"translate("+(-100*point[0])+"%,"+(-100*point[1])+"%)"}}>
          <img alt={photo.label} src={photo.path} draggable={false} onError={()=>setFailed(true)}
            onLoad={e=>setRatio(e.currentTarget.naturalWidth/e.currentTarget.naturalHeight)}
            style={{width:turned?height:width,height:turned?width:height,transform:"translate(-50%,-50%) rotate("+photo.rotation+"deg)"}}/>
          {box && <span className="cv-target" style={{left:100*box[0]+"%",top:100*box[1]+"%",width:100*(box[2]-box[0])+"%",height:100*(box[3]-box[1])+"%"}}/>}
        </span>}
    </button>
  </section>;
}

export function StudioComparison({left,right,issues=[],onClose}:{
  left:Photo;right:Photo;issues?:StudioIssue[];onClose:()=>void
}) {
  const en=useLanguage().locale==="en";
  const dialog=useRef<HTMLDialogElement>(null);
  const [linked,setLinked]=useState(true);
  const [view,setView]=useState(()=>focused(issues.find(item=>item.original && item.candidate)));
  useEffect(()=>{dialog.current?.showModal();},[]);
  const changeZoom=useCallback((delta:number)=>setView(old=>({...old,zoom:Math.min(12,Math.max(1,old.zoom+delta))})),[]);
  function pan(index:number,dx:number,dy:number) {
    setView(old=>({...old,centers:old.centers.map(([x,y],i)=>linked || i===index ?
      [clamp(x+dx),clamp(y+dy)] : [x,y]) as [Point,Point]}));
  }
  return <dialog className="cv-dialog cv-comparison" ref={dialog} onClose={onClose} aria-label={en?"Compare details":"细节对照"}>
    <div className="cv-toolbar cv-heading">
      <strong>{en?"Compare details":"细节对照"}</strong>
      <button type="button" className="btn btn-secondary" onClick={()=>dialog.current?.close()}>{en?"Close":"关闭"}</button>
    </div>
    {issues.length>0 && <div className="cv-toolbar cv-issues">
      {issues.map(item=><button type="button" key={item.field} aria-pressed={view.issue===item}
        onClick={()=>setView(focused(item))}>
        {studioChecks[item.field][en?1:0]} · {item.result==="changed" ? (en?"Possible change":"疑似变化") : (en?"Unclear":"待核对")}
      </button>)}
    </div>}
    <div className="cv-toolbar">
      <button type="button" className="btn btn-secondary" aria-label={en?"Zoom out":"缩小"} disabled={view.zoom<=1} onClick={()=>changeZoom(-.5)}>−</button>
      <output>{view.zoom.toFixed(1)}×</output>
      <button type="button" className="btn btn-secondary" aria-label={en?"Zoom in":"放大"} disabled={view.zoom>=12} onClick={()=>changeZoom(.5)}>＋</button>
      <button type="button" className="btn btn-secondary" onClick={()=>setView(whole())}>{en?"Fit both":"恢复整图"}</button>
      <button type="button" className="btn btn-secondary" aria-pressed={linked} onClick={()=>setLinked(!linked)}>
        {linked ? (en?"Linked pan":"联动拖移") : (en?"Independent pan":"分别拖移")}
      </button>
    </div>
    <div className="cv-pair">
      <Pane photo={left} point={view.centers[0]} box={view.issue?.original} zoom={view.zoom} pan={(x,y)=>pan(0,x,y)} changeZoom={changeZoom}/>
      <Pane photo={right} point={view.centers[1]} box={view.issue?.candidate} zoom={view.zoom} pan={(x,y)=>pan(1,x,y)} changeZoom={changeZoom}/>
    </div>
    <small>{view.issue && !view.issue.original ? (en?"No reliable paired location. Zoom in and check manually.":"两张图无法可靠定位到同一区域，请手动放大核对。") :
      (en?"Scroll or use + and − to zoom. Drag or use arrow keys to pan. Verify against the original.":"滚轮或加减键缩放，拖动或用方向键移动。请以原照为准。")}</small>
  </dialog>;
}
