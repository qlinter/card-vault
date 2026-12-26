"use client";

import { useRef, useState, type ReactNode } from "react";
import { SettingsSubsection } from "./settings-subsection";
import { useLanguage } from "./language-provider";
import { fetchInventory, postStudio, useStudioPolling, type Inventory } from "./studio-client";
import { StudioReviewDialog, type ReviewCard } from "./studio-review-dialog";
import { StudioProgress } from "./studio-progress";
import { StudioBatchDialog } from "./studio-batch-dialog";
import { studioReason, studioStyleLabel } from "@/lib/studio-messages";

type Job = Inventory["jobs"][number];

export function StudioRecovery({ hasKey, dirty, revision, children }: { hasKey: boolean; dirty:boolean; revision:number; children?: ReactNode }) {
  const en=useLanguage().locale==="en";
  const [inventory,setInventory]=useState<Inventory>();
  const [busy,setBusy]=useState(false), [error,setError]=useState("");
  const [review,setReview]=useState<{cards:ReviewCard[];start:string}>();
  const [choosing,setChoosing]=useState(false);
  const modal=useRef<HTMLDialogElement>(null);
  const jobs=inventory?.jobs ?? [];
  const running: Job[] = [], queued: Job[] = [], finished: Job[] = [];
  for (const job of jobs) {
    if (job.state === "running") running.push(job);
    else if (job.state === "waiting") queued.push(job);
    else finished.push(job);
  }
  const waiting = queued.length;
  const polling = running.length > 0 || (waiting > 0 && !inventory?.paused);
  const { refresh, loadFailed } = useStudioPolling(fetchInventory, setInventory, polling ? 3500 : 0, { hasKey, revision });

  async function act(action:"pause"|"resume"|"missing"|"clear"|"cancel", token?:string) {
    if (busy || (action==="missing" && (dirty || !hasKey))) return;
    setBusy(true); setError("");
    try {
      const response = await postStudio({ action, token, revision: action === "missing" ? inventory?.revision : undefined });
      if (response.status===409) setError(action==="cancel" ? (en?"Job has changed.":"任务状态已更新。") : en?"List changed. Check the new count.":"待生成列表已更新，请核对数量。");
      else if (!response.ok) throw new Error();
      await refresh();
    } catch { setError(en?"Could not update jobs. Check the saved settings.":"无法更新任务，请检查已保存的设置。"); }
    finally { setBusy(false); }
  }

  const states=en ? {input:"Check photo",waiting:"Waiting",running:"Generating",done:"Complete",review:"Awaiting review",failed:"Failed"}
    : {input:"待确认原照",waiting:"等待生成",running:"正在生成",done:"已完成",review:"待确认",failed:"生成失败"};
  const edit=(id:string)=>"/cards/"+encodeURIComponent(id)+"/edit#studio-image";
  const ordered = [...running, ...queued, ...finished.reverse()];
  type Filter = "input" | "all" | "active" | "review" | "failed" | "done" | "stale";
  const [filter,setFilter] = useState<Filter>("all");
  const filters = {
    input:states.input, all:en?"All jobs":"全部任务", active:en?"In progress":"进行中", review:states.review,
    failed:states.failed, done:states.done, stale:en?"Stale":"已失效"
  };
  const feedback=loadFailed ? (en?"Could not load jobs.":"任务读取失败。") : error;
  const pendingReview=new Set(inventory?.previews?.map(card=>card.id));
  const tracked=new Set(jobs.filter(job=>!job.stale && job.ownsPreview).map(job=>job.id));
  const previews=filter==="all" || filter==="review" ? (inventory?.previews ?? []).filter(card=>!tracked.has(card.id)) : [];
  const canReview = (job: Job) => !job.stale && job.ownsPreview && pendingReview.has(job.id);
  const visible=ordered.filter(job=>{
    if (filter==="all") return true;
    if (job.stale) return filter==="stale";
    if (filter==="active") return job.state==="running" || job.state==="waiting";
    if (filter==="review") return canReview(job);
    return filter===job.state;
  });
  const reviewCards = [...previews,...visible.filter(canReview)];
  function reviewButton(id:string) {
    return <button type="button" className="btn btn-secondary" disabled={busy} onClick={()=>setReview({cards:reviewCards,start:id})}>
      {en?"Review":"核对"}
    </button>;
  }
  function showJobs(next:Filter) {
    setFilter(next);
    setError("");
    modal.current?.showModal();
    void refresh();
  }
  return <SettingsSubsection id="studio-photos" title={en?"Image creation and group photos":"制图与合影"} className="studio-recovery" meta={inventory && (
    <div className="studio-recovery-counts">
      {inventory.damaged?.length > 0 && <a className="studio-review-link" href={edit(inventory.damaged[0].id)}>{en?"Damaged":"损坏"} <strong>{inventory.damaged.length}</strong></a>}
      <span>{en?"Ready":"已生成"} <strong>{inventory.ready}</strong></span>
      <div className="studio-pending-group">
        <span role="status" aria-atomic="true">{en?"Pending":"待生成"} <strong>{inventory.pending.length}</strong></span>
        {inventory.pending.length>0 && <button type="button" className="btn btn-secondary studio-generate" disabled={!hasKey || busy || dirty || loadFailed} title={dirty ? (en?"Save settings first":"请先保存设置") : !hasKey ? (en?"Save an image key first":"请先配置生图密钥") : undefined} onClick={()=>inventory.pending.length===1 ? act("missing") : setChoosing(true)}>
          {en?"Generate missing images":"补生成展馆图"}
        </button>}
      </div>
      {inventory.input>0 && <button type="button" className="studio-review-link" onClick={()=>showJobs("input")}>{states.input} <strong>{inventory.input}</strong></button>}
      {inventory.review>0 ? <button type="button" className="studio-review-link" onClick={()=>showJobs("review")}>{states.review} <strong>{inventory.review}</strong></button>
        : <span>{states.review} <strong>0</strong></span>}
      <button type="button" className="btn btn-secondary studio-generate" onClick={()=>showJobs("all")}>
        {en?"View jobs":"查看生成任务"}{inventory.paused ? (en?" · Paused":" · 已暂停") : polling ? " · "+(waiting+running.length) : ""}
      </button>
    </div>
  )}>
    {children}
    {choosing && <StudioBatchDialog onClose={()=>{
      setChoosing(false);
      void refresh();
    }} />}
    {feedback && <p role="alert">{feedback}</p>}
    <dialog className="studio-jobs" ref={modal} aria-labelledby="studio-job-title">
      <header>
        <strong id="studio-job-title">{en?"Studio jobs":"展馆图生成任务"}</strong>
        <select aria-label={en?"Job status":"任务状态"} value={filter} onChange={event=>setFilter(event.target.value as Filter)}>
          {Object.entries(filters).map(([key,name])=><option key={key} value={key}>{name}</option>)}
        </select>
        <button type="button" className="btn btn-secondary" onClick={()=>modal.current?.close()}>{en?"Close":"关闭"}</button>
      </header>
      {(inventory?.paused || polling) && <div className="studio-queue-controls">
        <span>{inventory?.paused ? (en?"Paused":"已暂停") : (en?"In progress":"处理中")} · {states.waiting} {waiting}</span>
        <button type="button" className="btn btn-secondary" disabled={busy || (inventory?.paused && !hasKey && waiting>0)}
          onClick={()=>act(inventory?.paused?"resume":"pause")}>
          {inventory?.paused ? (en?"Resume":"继续生成") : (en?"Pause after current":"当前任务后暂停")}
        </button>
        {waiting>0 && <button type="button" className="btn btn-secondary" disabled={busy} onClick={()=>act("clear")}>{en?"Clear waiting jobs":"清空等待列表"}</button>}
      </div>}
      {feedback && <p role="alert">{feedback}</p>}
      {!visible.length && !previews.length && !feedback && <p className="muted">{filter==="all" ? (en?"No jobs yet.":"暂无生成任务。") : (en?"No matching jobs.":"无匹配任务。")}</p>}
      {previews.map(card=><div className="studio-job" key={card.id}><a href={edit(card.id)}>{card.title}</a><span className="studio-job-state">{states.review}{reviewButton(card.id)}</span></div>)}
      {visible.map(job=><div className="studio-job" key={job.token}>
        {job.stale ? <span>{job.title || (en?"Deleted card":"已删除卡牌")}</span> : <a href={edit(job.id)}>{job.title}</a>}
        <span className="studio-job-state">{job.stale ? filters.stale : states[job.state]}
          {canReview(job) && reviewButton(job.id)}
          {job.state==="input" && !job.stale && <a className="btn btn-secondary" href={edit(job.id)}>{en?"Adjust":"调整取景"}</a>}
          {(job.state==="waiting" || job.state==="input") && <button type="button" className="btn btn-secondary" disabled={busy} onClick={()=>act("cancel",job.token)}>{en?"Cancel":"取消"}</button>}
        </span>
        <small>{studioStyleLabel(job,en)} · {job.readerModel && job.readerModel+" / "}{job.imageModel}
          {job.reason && " · "+studioReason(job.reason,en)}{job.inputReason && " · "+studioReason(job.inputReason,en)}
          <StudioProgress state={job.state} progress={job.progress}/></small>
      </div>)}
      {review && <StudioReviewDialog {...review} onClose={()=>{
        setReview(undefined);
        void refresh();
      }} />}
    </dialog>
  </SettingsSubsection>;
}
