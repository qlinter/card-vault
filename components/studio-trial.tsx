"use client";

import { useEffect, useRef, useState } from "react";
import { studioReason, studioStyleLabel } from "@/lib/studio-messages";
import type { StudioRoute, StudioStyle } from "@/lib/ai-settings-core";
import type { StudioFrame } from "@/lib/studio-framing";
import type { TrialView } from "@/lib/studio-trial";
import { useLanguage } from "./language-provider";
import { fetchCardStatus, type StudioStatus } from "./studio-client";
import { StudioFrameEditor, StudioPhotoPicker } from "./studio-frame-editor";
import { StudioComparison } from "./studio-comparison";

type Item={id:string;cardTitle:string;playerName:string;cardNumber?:string};
const endpoint="/api/studio/trial";
const service=(id?:string)=>id==="minimax" ? "MiniMax" : "OpenAI";
async function post(body:unknown) {
  const response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  const value=await response.json();
  if (!response.ok) throw new Error(value.error);
  return value;
}

type Comparison = {value:StudioStyle; route:StudioRoute};

export function StudioTrialActions({value,route,changed,disabled,keyChanged}:Comparison & {
  changed:boolean; disabled:boolean; keyChanged:boolean
}) {
  const en=useLanguage().locale==="en";
  const [opened,setOpened]=useState<"new"|TrialView>();
  const [recent,setRecent]=useState<TrialView>();
  useEffect(()=>{
    if (opened) return;
    const controller=new AbortController();
    void fetch(endpoint+"?recent=1",{signal:controller.signal,cache:"no-store"}).then(response=>response.json()).then(data=>{
      if (!controller.signal.aborted) setRecent(data.recent ?? undefined);
    }).catch(()=>{});
    return ()=>controller.abort();
  },[opened]);
  return <div className="cv-trial-actions">
    <div className="cv-toolbar">
      <button type="button" className="btn btn-secondary" disabled={disabled || !changed || keyChanged} onClick={()=>setOpened("new")}>
        {en?"Compare model results":"对比模型效果"}
      </button>
      {recent && <button type="button" className="btn btn-secondary" onClick={()=>setOpened(recent)}>
        {en?"Recent comparison":"最近一次对比"} · {studioStyleLabel(recent.style,en)}
      </button>}
    </div>
    {keyChanged ? <small>{en?"Save key changes first.":"请先保存密钥更改。"}</small> :
      changed && <small>{en?"Optional test. Charges may apply.":"同卡试用，可能收费。"}</small>}
    {opened && <StudioTrial value={value} route={route} initial={opened==="new"?undefined:opened} onClose={()=>setOpened(undefined)}/>}
  </div>;
}

function StudioTrial({value,route,initial,onClose}:Comparison & {initial?:TrialView;onClose:()=>void}) {
  const en=useLanguage().locale==="en";
  const dialog=useRef<HTMLDialogElement>(null);
  const [query,setQuery]=useState("");
  const [choices,setChoices]=useState<Item[]>([]);
  const [card,setCard]=useState<{id:string;status:StudioStatus}>();
  const [selection,setSelection]=useState("");
  const [frame,setFrame]=useState<StudioFrame>({});
  const [trial,setTrial]=useState<TrialView | undefined>(initial);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [compare,setCompare]=useState(false);
  const [accepted,setAccepted]=useState(false);
  const ticket=trial?.ticket;
  const photo=card?.status.photos.find(item=>item.id===selection);
  const active=trial && ["reading","generating","checking"].includes(trial.stage);
  const quote=trial?.stage==="quoted";
  const failed=en?"Could not read status. No automatic resubmission.":"读取失败，不会自动重新提交。";
  const stages=en ? {quoted:"Review test",reading:"Reading",generating:"Generating",checking:"Verifying",done:"Complete",failed:"Stopped"}
    : {quoted:"确认测试内容",reading:"判卡",generating:"生图",checking:"核对",done:"对比完成",failed:"已停止"};
  const problems:Record<string,string>=en ? {
    expired:"This comparison expired or has already started. Check Recent comparison before testing again.",
    identical:"A and B use the same models. Change a model before comparing.",invalid:"Check model names and framing.",
    disagree:"Readers disagree on orientation or packaging. Check the photo and lock the direction.",
    busy:"Another comparison is running.",empty:"No matching card with photos."
  } : {
    expired:"本次对比已过期或已开始，请先查看最近一次对比。",identical:"两组模型相同，请先调整一项模型。",
    invalid:"请检查模型名称和选区。",disagree:"两次判卡对方向或外壳的判断不一致，请检查原照并锁定方向。",
    busy:"已有模型对比在运行。",empty:"没有找到含照片的卡牌。"
  };
  function describe(code:string) {
    return problems[code] ?? (["key","stale","access","quota","angle","absent","multiple","holder","unclear","edges","generation","inspection"].includes(code) ||
      code.startsWith("uncertain") ? studioReason(code,en) : failed);
  }
  useEffect(()=>{dialog.current?.showModal();},[]);
  useEffect(()=>{
    if (!ticket || !active) return;
    const controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const response=await fetch(endpoint+"?ticket="+ticket,{signal:controller.signal,cache:"no-store"});
        if (response.status===404) {
          if (!controller.signal.aborted) setTrial(old=>old && {...old,stage:"failed",error:"expired"});
          return;
        }
        if (!response.ok) throw new Error();
        const view=await response.json();
        if (!controller.signal.aborted) { setTrial(view);setError(""); }
      } catch {
        if (!controller.signal.aborted) setError(failed);
      }
      if (!controller.signal.aborted) timer=setTimeout(poll,1600);
    }
    void poll();
    return ()=>{controller.abort();clearTimeout(timer);};
  },[ticket,active,failed]);

  async function task(action:()=>Promise<void>) {
    setBusy(true);setError("");
    try { await action(); }
    catch(e) { setError(describe(e instanceof Error ? e.message : "")); }
    finally { setBusy(false); }
  }
  async function search() {
    const response=await fetch(endpoint+"?q="+encodeURIComponent(query),{cache:"no-store"});
    if (!response.ok) throw new Error();
    const {cards}=await response.json();
    setChoices(cards);
    if (!cards.length) throw new Error("empty");
    await choose(cards[0].id);
  }
  async function choose(id:string) {
    setCard(undefined);
    const status=await fetchCardStatus(id);
    if (!status?.photos?.length) throw new Error("stale");
    setCard({id,status});
    setSelection(status.photos[0].id);
    setFrame({});
  }
  function requestOffer() {
    if (!card || !photo) return;
    const {style,archive,album}=value;
    void task(async()=>{
      const view=await post({action:"quote",style,archive,album,route,frame,id:card.id,photo:{id:photo.id,version:photo.version}});
      setAccepted(false);
      setTrial(view);
    });
  }
  function start() {
    if (!trial || !quote || !accepted || busy) return;
    void task(async()=>{
      try { await post({action:"start",ticket,acceptCost:true}); }
      catch(error) {
        // If the POST response was lost, only read the existing ticket.
        const result=await fetch(endpoint+"?ticket="+ticket,{cache:"no-store"});
        if (!result.ok) throw error;
        const current=await result.json();
        if (current.stage==="quoted") throw error;
        setTrial(current);
        return;
      }
      setTrial({...trial,stage:"reading"});
    });
  }
  const image=(i:number)=>({path:endpoint+"?ticket="+ticket+"&image="+i,rotation:0,label:(i===0?"A · ":"B · ")+trial?.offer.lines[i].image});
  return <dialog className="cv-dialog cv-trial" ref={dialog} aria-label={en?"Compare model results":"对比模型效果"}
    onClose={e=>{if (e.target===e.currentTarget) onClose();}} onCancel={e=>{if (busy)e.preventDefault();}}>
    <div className="cv-toolbar cv-heading">
      <strong>{en?"Compare model results":"对比模型效果"} · {studioStyleLabel(trial?.style ?? value,en)}</strong>
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={()=>dialog.current?.close()}>{en?"Close":"关闭"}</button>
    </div>
    <small>{en?"Same photo, no changes to settings or images. Results last up to 20 min.":
      "同图对比，不改设置或藏图。结果最多保留 20 分钟。"}</small>
    {active && <small role="status">{en?"Closing keeps the test running. See Recent comparison.":"关闭后继续测试，可在「最近一次对比」查看。"}</small>}
    {!trial && <>
      <div className="cv-toolbar">
        <input type="search" placeholder={en?"Player, card or number":"球员、卡名或卡号"} aria-label={en?"Find a card":"查找样卡"}
          value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();if(!busy)void task(search);}}}/>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={()=>task(search)}>
          {query ? (en?"Search":"搜索") : (en?"Recent cards":"选择最近的卡")}
        </button>
      </div>
      {choices.length>0 && <select value={card?.id ?? ""} disabled={busy} aria-label={en?"Sample card":"测试卡牌"} onChange={e=>task(()=>choose(e.target.value))}>
        {choices.map(item=><option value={item.id} key={item.id}>{[item.playerName,item.cardTitle,item.cardNumber].filter(Boolean).join(" · ")}</option>)}
      </select>}
      {card && photo && <div className="cv-entry-detail">
        <div>
          <StudioPhotoPicker photos={card.status.photos} label={en?"Sample photo":"样卡原照"} active={selection}
            onSelect={id=>{if(id!==selection){setSelection(id);setFrame({});}}}/>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={requestOffer}>
            {en?"Review models and calls":"下一步 · 查看模型与次数"}
          </button>
        </div>
        <StudioFrameEditor photo={photo} frame={frame} onChange={setFrame}/>
      </div>}
    </>}
    {trial && <>
      <strong role="status">{stages[trial.stage]}{active && (trial.active===0?" · A":" · B")}</strong>
      <div className="cv-pair">
        {trial.offer.lines.map((line,i)=>{
          const result=trial.results.find(item=>item.index===i);
          return <div key={i} className="cv-test-line">
            <strong>{i===0?(en?"A · Saved models":"A · 已保存的模型"):(en?"B · New models":"B · 新选的模型")}</strong>
            <span>{en?"Read":"读图"} · {service(line.readerProvider)} · {line.reader}</span>
            <span>{en?"Generate":"生图"} · {service(line.imageProvider)} · {line.image}</span>
            {result && <>
              <img src={image(i).path} alt={image(i).label}/>
              <span>{(result.ms/1000).toFixed(1)} s · {result.warning ? studioReason(result.warning,en) : (en?"No flags":"未发现疑点")}</span>
            </>}
          </div>;
        })}
      </div>
      {quote && <>
        <p>{en ? `Up to ${trial.offer.reads} reads and ${trial.offer.images} generations. ` :
          `本次最多读图 ${trial.offer.reads} 次、生图 ${trial.offer.images} 次。`}
          {en?"Charges may apply.":"可能收费。"}</p>
        <label className="cv-consent"><input type="checkbox" checked={accepted} onChange={e=>setAccepted(e.target.checked)}/>
          {en?"I agree to send the selection to these services and pay any actual charges.":"我同意将选区发送给以上服务，并承担实际调用费用。"}</label>
      </>}
      {trial.error && <span role="alert">{describe(trial.error)}</span>}
      <div className="cv-toolbar">
        {quote && <button type="button" className="btn btn-primary" disabled={busy || !accepted} onClick={start}>{en?"Confirm paid test":"确认并测试"}</button>}
        {!active && !initial && <button type="button" className="btn btn-secondary" disabled={busy} onClick={()=>{setTrial(undefined);setError("");setAccepted(false);}}>{en?"Back to selection":"返回选卡"}</button>}
        {trial.results.length===2 && <button type="button" className="btn btn-secondary" onClick={()=>setCompare(true)}>{en?"Compare details":"细节对照"}</button>}
      </div>
      {compare && <StudioComparison left={image(0)} right={image(1)} onClose={()=>setCompare(false)}/>}
    </>}
    {error && <p role="alert">{error}</p>}
  </dialog>;
}
