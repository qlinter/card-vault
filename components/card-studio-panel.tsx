"use client";

import { useCallback, useRef, useState } from "react";
import { StudioJobEditor } from "./studio-job-editor";
import { StudioAlbumButton, StudioAlbumSaveHint } from "./studio-album-editor";
import { StudioProgress } from "./studio-progress";
import { StudioPhotos } from "./studio-photos";
import { fetchCardStatus, updateStudioCard, useStudioPolling, type StudioStatus, type ReviewAction } from "./studio-client";
import { useLanguage } from "./language-provider";
import { studioReason } from "@/lib/studio-messages";
import { maxStoredImageBytes } from "@/lib/card-image-limits.js";

type Props = { id:string; front:{id:string; url:string; rotation:number}; frontChanged:boolean; photoCount:number; photosChanged:boolean };

export function CardStudioPanel({ id, front, frontChanged, photoCount, photosChanged }: Props) {
  const {locale,t} = useLanguage();
  const en = locale === "en";
  const [status, setStatus] = useState<StudioStatus | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [adjust,setAdjust]=useState<StudioStatus>();
  const [framing,setFraming]=useState(false);
  const filePicker = useRef<HTMLInputElement>(null);
  const read = useCallback((signal: AbortSignal) => fetchCardStatus(id, signal), [id]);
  const { refresh, invalidate, loadFailed } = useStudioPolling(read, setStatus, 5000);
  const loadError = en ? "Could not load studio status." : "无法读取展馆图状态。";
  const changedElsewhere = status && (front.id!==status.frontId || front.rotation!==status.rotation);
  const working = Boolean(busy || status?.generating);
  const blocked = working || frontChanged || changedElsewhere || loadFailed;
  async function submit(request:()=>Promise<Response>) {
    if (!status || blocked) return false;
    setBusy(true); setError("");
    invalidate();
    try {
      const response=await request();
      if (!response.ok) throw new Error((await response.json()).error);
      return true;
    } catch (e) { setError(e instanceof Error ? e.message : loadError);return false; }
    finally { await refresh(); setBusy(false); }
  }
  async function act(action: ReviewAction | File) {
    if (!status || blocked) return;
    await submit(async()=>{
      if (action instanceof File) {
        if (action.size > maxStoredImageBytes) throw new Error(en ? "Choose an image of 15 MB or less." : "展馆图不能超过 15MB。");
        const form = new FormData();
        form.set("id", id);
        form.set("version", status.version);
        form.set("image", action);
        return fetch("/api/studio", { method: "POST", body: form });
      }
      return updateStudioCard(id,status,action);
    });
  }
  async function reframe() {
    if (!status?.candidate || blocked) return;
    if (await submit(()=>updateStudioCard(id,status,"discard"))) {
      setAdjust(status);
      setFraming(true);
    }
  }
  const [reason, ...details] = (status?.failure ?? "").split(" ");
  const stage = details.find(item => item.startsWith("stage="))?.slice(6);
  const categories = details.filter(item => item.startsWith("category=")).map(item => item.slice(9));
  const stageLabels: Record<string, string> = en
    ? { input: "Request input", output: "Generated image", unknown: "Unknown stage" }
    : { input: "请求输入", output: "生成结果", unknown: "阶段未知" };
  return <section id="studio-image" className="card-studio-panel" aria-busy={Boolean(working)}>
    <header className="studio-panel-heading">
      <h3>{en ? "Studio image" : "展馆图"}</h3>
      <div className="studio-panel-tools">
        {status && !status.candidate && !status.input && (!framing || status.generating) && <>
          {status.generating ? <span className="cv-progress">{status.paused ? (en ? "Paused" : "已暂停") :
            status.state === "running" ? (en ? "Generating…" : "生成中…") : (en ? "Queued" : "排队中")}</span> :
            status.defaults?.available.length && status.photos?.length ?
              <button type="button" className="btn btn-primary" disabled={Boolean(blocked || photosChanged)}
                aria-expanded={false} onClick={() => setFraming(true)}>
                {status.ready ? (en ? "Regenerate" : "重新生成") : (en ? "Generate studio image" : "生成展馆图")}
              </button> :
              <a className="btn btn-secondary" href="/settings?section=ai#studio-photos">{en ? "Set up AI" : "配置生图"}</a>}
          <input ref={filePicker} hidden type="file" accept="image/jpeg,image/png,image/webp" onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void act(file);
          }} />
          <button type="button" className="btn btn-secondary" disabled={blocked} onClick={() => filePicker.current?.click()}>
            {en ? "Upload studio image" : "上传展馆图"}
          </button>
        </>}
        {((!framing && !status?.input) || photosChanged) && <StudioAlbumButton id={id} photoCount={photoCount} editHref="#archive-images" disabled={Boolean(photosChanged || changedElsewhere)}/>}
        {status?.ready && !framing && !status.input && <a className="btn btn-secondary" href={"/api/studio?id="+encodeURIComponent(id)+"&download=jpg&v="+encodeURIComponent(status.assetVersion ?? "")} download>{en ? "Export JPG" : "导出 JPG"}</a>}
      </div>
    </header>
    {photosChanged && !changedElsewhere && !frontChanged && (status?.defaults?.available.length ? <small>
      {en ? "Save photo changes before generating or making an album." : "请先保存图片更改，再生成展馆图或制作画册。"}
    </small> : <StudioAlbumSaveHint />)}
    {changedElsewhere ? <small role="alert">{en?"Front changed. Reload the page.":"首图已更新，请刷新页面。"}</small>
      : frontChanged ? <small>{en?"Save the new front first.":"请先保存首图更改。"}</small>
      : status?.paused ? <small><a href="/settings?section=ai#studio-photos">{en?"View jobs":"查看生成任务"}</a></small>
      : null}
    {status?.generating && <StudioProgress state={status.state} progress={status.progress}/>}
    {status?.photos?.length && status.defaults && !status.generating && !status.candidate && !photosChanged && (framing || status.input) ?
      <StudioJobEditor key={[status.input?.token ?? adjust?.candidate ?? status.jobToken ?? status.version,
        ...status.photos.map(p=>p.version)].join("/")} id={id} status={status} onClose={() => setFraming(false)}
        adjust={status.input ? undefined : adjust} disabled={Boolean(blocked || photosChanged)} onSubmit={async request=>{
          const ok=await submit(request);
          if (ok) { setAdjust(undefined); setFraming(false); }
          return ok;
        }} /> : null}
    {status?.damaged && <small role="alert">{en ? "Damaged studio image. Upload a replacement or regenerate." : "展馆图已损坏，请上传新图或重新生成。"}</small>}
    {!blocked && status?.failure && !error && <small role="alert">{studioReason(status.failure,en)}</small>}
    {reason === "moderation_blocked" && !status?.candidate && (stage || categories.length > 0) &&
      <details><summary>{en ? "Review details" : "审核详情"}</summary>
        {stage && <div>{en ? "Stage" : "审核阶段"} · {stageLabels[stage] ?? stage}</div>}
        {categories.length > 0 && <div>{en ? "Categories" : "类别"} · {categories.join(", ")}</div>}
      </details>}
    {(error || loadFailed) && <span role="alert">{error ? t(error) : loadError}</span>}
    {status && (status.candidate || !framing && !status.input) && <StudioPhotos key={status.candidate ?? status.version} id={id} status={status}
      front={front} onReview={act} onAdjust={reframe} disabled={Boolean(blocked)} />}
  </section>;
}
