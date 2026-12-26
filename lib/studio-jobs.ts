import { angles, isBox, parseFrame, validQuad, type StudioFrame } from "./studio-framing.ts";
import { coreChecks, detailChecks, gradeChecks, holderKinds, type StudioProof, type InputRequest, type StudioIssue } from "./studio-assessment.ts";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { writeJsonAtomic } from "./atomic-json.js";
import type { getStudioAiSettings } from "./ai-settings.ts";
import type { StudioStyle } from "./ai-settings-core.js";

type Settings = ReturnType<typeof getStudioAiSettings>;
export type StudioJob = StudioStyle & Pick<Settings,"provider"|"imageModel"|"source"> & {
  imageBase?:string;
  reader?:Omit<NonNullable<Settings["reader"]>,"apiKey">;
  photo?:{id:string;version:string};
  frame?:StudioFrame;
  proof?: StudioProof;
  input?: InputRequest;
  issues?: StudioIssue[];
  stand?:boolean;
  confirm?:boolean; secondLook?:boolean; recheck?:boolean;
  createdAt?:number; startedAt?:number; finishedAt?:number;
  stage?:"reading"|"generating"|"checking";
  id:string; version:string; redo:boolean; token:string;
  state:"input"|"waiting"|"running"|"done"|"review"|"failed";
  reason?: string;
  candidate?: string;
  requireConfidentFront?: boolean;
};
type DurationSample = { key:string; at:number; ms:number };
export type StudioQueue = { paused:boolean; jobs:StudioJob[]; samples?:DurationSample[] };
const month=30*86400*1000;
function sampleKey(job:StudioJob) {
  return JSON.stringify([job.style,job.style==="album" ? job.album : job.style==="archive" ? job.archive : null,
    job.provider,job.imageModel,job.reader?.provider,job.reader?.model]);
}
export function typicalDuration(queue:StudioQueue,job:StudioJob,now=Date.now()) {
  const key=sampleKey(job);
  const recent=(queue.samples ?? []).filter(sample=>sample.key===key && sample.at>=now-month && sample.at<=now && sample.ms>0)
    .slice(-100).map(sample=>sample.ms).sort((a,b)=>a-b);
  if (recent.length<30) return null;
  const i=Math.floor(recent.length/2);
  return Math.round((recent[i]+recent[Math.floor((recent.length-1)/2)])/2);
}
export function progressFor(queue:StudioQueue,job:StudioJob,medians?:Map<string,number|null>) {
  const {createdAt,startedAt,finishedAt,stage}=job;
  let median:number|null=null;
  if (activeJob(job) && !job.recheck) {
    const key=sampleKey(job);
    if (medians?.has(key)) median=medians.get(key)!;
    else {
      median=typicalDuration(queue,job);
      medians?.set(key,median);
    }
  }
  return {createdAt,startedAt,finishedAt,stage,median};
}
function recordDuration(queue:StudioQueue,job:StudioJob,now:number) {
  if (!job.startedAt || job.startedAt>=now || job.recheck || job.reason || !["done","review"].includes(job.state)) return;
  const key=sampleKey(job);
  const samples=(queue.samples ?? []).filter(item=>item.at>=now-month);
  let keep=99;
  queue.samples=samples.reverse().filter(item=>item.key!==key || keep-- > 0).slice(0,4999).reverse();
  queue.samples.push({key,at:now,ms:now-job.startedAt});
}
function studioRecipe(settings: Settings) {
  const {style, album, archive, provider, imageModel, imageBase, source} = settings;
  const reader=settings.reader && {
    provider:settings.reader.provider, source:settings.reader.source, model:settings.reader.model, imageBase:settings.reader.imageBase
  };
  return {style, album, archive, provider, imageModel, imageBase, source,reader};
}

export function newJob(id:string, version:string, redo:boolean, settings:Settings): StudioJob {
  return {id, version, redo, token:randomUUID(), state:"waiting", createdAt:Date.now(), ...studioRecipe(settings)};
}

// A batch is approved for the displayed fronts and saved recipe, never a later selection.
export function pendingRevision(versions: string[], settings: Settings) {
  return createHash("sha256").update(JSON.stringify([versions,studioRecipe(settings)])).digest("hex");
}

// Resolve an explicit selection against the same snapshot that the owner saw.
// Never widen an invalid, empty or partially stale selection to a bulk request.
export function selectedPendingIds(pending: string[], ids: unknown) {
  if (!Array.isArray(ids) || !ids.length || ids.length > pending.length) return null;
  const requested = new Set(ids);
  if (requested.size !== ids.length) return null;
  const selected = pending.filter(id => requested.has(id));
  return selected.length === requested.size ? selected : null;
}

const validAngle=(angle:number)=>angles.some(a=>a===angle);
const optionalFlag=(flag:unknown)=>flag===undefined || typeof flag==="boolean";
const knownChecks=new Set([...coreChecks,...gradeChecks,...detailChecks]);

function validProof(proof:StudioProof) {
  const r=proof?.reading;
  return r && /^[a-f0-9]{64}$/.test(proof.stamp) && validAngle(proof.angle) && optionalFlag(proof.confirmed) &&
    ["present","multiple","absent","unclear"].includes(r.presence) &&
    (r.view===undefined || [0,1,2,3].includes(r.view)) &&
    (r.layout===undefined || r.layout==="portrait" || r.layout==="landscape") &&
    (r.packaging===undefined || holderKinds.includes(r.packaging)) &&
    [r.clipped,r.uncertainAngle,r.irregular,r.oversized].every(flag=>typeof flag==="boolean") &&
    Array.isArray(r.boxes) && r.boxes.length<=8 && r.boxes.every(isBox) &&
    [r.box,r.labelBox].every(box=>box===undefined || isBox(box)) &&
    (r.corners===undefined || validQuad(r.corners));
}

// Older jobs omit the new fields. Reject an invalid selection or consent flag
// before the worker can spend a call on a different photo or a wider frame.
function validSelection(job:StudioJob) {
  const {photo,reader,frame,proof,input,issues}=job;
  if (![job.confirm,job.secondLook,job.recheck,job.stand].every(optionalFlag) ||
      [job.confirm,job.secondLook,job.recheck].filter(Boolean).length>1) return false;
  if (reader!==undefined && (!reader || !["openai","minimax"].includes(reader.provider) ||
      !["openai","minimax","independent"].includes(reader.source) || typeof reader.model!=="string" ||
      !reader.model || typeof reader.imageBase!=="string")) return false;
  if (photo!==undefined && (typeof photo?.id!=="string" || !photo.id || photo.id.length>128 ||
      typeof photo.version!=="string" || !/^[a-f0-9]{64}$/.test(photo.version))) return false;
  if (frame!==undefined && !parseFrame(frame) || proof!==undefined && (!photo || !validProof(proof))) return false;
  if ((job.confirm || job.secondLook || job.recheck) && (!proof || !photo)) return false;
  if (job.recheck && (!job.candidate || job.stand===undefined)) return false;
  if (job.state==="input" && !input) return false;
  if (input!==undefined && (!proof || !photo || typeof input?.token!=="string" || !input.token ||
      !["multiple","absent","unclear","angle","edges","holder"].includes(input.reason) ||
      !validAngle(input.suggested) || typeof input.canCheckAgain!=="boolean" ||
      !Array.isArray(input.regions) || input.regions.length>8 || !input.regions.every(validQuad))) return false;
  if (issues!==undefined && (!Array.isArray(issues) || issues.length>knownChecks.size || !issues.every(issue=>
    knownChecks.has(issue?.field) && ["unsure","changed"].includes(issue.result) &&
    (issue.original===undefined && issue.candidate===undefined || isBox(issue.original) && isBox(issue.candidate))
  ))) return false;
  return true;
}

export function readJobs(file:string): StudioQueue {
  let value: StudioQueue;
  try { value = JSON.parse(readFileSync(file,"utf8")); }
  catch (err) {
    if ((err as NodeJS.ErrnoException).code==="ENOENT") return {paused:false,jobs:[]};
    throw err;
  }
  if (typeof value?.paused!=="boolean" || !Array.isArray(value.jobs) || !value.jobs.every(job=>
    typeof job?.id==="string" && job.id.length<=128 && typeof job.token==="string" &&
    /^[a-f0-9]{64}\.png$/.test(job.version) && typeof job.redo==="boolean" &&
    ["openai","minimax"].includes(job.provider) && ["openai","minimax","independent"].includes(job.source) &&
    (job.imageBase===undefined || typeof job.imageBase==="string") &&
    (job.requireConfidentFront===undefined || typeof job.requireConfidentFront==="boolean") &&
    (job.candidate===undefined || typeof job.candidate==="string") && typeof job.imageModel==="string" && (job.reason===undefined || typeof job.reason==="string") && ["classic","album","archive","match"].includes(job.style) &&
    ["ivory","slate"].includes(job.album) && ["wine","olive","navy"].includes(job.archive) &&
    ["waiting","running","input","done","review","failed"].includes(job.state)
    && validSelection(job)
  )) throw new Error("展馆图任务文件格式无效。");
  // Timing observations are optional. A bad sample cannot block valid work.
  if (value.samples!==undefined) {
    value.samples=Array.isArray(value.samples) ? value.samples.filter(s=>typeof s?.key==="string" &&
      Number.isFinite(s.at) && Number.isFinite(s.ms) && s.ms>0).slice(-5000) : [];
  }
  return value;
}

export function activeJob(job: StudioJob) {
  return job.state==="waiting" || job.state==="running";
}

export function reservedJob(job:StudioJob) {
  return activeJob(job) || job.state==="input";
}

// Synchronous read/modify/rename in the single local Next server. Never keep a
// mutable copy while awaiting a model, a user action or filesystem operation.
export function changeJobs(file:string, update:(queue:StudioQueue)=>void) {
  const queue=readJobs(file);
  update(queue);
  const finished=queue.jobs.filter(job=>!reservedJob(job) && !job.candidate);
  if (finished.length>200) {
    const keep=new Set(finished.slice(-200));
    queue.jobs=queue.jobs.filter(job=>reservedJob(job)||job.candidate||keep.has(job));
  }
  writeJsonAtomic(file,queue);
}

export function addJobs(queue:StudioQueue, additions:StudioJob[]) {
  const existing=new Set(queue.jobs.filter(reservedJob).map(job=>job.version));
  const accepted=additions.filter(job=>{
    if (existing.has(job.version)) return false;
    existing.add(job.version);
    return true;
  });
  const replaced=new Set(accepted.map(job=>job.version));
  queue.jobs=queue.jobs.filter(job=>!replaced.has(job.version)).concat(accepted);
}

export async function drainJobs(file:string, run:(job:StudioJob)=>Promise<Pick<StudioJob,"state"|"reason">>, recover:(job:StudioJob)=>Promise<StudioJob["state"]>) {
  // A process may have stopped after sending a chargeable image request. Only
  // reconcile files for that job. Never resubmit an ambiguous request.
  for (const stale of readJobs(file).jobs.filter(job=>job.state==="running")) {
    const state=await recover(stale);
    changeJobs(file,queue=>{
      const job=queue.jobs.find(item=>item.token===stale.token);
      if (job?.state==="running") {
        job.state=state;
        job.finishedAt=Date.now();
        delete job.stage;
        delete job.recheck;
        if (state==="failed") job.reason="interrupted";
        if (state==="review") job.reason="uncertain unavailable";
      }
    });
  }
  while (true) {
    const queue=readJobs(file);
    const job=queue.jobs.find(item=>item.state==="waiting");
    if (queue.paused || !job) return;
    job.state="running";
    job.startedAt=Date.now();
    job.stage=job.recheck ? "checking" : "reading";
    delete job.finishedAt;
    delete job.reason;
    writeJsonAtomic(file,queue);
    const result=await run(job).catch(()=>({state:"failed" as const,reason:"generation"}));
    changeJobs(file,current=>{
      const item=current.jobs.find(item=>item.token===job.token);
      if (item) {
        Object.assign(item,result);
        delete item.stage;
        if (item.state!=="waiting") {
          item.finishedAt=Date.now();
          recordDuration(current,item,item.finishedAt);
          delete item.confirm;
          delete item.secondLook;
          delete item.recheck;
        }
      }
      if (["key","quota","access","settings"].includes(result.reason ?? "")) current.paused=true;
    });
  }
}
