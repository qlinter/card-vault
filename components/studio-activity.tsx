"use client";

import { useCallback, useState } from "react";
import { fetchCardStatus, useStudioPolling, type StudioStatus } from "./studio-client";
import { useLanguage } from "./language-provider";

type Activity="waiting"|"running"|"input"|"review"|"failed";
type Props={id:string;href:string;initial:Activity;previous?:boolean};

// Poll only an existing job. Opening a saved-only card never requests a reading.
export function StudioActivity({id,href,initial,previous}:Props) {
  const en=useLanguage().locale==="en";
  const [current,setCurrent]=useState<StudioStatus|null>();
  const read=useCallback((signal:AbortSignal)=>fetchCardStatus(id,signal),[id]);
  const running=current===undefined ? initial==="waiting" || initial==="running" : current?.generating;
  useStudioPolling(read,setCurrent,running ? 3200 : 0);
  const labels=en ? {
    waiting:"Queued",running:"Processing",reading:"Reading photo",generating:"Generating",checking:"Verifying",
    input:"Check source photo",review:"Review result",failed:"Check job",done:"Ready",paused:"Paused",missing:"Upload or generate"
  } : {
    waiting:"排队中",running:"处理中",reading:"判卡中",generating:"生图中",checking:"核对中",
    input:"待确认原照",review:"待核对成图",failed:"查看失败原因",done:"已就绪",paused:"已暂停",missing:"上传或生成"
  };
  const phase=current ? current.paused ? "paused" : current.generating ? current.progress?.stage ?? current.state ?? "running"
    : current.input ? "input" : current.candidate ? "review" : current.failure ? "failed" : current.ready ? "done" : "missing" : initial;
  return <a href={href} target={previous ? "_blank" : undefined} rel={previous ? "noopener" : undefined} aria-live="polite">
    {previous && (en?"Previous studio image · ":"上一张展馆图 · ")}{labels[phase]}
  </a>;
}
