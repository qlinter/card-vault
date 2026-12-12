"use client";

import { useEffect, useRef, useState } from "react";
import { homeThumbnailPublicPath } from "@/lib/card-thumbnail-path.js";
import { fetchBatch, postStudio, type Batch } from "./studio-client";
import { studioStyleLabel } from "@/lib/studio-messages";
import { useLanguage } from "./language-provider";
import { ShowcaseImage } from "./showcase-image";

const pageSize = 20;

export function StudioBatchDialog({ onClose }: { onClose: () => void }) {
  const en = useLanguage().locale === "en";
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [batch, setBatch] = useState<Batch>();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(new Set<string>());
  const [onlySelected, setOnlySelected] = useState(false);
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<"load" | "changed" | "submit">();

  useEffect(() => {
    dialog.current?.showModal();
    const controller = new AbortController();
    fetchBatch(controller.signal).then(setBatch).catch(() => {
      if (!controller.signal.aborted) setError("load");
    });
    return () => controller.abort();
  }, []);

  const terms = query.toLowerCase().replaceAll("#","").trim().split(/\s+/);
  const matches = (batch?.cards ?? []).filter(card => {
    if (onlySelected && !selected.has(card.id)) return false;
    if (!terms[0]) return true;
    const text = [card.player, card.title, card.number, card.serial].join(" ").toLowerCase().replaceAll("#","");
    return terms.every(term => text.includes(term));
  });
  const included = matches.reduce((count,card)=>count+Number(selected.has(card.id)),0);
  const outside = selected.size - included;
  const all = matches.length > 0 && included===matches.length;
  const selectionLabel = terms[0]
    ? (all ? (en?"Deselect matches":"取消匹配项") : (en?"Select matches":"全选匹配项"))
    : (all ? (en?"Deselect all":"取消全选") : (en?"Select all":"全选"));
  const pages = Math.max(1, Math.ceil(matches.length / pageSize));
  const current = Math.min(page, pages - 1);
  const displayed = matches.slice(current * pageSize, (current + 1) * pageSize);
  function go(next: number) {
    setPage(next);
    list.current?.scrollTo(0,0);
  }
  function toggle(cards: Batch["cards"], checked: boolean) {
    const next = new Set(selected);
    for (const card of cards) {
      if (checked) next.add(card.id);
      else next.delete(card.id);
    }
    setSelected(next);
    if (!next.size && onlySelected) { setOnlySelected(false); go(0); }
    setError(undefined);
  }

  async function submit() {
    if (!batch || !selected.size || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const response = await postStudio({ action: "selected", revision: batch.revision, ids: [...selected] });
      if (response.status===409) {
        setBatch(undefined);
        setSelected(new Set());
        setOnlySelected(false);
        go(0);
        setBatch(await fetchBatch());
        setError("changed");
      } else if (response.ok) dialog.current?.close();
      else setError("submit");
    } catch { setError("submit"); }
    finally { setBusy(false); }
  }

  const search = en ? "Player, card title or number" : "搜索球员、卡名或编号";
  const messages = en
    ? {load:"Could not load cards.",changed:"The list or settings changed. Select cards again.",submit:"Check the job list before retrying."}
    : {load:"无法读取待生成卡牌。",changed:"列表或设置已更新，请重新选择。",submit:"请核对生成任务后再试。"};
  return <dialog className="studio-jobs studio-batch" ref={dialog} aria-labelledby="studio-batch-title"
    onClose={onClose} onCancel={event=>{ if (busy) event.preventDefault(); }}>
    <header>
      <strong id="studio-batch-title">{en ? "Generate missing images" : "补生成展馆图"}</strong>
      {batch && <small>{studioStyleLabel(batch,en)} · {batch.imageModel}</small>}
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={()=>dialog.current?.close()}>{en?"Close":"关闭"}</button>
    </header>
    {error && <p role="alert">{messages[error]}</p>}
    {!batch && !error && <p role="status">{en?"Loading…":"读取中…"}</p>}
    {batch && <>
      <div className="studio-batch-tools">
        <input type="search" value={query} aria-label={search} placeholder={search} disabled={busy}
          onChange={event=>{setQuery(event.target.value); go(0);}} />
        <button type="button" className="btn btn-secondary" disabled={busy || !matches.length}
          onClick={()=>toggle(matches,!all)}>
          {selectionLabel} · {matches.length}
        </button>
      </div>
      {outside>0 && <small role="status" className="studio-outside">
        {en ? outside+" selected outside this search" : "另有 "+outside+" 张已选卡牌不在搜索结果中"}
      </small>}
      <div className="studio-batch-list" ref={list}>
        {!matches.length && <p className="muted">{en?"No matching cards.":"无匹配卡牌。"}</p>}
        {displayed.map(card=><label className="studio-batch-card" key={card.id}>
          <input type="checkbox" checked={selected.has(card.id)} disabled={busy} onChange={e=>toggle([card],e.target.checked)} />
          <span className="studio-batch-photo" aria-hidden="true">
            <ShowcaseImage src={homeThumbnailPublicPath(card.path)} alt="" rotation={card.rotation} shadow={false} />
          </span>
          <span><strong>{card.player}</strong>{card.title}</span>
          <small>{[card.number,card.serial].filter(Boolean).join(" · ")}</small>
        </label>)}
      </div>
      <footer>
        <label><input type="checkbox" checked={onlySelected} disabled={busy || !selected.size}
          onChange={e=>{setOnlySelected(e.target.checked);setQuery("");go(0);}} />{en?"Selected only":"只看已选"}</label>
        {pages>1 && <div className="studio-page">
          <button type="button" className="btn btn-secondary" disabled={current===0} aria-label={en?"Previous page":"上一页"} onClick={()=>go(current-1)}>‹</button>
          <span>{current+1} / {pages}</span>
          <button type="button" className="btn btn-secondary" disabled={current+1===pages} aria-label={en?"Next page":"下一页"} onClick={()=>go(current+1)}>›</button>
        </div>}
        <button type="button" className="btn" disabled={busy || !selected.size} onClick={submit}>
          {en?"Queue selected":"加入队列"} · {selected.size}
        </button>
      </footer>
    </>}
  </dialog>;
}
