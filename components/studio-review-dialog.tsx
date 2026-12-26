"use client";

import { useEffect, useRef, useState } from "react";
import { studioReason } from "@/lib/studio-messages";
import { useLanguage } from "./language-provider";
import { StudioPhotos } from "./studio-photos";
import { fetchCardStatus, updateStudioCard, type ReviewAction, type StudioStatus } from "./studio-client";

export type ReviewCard = { id:string; title:string };
type Props = { cards:ReviewCard[]; start:string; onClose:()=>void };

// Freeze the order on open. Background polling must never move a decision to another card.
export function StudioReviewDialog({ cards, start, onClose }: Props) {
  const en = useLanguage().locale === "en";
  const dialog = useRef<HTMLDialogElement>(null);
  const [remaining,setRemaining] = useState(cards);
  const [id,setId] = useState(start);
  const [status,setStatus] = useState<StudioStatus>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [reload,setReload] = useState(0);
  const index = remaining.findIndex(card=>card.id===id);
  const changed = en?"Preview changed. Reload to review.":"预览已更新，请重新核对。";
  const failed = en?"Could not load the preview.":"无法读取预览。";
  useEffect(()=>{dialog.current?.showModal();},[]);
  useEffect(()=>{
    const controller = new AbortController();
    async function read() {
      const data = await fetchCardStatus(id, controller.signal);
      if (controller.signal.aborted) return;
      if (data?.candidate && !data.generating) setStatus(data);
      else setError(changed);
    }
    void read().catch(()=>{if (!controller.signal.aborted) setError(failed);});
    return ()=>controller.abort();
  },[id,reload,changed,failed]);

  function select(next:string) {
    setStatus(undefined);
    setError("");
    if (next===id) setReload(value=>value+1);
    else setId(next);
  }
  async function decide(action:ReviewAction) {
    if (!status?.candidate || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await updateStudioCard(id, status, action);
      if (response.status===409) {
        setStatus(undefined);
        setError(changed);
        return;
      }
      if (!response.ok) throw new Error();
      if (action==="recheck") { dialog.current?.close();return; }
      const rest = remaining.filter(card=>card.id!==id);
      if (!rest.length) dialog.current?.close();
      else {
        setRemaining(rest);
        select(rest[index % rest.length].id);
      }
    } catch {
      setError(en?"Could not update this image. Check the preview.":"操作未完成，请检查预览。");
    } finally { setBusy(false); }
  }

  return <dialog className="studio-jobs studio-review" ref={dialog} aria-label={en?"Review studio images":"核对展馆图"}
    onCancel={event=>{if (busy) event.preventDefault();}}
    onClose={event=>{if (event.target===event.currentTarget) onClose();}}>
    <header>
      <div>
        <strong>{status?.player}</strong>
        <span>{status?.title ?? remaining[index].title}</span>
      </div>
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={()=>dialog.current?.close()}>{en?"Close":"关闭"}</button>
    </header>
    {status?.failure && <p role="alert">{studioReason(status.failure,en)}</p>}
    {error && <p role="alert">{error} <button type="button" className="btn btn-secondary" disabled={busy}
      onClick={()=>select(id)}>{en?"Reload":"重新读取"}</button></p>}
    {status ? <StudioPhotos key={status.candidate} id={id} status={status} showFront disabled={busy}
      front={{url:status.frontPath,rotation:status.rotation}} onReview={decide} />
      : !error && <p role="status">{en?"Loading…":"读取中…"}</p>}
    {remaining.length>1 && <footer className="studio-page">
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={()=>select(remaining[(index+remaining.length-1)%remaining.length].id)}>{en?"Previous":"上一张"}</button>
      <span aria-live="polite">{index+1} / {remaining.length}</span>
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={()=>select(remaining[(index+1)%remaining.length].id)}>{en?"Next":"下一张"}</button>
    </footer>}
  </dialog>;
}
