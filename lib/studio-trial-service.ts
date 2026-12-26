import "server-only";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import { studioSettingsForStyle, studioConfigured, type StudioRuntime } from "./ai-settings";
import { inspectStudioSource, renderStudioSource, inspectStudioResult } from "./studio-orientation";
import { singleCardStudioEdit, studioReferenceImages } from "./studio-card-edit";
import { editStudioImage, StudioServiceError } from "./studio-provider";
import { studioSource } from "./studio-source";
import { fullFrame } from "./studio-framing";
import { trialOffer, type TrialRequest, type TrialView } from "./studio-trial";

type Trial={view:TrialView; data:TrialRequest; snapshot:string; expires:number; bytes:Buffer[]};
const runtime=globalThis as typeof globalThis & {cvTrials?:Map<string,Trial>};
const trials=runtime.cvTrials ??= new Map<string,Trial>();
const running=(t:Trial)=>!["quoted","done","failed"].includes(t.view.stage);

function cleanup() {
  const now=Date.now();
  for (const [key,t] of trials) if (t.expires<now && !running(t)) trials.delete(key);
}

function resolve(data:TrialRequest) {
  const {style,archive,album,route}=data;
  const pair:[StudioRuntime,StudioRuntime]=[
    {...studioSettingsForStyle(style),archive,album},
    {...studioSettingsForStyle(style,route),archive,album}
  ];
  const offer=trialOffer(pair);
  const identity=pair.map(item=>[item.source,item.imageBase,item.reader?.source,item.reader?.imageBase]);
  const snapshot=createHash("sha256").update(JSON.stringify([offer,identity])).digest("hex");
  return {pair,offer,snapshot};
}

export async function quoteStudioTrial(data:TrialRequest) {
  cleanup();
  if (!await studioSource(data.id,data.photo)) return "stale";
  const {pair,offer,snapshot}=resolve(data);
  if (!pair.every(studioConfigured)) return "key";
  if (offer.sameReader && pair[0].imageModel===pair[1].imageModel && pair[0].provider===pair[1].provider) return "identical";
  while (trials.size>=8) {
    const entries=[...trials.entries()];
    const oldest=entries.find(([,t])=>t.view.stage==="quoted") ?? entries.find(([,t])=>!running(t));
    if (!oldest) return "busy";
    trials.delete(oldest[0]);
  }
  const ticket=randomUUID();
  const {style,archive,album}=data;
  const view:TrialView={ticket,style:{style,archive,album},stage:"quoted",offer,results:[],active:0};
  trials.set(ticket,{data,view,bytes:[],snapshot,expires:Date.now()+5*60_000});
  return view;
}

export function recentStudioTrial() {
  cleanup();
  return [...trials.values()].filter(t=>t.view.startedAt)
    .sort((a,b)=>b.view.startedAt!-a.view.startedAt!)[0]?.view ?? null;
}

export function readStudioTrial(ticket:string) {
  cleanup();
  return trials.get(ticket);
}

// Consume once, synchronously, before handing anything to a background task.
// A reload, duplicate click or lost HTTP response cannot pay for a second run.
export function startStudioTrial(ticket:string) {
  const job=readStudioTrial(ticket);
  if (!job || job.view.stage!=="quoted" || [...trials.values()].some(running)) return null;
  const {pair,snapshot}=resolve(job.data);
  if (job.snapshot!==snapshot || !pair.every(studioConfigured)) return null;
  job.view.stage="reading";
  job.view.startedAt=Date.now();
  return ()=>run(job,pair);
}

async function run(job:Trial,pair:[StudioRuntime,StudioRuntime]) {
  const {data,view}=job;
  const fail=(error:string)=>{view.stage="failed";view.error=error;};
  try {
    const photo=await studioSource(data.id,data.photo);
    if (!photo) return fail("stale");
    // The framing is frozen for both services. Do not let two readers choose
    // two different crops or run an edit if either reading is inconclusive.
    const frame={...data.frame,points:data.frame.points ?? fullFrame};
    const sources=[];
    const times=[0,0];
    for (let i=0;i<(view.offer.sameReader ? 1 : 2);i++) {
      view.active=i;
      const start=Date.now();
      const reading=await inspectStudioSource(photo.file,photo.rotation,pair[i],{frame,sourceKey:photo.version});
      times[i]=Date.now()-start;
      if (reading.input) return fail(reading.input.reason);
      sources.push(reading);
    }
    const original=sources[0];
    if (sources[1] && (original.proof.angle!==sources[1].proof.angle ||
        original.proof.reading.packaging!==sources[1].proof.reading.packaging ||
        original.proof.reading.layout!==sources[1].proof.reading.layout)) return fail("disagree");
    const {subject,front,label,evidence}=await renderStudioSource(original);
    const refs=await studioReferenceImages(path.join(process.cwd(),"public","studio-style"),pair[0],front,subject);
    const edit=singleCardStudioEdit(front,refs,pair[0],subject);
    for (let i=0;i<2;i++) {
      if (!await studioSource(data.id,data.photo)) return fail("stale");
      view.stage="generating";
      view.active=i;
      const start=Date.now();
      const png=await editStudioImage(pair[i],edit.prompt,"1088x1456",edit.images);
      view.stage="checking";
      job.bytes[i]=await sharp(png).resize(2048,2048,{fit:"inside",withoutEnlargement:true}).jpeg({quality:96,chromaSubsampling:"4:4:4"}).toBuffer();
      const result={index:i,ms:times[i]+Date.now()-start,warning:"uncertain unavailable" as string|null};
      view.results.push(result);
      const verification=await inspectStudioResult(evidence,png,pair[i],edit.stand,{graded:subject.packaging==="graded" || Boolean(original.proof.reading.labelBox),label});
      result.warning=verification.warning;
      result.ms=times[i]+Date.now()-start;
      if (verification.warning==="uncertain unavailable") return fail("uncertain unavailable");
    }
    view.stage="done";
  } catch(error) {
    fail(error instanceof StudioServiceError ? error.reason : view.stage==="reading" ? "inspection" : "generation");
  } finally {
    job.expires=Date.now()+20*60_000;
    // Remove image buffers even if the user closes the app page without another request.
    const timer=setTimeout(()=>trials.delete(view.ticket),20*60_000);
    timer.unref();
  }
}
