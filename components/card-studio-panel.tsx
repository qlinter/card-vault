"use client";

import { useCallback, useRef, useState } from "react";
import { StudioPhotos } from "./studio-photos";
import { fetchCardStatus, updateStudioCard, useStudioPolling, type StudioStatus, type ReviewAction } from "./studio-client";
import { useLanguage } from "./language-provider";
import { studioReason } from "@/lib/studio-messages";
import { maxStoredImageBytes } from "@/lib/card-image-limits.js";

type Props = { id:string; front:{id:string; url:string; rotation:number}; frontChanged:boolean };

export function CardStudioPanel({ id, front, frontChanged }: Props) {
  const en = useLanguage().locale === "en";
  const [status, setStatus] = useState<StudioStatus | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const filePicker = useRef<HTMLInputElement>(null);
  const read = useCallback((signal: AbortSignal) => fetchCardStatus(id, signal), [id]);
  const { refresh, invalidate, loadFailed } = useStudioPolling(read, setStatus, 5000);
  const loadError = en ? "Could not load studio status." : "无法读取展馆图状态。";
  const changedElsewhere = status && (front.id!==status.frontId || front.rotation!==status.rotation);
  const working = Boolean(busy || status?.generating);
  const blocked = working || frontChanged || changedElsewhere || loadFailed;
  async function act(action?: "redo" | ReviewAction | File) {
    if (!status || blocked) return;
    setBusy(true); setError("");
    invalidate();
    try {
      let response: Response;
      if (action instanceof File) {
        if (action.size > maxStoredImageBytes) throw new Error(en ? "Choose an image of 15 MB or less." : "展馆图不能超过 15MB。");
        const form = new FormData();
        form.set("id", id);
        form.set("version", status.version);
        form.set("image", action);
        response = await fetch("/api/studio", { method: "POST", body: form });
      } else {
        response = await updateStudioCard(id, status, action);
      }
      if (!response.ok) throw new Error((await response.json()).error);
    } catch (e) { setError(e instanceof Error ? e.message : loadError); }
    finally { await refresh(); setBusy(false); }
  }
  const [reason, ...details] = (status?.failure ?? "").split(" ");
  const stage = details.find(item => item.startsWith("stage="))?.slice(6);
  const categories = details.filter(item => item.startsWith("category=")).map(item => item.slice(9));
  const stageLabels: Record<string, string> = en
    ? { input: "Request input", output: "Generated image", unknown: "Unknown stage" }
    : { input: "请求输入", output: "生成结果", unknown: "阶段未知" };
  return <section id="studio-image" className="card-studio-panel" aria-busy={Boolean(working)}>
    <header className="studio-panel-heading">
      <h3>{en ? "AI studio image" : "AI 展馆图"}</h3>
      {status && <div className="studio-panel-tools">
        {!status.candidate && <>
          <button type="button" className="btn btn-secondary" disabled={blocked || !status.hasKey} onClick={() => act(status.ready || status.damaged ? "redo" : undefined)}>
          {status.generating ? (status.paused ? (en ? "Paused" : "已暂停") : status.state==="running" ? (en?"Generating…":"生成中…") : (en?"Queued":"排队中")) : status.ready ? (en ? "Regenerate" : "重新生成") : (en ? "Generate" : "生成展馆图")}</button>
          <input ref={filePicker} hidden type="file" accept="image/jpeg,image/png,image/webp" onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void act(file);
          }} />
          <button type="button" className="btn btn-secondary" disabled={blocked} onClick={() => filePicker.current?.click()}>
            {en ? "Upload studio image" : "上传展馆图"}
          </button>
        </>}
        {status.ready && <a className="btn btn-secondary" href={"/api/studio?id="+encodeURIComponent(id)+"&download=jpg&v="+encodeURIComponent(status.assetVersion ?? "")} download>{en ? "Export JPG" : "导出 JPG"}</a>}
      </div>}
    </header>
    {changedElsewhere ? <small role="alert">{en?"Front changed. Reload the page.":"首图已更新，请刷新页面。"}</small>
      : frontChanged ? <small>{en?"Save the new front first.":"请先保存首图更改。"}</small>
      : status?.paused ? <small><a href="/settings?section=ai#studio-photos">{en?"View jobs":"查看生成任务"}</a></small>
      : status && !status.hasKey && !status.candidate && <small className="studio-key-link"><a href="/settings?section=ai#ai-settings">{en?"Configure image service":"配置生图密钥"}</a></small>}
    {status?.damaged && <small role="alert">{en ? "Damaged studio image. Upload a replacement or regenerate." : "展馆图已损坏，请上传新图或重新生成。"}</small>}
    {!blocked && status?.failure && !error && <small role="alert">{studioReason(status.failure,en)}</small>}
    {reason === "moderation_blocked" && !status?.candidate && (stage || categories.length > 0) &&
      <details><summary>{en ? "Review details" : "审核详情"}</summary>
        {stage && <div>{en ? "Stage" : "审核阶段"} · {stageLabels[stage] ?? stage}</div>}
        {categories.length > 0 && <div>{en ? "Categories" : "类别"} · {categories.join(", ")}</div>}
      </details>}
    {(error || loadFailed) && <span role="alert">{error || loadError}</span>}
    {status && <StudioPhotos key={status.candidate ?? status.version} id={id} status={status}
      front={front} onReview={act} disabled={Boolean(blocked)} />}
  </section>;
}
