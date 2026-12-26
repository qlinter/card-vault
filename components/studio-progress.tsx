"use client";

import { useEffect, useState } from "react";
import { useLanguage } from "./language-provider";
import type { StudioStatus } from "./studio-client";

function elapsed(ms:number,en:boolean) {
  const seconds=Math.max(0,Math.round(ms/1000));
  const m=Math.floor(seconds/60),s=seconds%60;
  if (m>59) return Math.floor(m/60)+(en?"h ":" 小时 ")+(m%60)+(en?"m":" 分钟");
  return (m ? m+(en?"m ":" 分 ") : "")+s+(en?"s":" 秒");
}

export function StudioProgress({progress,state}:{progress?:StudioStatus["progress"];state:StudioStatus["state"]}) {
  const en=useLanguage().locale==="en";
  const [now,setNow]=useState<number>();
  const active=state==="waiting" || state==="running";
  useEffect(()=>{
    if (!active) return;
    const timer=setInterval(()=>setNow(Date.now()),1000);
    return ()=>clearInterval(timer);
  },[active]);
  if (!progress) return null;
  const phases=en ? {reading:"Reading",generating:"Generating",checking:"Verifying"} : {reading:"判卡",generating:"生图",checking:"核对"};
  const start=state==="waiting" ? progress.createdAt : progress.startedAt;
  const end=active ? now : progress.finishedAt;
  const label=state==="waiting" ? (en?"Queued":"排队") : progress.stage ? phases[progress.stage] : "";
  const pieces=[label, start && end && (en?"Elapsed ":"已用 ")+elapsed(end-start,en),
    progress.median && (en?"Recent median ":"近期中位数 ")+elapsed(progress.median,en)].filter(Boolean);
  return pieces.length ? <span className="cv-progress" title={progress.median ? (en?"Same style and models over the last 30 days, 30–100 successful jobs":"近 30 天相同样式和模型的 30 至 100 次成功任务") : undefined}>{pieces.join(" · ")}</span> : null;
}
