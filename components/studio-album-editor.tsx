"use client";

import { useEffect, useRef, useState } from "react";
import { albumPreviewUrl, type AlbumSide, type StudioAlbum } from "@/lib/studio-album";
import { toPersistedCardImageRotation } from "@/lib/card-image-rotation";
import { useLanguage } from "./language-provider";
import { fetchCardStatus, type StudioStatus } from "./studio-client";
import { StudioFrameEditor } from "./studio-frame-editor";

type Props={
  id:string; album?:StudioAlbum; onChange?:(album?:StudioAlbum)=>void; disabled?:boolean;
  photoCount?:number; editHref?:string;
};
type Photo=StudioStatus["photos"][number];
type Side=Omit<AlbumSide,"confirmed"> & {confirmed:boolean};

export function StudioAlbumSaveHint() {
  const en=useLanguage().locale==="en";
  return <small>{en?"Save photo changes before making a double-sided album.":"请先保存照片更改，再制作双面画册。"}</small>;
}

export function StudioAlbumButton({id,album,onChange,disabled,photoCount,editHref}:Props) {
  const en=useLanguage().locale==="en";
  const [open,setOpen]=useState(false);
  return <>
    <button type="button" className="btn btn-secondary" aria-haspopup="dialog" disabled={disabled} onClick={()=>setOpen(true)}>
      {album ? (en?"Edit double-sided album":"已用双面画册 · 编辑") : (en?"Double-sided album":"双面画册")}
    </button>
    {album && onChange && <button type="button" className="btn btn-secondary" onClick={()=>onChange()}>
      {en?"Restore default":"恢复默认图片"}
    </button>}
    {open && <AlbumDialog id={id} album={album} onChange={onChange} photoCount={photoCount} editHref={editHref} onClose={()=>setOpen(false)}/>}
  </>;
}

function AlbumDialog({id,album,onChange,onClose,photoCount,editHref}:Props & {onClose:()=>void}) {
  const en=useLanguage().locale==="en";
  const [status,setStatus]=useState<StudioStatus>();
  const [error,setError]=useState(false);
  const ref=useRef<HTMLDialogElement>(null);
  const missing=photoCount!==undefined && photoCount<2;
  const needPhotos=missing || Boolean(status && status.photos.length<2);
  useEffect(()=>{
    ref.current?.showModal();
    if (missing) return;
    const controller=new AbortController();
    void fetchCardStatus(id,controller.signal).then(result=>{
      if (!controller.signal.aborted) {
        if (result) setStatus(result); else setError(true);
      }
    }).catch(()=>{if (!controller.signal.aborted) setError(true);});
    return ()=>controller.abort();
  },[id,missing]);
  return <dialog className={"cv-dialog cv-album"+(needPhotos ? " cv-album-help" : "")} aria-label={en?"Double-sided album":"双面画册"} ref={ref}
    onClose={event=>{if (event.target===event.currentTarget) onClose();}}>
    <div className="cv-toolbar cv-heading">
      <strong>{en?"Double-sided album":"双面画册"}</strong>
      <button type="button" className="btn btn-secondary" onClick={()=>ref.current?.close()}>{en?"Close":"关闭"}</button>
    </div>
    {status?.title && <strong>{status.title}</strong>}
    {needPhotos ? <>
      <strong>{en?"Save one photo of each side first":"请先保存正面和背面各一张照片"}</strong>
      <p>{en?"Add the missing photo in the card editor, save the card, then open Images → Double-sided album. Your photos are combined locally without AI.":
        "在编辑页补充照片并保存，再从「图片展示 → 双面画册」打开。画册用原照在本机拼图，无需 AI 密钥。"}</p>
      {editHref && <div className="cv-toolbar"><a className="btn btn-primary" href={editHref} onClick={()=>ref.current?.close()}>
        {en?"Add photos":"添加照片"}
      </a></div>}
    </> : error ? <p role="alert">{en?"Unable to load photos.":"原照读取失败，请重新打开。"}</p> :
      !status ? <p role="status">{en?"Loading photos…":"读取照片中…"}</p> :
      <AlbumDesigner id={id} album={album} photos={status.photos} onChange={onChange ? next=>{onChange(next);ref.current?.close();} : undefined}/>}
  </dialog>;
}

function fromPhoto(photo:Photo,previous?:AlbumSide):Side {
  return previous && previous.version===photo.version ? {...previous,confirmed:false} :
    {id:photo.id,version:photo.version,rotation:toPersistedCardImageRotation(photo.rotation),confirmed:false};
}

function AlbumDesigner({id,album,photos,onChange}:Props & {photos:Photo[]}) {
  const en=useLanguage().locale==="en";
  const find=(side?:AlbumSide)=>photos.find(photo=>photo.version===side?.version);
  const [front,setFront]=useState(()=>fromPhoto(find(album?.front) ?? photos[0],album?.front));
  const [back,setBack]=useState(()=>fromPhoto(find(album?.back) ?? photos[1],album?.back));
  const [tone,setTone]=useState<StudioAlbum["tone"]>(album?.tone ?? "ivory");
  const [preview,setPreview]=useState<StudioAlbum>();
  const [loaded,setLoaded]=useState(false);
  const [error,setError]=useState(false);
  const distinct=front.id!==back.id;
  function renderSide(side:Side,setSide:(next:Side)=>void,title:string) {
    const photo=photos.find(item=>item.id===side.id)!;
    return <section className="cv-side">
      <div className="cv-toolbar">
        <strong>{title}</strong>
        <select value={photo.id} aria-label={title} onChange={e=>setSide(fromPhoto(photos.find(item=>item.id===e.target.value)!))}>
          {photos.map((item,i)=><option key={item.id} value={item.id}>{en?"Photo ":"照片 "}{i+1}</option>)}
        </select>
      </div>
      <StudioFrameEditor key={photo.version} photo={photo} label={title} frame={side} fixed
        onChange={frame=>setSide({...side,rotation:frame.rotation ?? side.rotation,points:frame.points,confirmed:false})}/>
      <label className="cv-consent">
        <input type="checkbox" checked={side.confirmed} onChange={e=>setSide({...side,confirmed:e.target.checked})}/>
        {en?"Confirm photo, corners and orientation for "+title:"确认"+title+"照片、四角与方向"}
      </label>
    </section>;
  }
  if (preview) return <>
    {!error && <img className="cv-album-image" src={albumPreviewUrl(preview)} alt={en?"Album preview":"双面画册预览"}
      onLoad={()=>setLoaded(true)} onError={()=>setError(true)}/>}
    {error ? <small role="alert">{en?"Sources changed or crop too small. Reopen and check both sides.":"原照已变化或选区过小，请重新打开并核对两面。"}</small> :
      <small>{en?"Check the print, borders and private information on both sides before sharing.":"请核对两面印刷、边缘和背面的隐私信息，再分享或导出。"}</small>}
    <div className="cv-toolbar">
      <button type="button" className="btn btn-secondary" onClick={()=>{setPreview(undefined);setLoaded(false);setError(false);}}>
        {en?"Adjust framing":"调整取景"}
      </button>
      {loaded && <a className="btn btn-secondary" href={albumPreviewUrl(preview)+"&download=jpg"} download>{en?"Download album JPG":"导出画册 JPG"}</a>}
      {onChange && <button type="button" disabled={!loaded} className="btn btn-primary" onClick={()=>onChange(preview)}>
        {en?"Use for this share":"用于本次分享"}
      </button>}
    </div>
  </>;
  return <>
    <small>{en?"Made locally from the original photos. Portrait cards go side by side, landscape cards stack. Wall and group photos stay unchanged.":"本机使用原照排版。正面竖卡左右排，横卡上下排。仅用于分享和导出，不改变展墙与合影。"}</small>
    {album && (!find(album.front) || !find(album.back)) && <p role="alert">{en?"Source photos changed. Confirm both sides again.":"原照已更改，请重新确认正背面。"}</p>}
    <div className="cv-pair">
      {renderSide(front,setFront,en?"Front":"正面")}
      {renderSide(back,setBack,en?"Back":"背面")}
    </div>
    {!distinct && <small role="alert">{en?"Choose two different photos.":"正面和背面需选择不同的照片。"}</small>}
    <div className="cv-toolbar">
      <button type="button" className="btn btn-secondary" onClick={()=>{setFront({...back,confirmed:false});setBack({...front,confirmed:false});}}>
        {en?"Swap sides":"交换正背面"}
      </button>
      <select aria-label={en?"Album background":"画册底色"} value={tone} onChange={e=>setTone(e.target.value as StudioAlbum["tone"])}>
        <option value="ivory">{en?"Ivory":"象牙白"}</option><option value="slate">{en?"Graphite":"石墨灰"}</option>
      </select>
      <button type="button" className="btn btn-primary" disabled={!distinct || !front.confirmed || !back.confirmed}
        onClick={()=>setPreview({cardId:id,tone,front:{...front,confirmed:true},back:{...back,confirmed:true}})}>
        {en?"Preview album":"预览双面画册"}
      </button>
    </div>
  </>;
}
