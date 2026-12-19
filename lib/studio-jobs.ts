import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { writeJsonAtomic } from "./atomic-json.js";
import type { getStudioAiSettings } from "./ai-settings.ts";
import type { StudioStyle } from "./ai-settings-core.js";

type Settings = ReturnType<typeof getStudioAiSettings>;
export type StudioJob = StudioStyle & Pick<Settings,"provider"|"imageModel"|"source"> & {
  imageBase?:string;
  id:string; version:string; redo:boolean; token:string;
  state:"waiting"|"running"|"done"|"review"|"failed";
  reason?: string;
  candidate?: string;
  requireConfidentFront?: boolean;
};
export type StudioQueue = { paused:boolean; jobs:StudioJob[] };
function studioRecipe(settings: Settings) {
  const {style, album, archive, provider, imageModel, imageBase, source} = settings;
  return {style, album, archive, provider, imageModel, imageBase, source};
}

export function newJob(id:string, version:string, redo:boolean, settings:Settings): StudioJob {
  return {id, version, redo, token:randomUUID(), state:"waiting", ...studioRecipe(settings)};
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
    ["waiting","running","done","review","failed"].includes(job.state)
  )) throw new Error("展馆图任务文件格式无效。");
  return value;
}

export function activeJob(job: StudioJob) {
  return job.state==="waiting" || job.state==="running";
}

// Synchronous read/modify/rename in the single local Next server. Never keep a
// mutable copy while awaiting a model, a user action or filesystem operation.
export function changeJobs(file:string, update:(queue:StudioQueue)=>void) {
  const queue=readJobs(file);
  update(queue);
  const finished=queue.jobs.filter(job=>!activeJob(job));
  if (finished.length>200) {
    const keep=new Set(finished.slice(-200));
    queue.jobs=queue.jobs.filter(job=>activeJob(job)||keep.has(job));
  }
  writeJsonAtomic(file,queue);
}

export function addJobs(queue:StudioQueue, additions:StudioJob[]) {
  const existing=new Set(queue.jobs.filter(activeJob).map(job=>job.version));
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
    delete job.reason;
    writeJsonAtomic(file,queue);
    const result=await run(job).catch(()=>({state:"failed" as const,reason:"generation"}));
    changeJobs(file,current=>{
      const item=current.jobs.find(item=>item.token===job.token);
      if (item) Object.assign(item,result);
      if (["key","quota","access","settings"].includes(result.reason ?? "")) current.paused=true;
    });
  }
}
