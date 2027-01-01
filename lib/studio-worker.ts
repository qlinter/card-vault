import "server-only";
import { existsSync } from "node:fs";
import { finishStudioCheck, generatedOrigin, readOrigin, studioRecord, recordOrigin, ownsPreview } from "./studio-origin";
import { studioAssetVersion } from "./studio-integrity.js";
import { mkdir, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { studioConfigured, studioSettingsForStyle, type StudioRuntime } from "./ai-settings";
import { getThumbnailsDir } from "./storage-paths";
import { inspectStudioSource, renderStudioSource, inspectStudioResult } from "./studio-orientation";
import { selectedAngle, type StudioEntry, type StudioFrame } from "./studio-framing";
import { selectStudioPhoto } from "./studio-selection";
import { studioSource, type SourceRef } from "./studio-source";
import { singleCardStudioEdit, studioReferenceImages } from "./studio-card-edit";
import { editStudioImage, studioVisionSettings, StudioModerationError, StudioServiceError } from "./studio-provider";
import { lockStudioFile } from "./studio-file-lock";
import { studioQueueFile, fileForCard, studioInventory, singleStudioStatus, readStudioPreview, removeStudioFile, StudioConflictError } from "./studio-images";
import { activeJob, reservedJob, addJobs, changeJobs, drainJobs, newJob, readJobs, selectedPendingIds, pendingRevision, type StudioJob } from "./studio-jobs";

type JobOptions={revision?:string;style?:StudioEntry["style"];photo?:{id:string;version?:string};frame?:StudioFrame};

export async function enqueueStudioImage(id:string, expectedVersion?:string, redo=false, automatic=false, options:JobOptions={}) {
  const settings=studioSettingsForStyle(options.style);
  if (options.revision !== undefined && options.revision !== pendingRevision([], settings)) {
    throw new StudioConflictError("生图设置已更改，请重新核对样式与服务商。");
  }
  if (automatic && (!settings.automatic || !studioConfigured(settings))) return false;
  if (!studioConfigured(settings)) throw new Error("请先在设置中保存读图和生图所需的密钥。");
  const file=await fileForCard(id);
  if (!file) throw new Error("卡牌没有可用的正面图。");
  const version=path.basename(file);
  if (expectedVersion!==undefined && expectedVersion!==version) throw new StudioConflictError("首图已更改，请刷新后重试。");
  if (existsSync(file+".preview") || (!redo && existsSync(file))) return false;
  const source=await studioSource(id,options.photo);
  if (!source) throw new StudioConflictError("原照不可用，请重新选择。");
  const job=newJob(id,version,redo,settings);
  const saved=redo && existsSync(file) ? await studioRecord(file) : null;
  if (saved?.binding?.photo.version===source.version) job.proof=saved.binding.proof;
  job.photo={id:source.id,version:source.version};
  job.frame=options.frame;
  changeJobs(studioQueueFile(),queue=>{
    const previous=queue.jobs.find(item=>item.version===version);
    if (previous && reservedJob(previous)) throw new StudioConflictError("已有进行中或待确认的任务。");
    if (!job.proof && previous?.photo?.version===source.version && !previous.input) job.proof=previous.proof;
    addJobs(queue,[job]);
  });
  return true;
}

function sameService(job:StudioJob,current:StudioRuntime) {
  // Older queues used the generator's credentials and its built-in reader.
  // A new style override must not silently switch the reader for such jobs.
  const reader=job.reader ?? {
    provider:job.provider,source:job.source,imageBase:job.imageBase ?? current.imageBase,
    model:studioVisionSettings({...current,reader:undefined}).model
  };
  return job.provider===current.provider && job.source===current.source && job.imageModel===current.imageModel &&
    (!job.imageBase || job.imageBase===current.imageBase) &&
    reader.provider===current.reader?.provider && reader.source===current.reader.source &&
    reader.model===current.reader.model && reader.imageBase===current.reader.imageBase;
}

type ContinueJob={id:string;version:string;token:string;action:"confirm"|"second-look"|"recheck";
  candidate?:string;photo?:SourceRef;frame?:StudioFrame;inputToken?:string};

export async function continueStudioJob(command:ContinueJob) {
  const {id,version,token,action,candidate,photo,frame,inputToken}=command;
  const check=action==="recheck";
  const status=await singleStudioStatus(id);
  if (!status || status.version!==version || status.jobToken!==token || status.generating) return false;
  if (check && (!status.canRecheck || status.candidate!==candidate)) return false;
  if (!check && (!status.input || status.input.token!==inputToken || !photo || !frame)) return false;
  const source=await studioSource(id,photo ?? status.photo);
  if (!source) return false;
  let changed=false;
  changeJobs(studioQueueFile(),queue=>{
    const job=queue.jobs.find(item=>item.token===token && item.id===id && item.version===version);
    if (!job || activeJob(job) || !job.photo || !job.proof) return;
    if (!sameService(job,studioSettingsForStyle(job.style))) throw new StudioConflictError("模型设置已更改，请恢复原配置或重新发起任务。");
    if (check) {
      if (!candidate || job.candidate!==candidate || job.photo.version!==source.version) return;
      job.recheck=true;
    } else {
      if (job.state!=="input" || !job.input || job.input.token!==inputToken || !photo || !frame) return;
      const sameCrop=job.photo.version===source.version && JSON.stringify(job.frame?.points)===JSON.stringify(frame.points);
      const same=sameCrop && selectedAngle(job.frame ?? {},source.rotation)===selectedAngle(frame,source.rotation);
      if (action==="second-look") {
        if (!same || !job.input.canCheckAgain) return;
        job.secondLook=true;
      } else {
        if (job.input.reason==="angle" ? same : sameCrop && ["absent","multiple","unclear"].includes(job.input.reason)) return;
        job.confirm=true;
      }
      job.photo={id:source.id,version:source.version};
      job.frame=frame;
      delete job.input;
    }
    job.state="waiting";
    job.createdAt=Date.now();
    delete job.reason;
    delete job.startedAt;
    delete job.finishedAt;
    changed=true;
  });
  return changed;
}

export function cancelWaitingJob(token: string) {
  let removed=false;
  changeJobs(studioQueueFile(),queue=>{
    const index=queue.jobs.findIndex(job=>job.token===token && (job.state==="waiting" || job.state==="input"));
    if (index<0) return;
    const job=queue.jobs[index];
    if (job.recheck) { job.state="review"; delete job.recheck; }
    else queue.jobs.splice(index,1);
    removed=true;
  });
  return removed;
}

export async function manageStudioJobs(action:"missing"|"selected"|"pause"|"resume"|"clear", expectedRevision?:string, ids?:unknown, requireConfidentFront=false) {
  if (action==="missing" || action==="selected") {
    const settings=studioSettingsForStyle();
    if (!studioConfigured(settings)) throw new Error("请先保存读图和生图所需的密钥。");
    const {pending,versions,revision}=await studioInventory(settings);
    if (revision!==expectedRevision) return false;
    const selected = action==="selected" ? selectedPendingIds(pending, ids) : pending;
    if (!selected?.length) return false;
    const jobs = selected.map(id => {
      const job = newJob(id, versions.get(id)!, false, settings);
      if (requireConfidentFront) job.requireConfidentFront = true;
      return job;
    });
    changeJobs(studioQueueFile(), queue => addJobs(queue, jobs));
  } else changeJobs(studioQueueFile(),queue=>{
    if (action==="clear") queue.jobs=queue.jobs.filter(job=>{
      if (job.state!=="waiting") return true;
      if (!job.recheck) return false;
      job.state="review";
      delete job.recheck;
      return true;
    });
    else queue.paused=action==="pause";
  });
  return true;
}

async function recoverCheckedImage(file:string) {
  const checking=file+".checking";
  if (existsSync(checking) && !existsSync(file+".preview")) {
    await writeFile(file+".error","uncertain unavailable");
    await finishStudioCheck(checking,file+".preview");
  }
}

async function bindPreview(job: StudioJob, file: string) {
  const origin = await readOrigin(file+".preview");
  if (origin && (origin.kind !== "ai" || origin.token !== job.token)) return;
  const candidate = studioAssetVersion(file, await stat(file+".preview"));
  changeJobs(studioQueueFile(), queue => {
    const running = queue.jobs.find(item => item.token === job.token && item.state === "running");
    if (running) running.candidate = candidate;
  });
}

async function recoverJob(job:StudioJob):Promise<StudioJob["state"]> {
  const file=await fileForCard(job.id);
  if (!file || path.basename(file)!==job.version) return "failed";
  await removeStudioFile(file+".lock");
  await recoverCheckedImage(file);
  if (existsSync(file+".preview")) { await bindPreview(job,file); return "review"; }
  if (!job.redo && existsSync(file)) return "done";
  await writeFile(file+".error","interrupted",{flag:"wx"}).catch(()=>{});
  return "failed";
}

type Outcome=Pick<StudioJob,"state"|"reason"|"issues"|"input">;
function checkpoint(job:StudioJob,patch:Partial<StudioJob>) {
  changeJobs(studioQueueFile(),queue=>{
    const running=queue.jobs.find(item=>item.token===job.token && item.state==="running");
    if (!running) throw new Error("stale");
    Object.assign(running,patch);
  });
  Object.assign(job,patch);
}

async function generate(job:StudioJob):Promise<Outcome> {
  const file=await fileForCard(job.id);
  const stale:Outcome={state:"failed",reason:"stale"};
  if (!file || path.basename(file)!==job.version) return stale;
  await mkdir(path.dirname(file),{recursive:true});
  const unlock=await lockStudioFile(file);
  const temp=file+"."+crypto.randomUUID()+".tmp";
  try {
    if (existsSync(file+".checking")) {
      await recoverCheckedImage(file);
      await bindPreview(job,file);
      return {state:"review",reason:"uncertain unavailable"};
    }
    if (!job.recheck && existsSync(file+".preview")) return {state:"review"};
    if (!job.recheck && !job.redo && existsSync(file)) return {state:"done"};
    const current=studioSettingsForStyle(job.style);
    const settings={...current,album:job.album,archive:job.archive};
    if (!sameService(job,current)) return {state:"waiting",reason:"settings"};
    if (!studioConfigured(settings)) throw new Error("key");
    const image=await studioSource(job.id,job.photo);
    if (!image) return stale;
    const photo={id:image.id,version:image.version};
    const valid=async()=>await fileForCard(job.id)===file && Boolean(await studioSource(job.id,photo));
    const verify=async(png:Buffer,stand:boolean,source:Awaited<ReturnType<typeof renderStudioSource>>)=>{
      const {evidence,subject,label,confident}=source;
      const {warning,issues}=await inspectStudioResult(evidence,png,settings,stand,{graded:subject.packaging==="graded" || Boolean(job.proof?.reading.labelBox),label})
        .catch(error=>({warning:error instanceof StudioServiceError ? error.reason : "uncertain unavailable",issues:[]}));
      return {warning:warning ?? (confident ? null : "uncertain subject"),issues};
    };
    if (job.recheck) {
      if (!job.proof || !job.candidate || !job.photo) return stale;
      const png=await readStudioPreview(job.version,true,job.candidate);
      if (!png || !ownsPreview(job,job.candidate,await readOrigin(file+".preview"))) return stale;
      const selected=await selectStudioPhoto(image.file,job.frame?.points,2048);
      const source=await renderStudioSource({selected,proof:job.proof,manual:selectedAngle(job.frame ?? {},image.rotation)!==null,framed:Boolean(job.frame?.points)});
      if (!await valid()) return stale;
      const {warning,issues}=await verify(png,job.stand ?? false,source);
      if (!await valid() || !await readStudioPreview(job.version,true,job.candidate)) return stale;
      if (warning) await writeFile(file+".error",warning);
      else await removeStudioFile(file+".error");
      return {state:"review",reason:warning ?? undefined,issues};
    }
    checkpoint(job,{photo});
    const inspected=await inspectStudioSource(image.file,image.rotation,settings,{
      frame:job.frame,prior:job.proof,reuse:true,confirm:job.confirm,secondLook:job.secondLook,sourceKey:photo.version
    });
    if (!await valid()) return stale;
    checkpoint(job,{proof:inspected.proof});
    if (inspected.input) {
      if (job.requireConfidentFront) {
        await writeFile(file+".error","front-uncertain");
        return {state:"failed",reason:"front-uncertain"};
      }
      await removeStudioFile(file+".error");
      return {state:"input",input:inspected.input};
    }
    const source=await renderStudioSource(inspected);
    const {front,subject}=source;
    const refs=await studioReferenceImages(path.join(process.cwd(),"public","studio-style"),settings,front,subject);
    const edit=singleCardStudioEdit(front,refs,settings,subject);
    if (!await valid()) return stale;
    checkpoint(job,{stage:"generating",stand:edit.stand});
    const png=await editStudioImage(settings,edit.prompt,"1088x1456",edit.images);
    if (!await valid()) return stale;
    // A returned image always reaches local disk before verification. A restart
    // can recover this exact file without dispatching another charged edit.
    const checking=file+".checking";
    await writeFile(temp,png,{flush:true});
    await rename(temp,checking);
    await recordOrigin(checking,generatedOrigin(job),job);
    checkpoint(job,{stage:"checking"});
    const {warning,issues}=await verify(png,edit.stand,source);
    if (!await valid()) {
      await removeStudioFile(checking);
      return stale;
    }
    const preview=job.redo || Boolean(warning) || existsSync(file);
    const destination=preview ? file+".preview" : file;
    await finishStudioCheck(checking,destination);
    if (!await valid()) {
      await removeStudioFile(destination);
      return stale;
    }
    if (preview) await bindPreview(job,file);
    else {
      await removeStudioFile(file+".crop.json");
      await removeStudioFile(path.join(getThumbnailsDir(),"studio",job.version+".webp"));
    }
    if (warning) {
      await writeFile(file+".error",warning);
      return {state:warning.startsWith("mismatch") ? "failed" : "review",reason:warning,issues};
    }
    await removeStudioFile(file+".error");
    return {state:preview ? "review" : "done",issues};
  } catch (error) {
    const reason=error instanceof StudioModerationError ? error.failureRecord()
      : error instanceof StudioServiceError ? error.reason
      : error instanceof Error && ["studio-subject","studio-region","inspection","key","stale"].includes(error.message) ? error.message : "generation";
    if (await fileForCard(job.id)===file) await writeFile(file+".error",reason).catch(()=>{});
    return {state:"failed",reason};
  } finally {
    await removeStudioFile(temp);
    await unlock();
  }
}

// App router entries may have distinct module caches but share the desktop server.
const runtime=globalThis as typeof globalThis & {studioWorker?:Promise<void>};
export function runStudioQueue():Promise<void> {
  if (!runtime.studioWorker) {
    runtime.studioWorker=drainJobs(studioQueueFile(),generate,recoverJob)
      .catch(()=>console.warn("Could not resume the local studio queue."))
      .finally(()=>{ delete runtime.studioWorker; });
  }
  return runtime.studioWorker;
}

export function hasStudioWork() {
  if (runtime.studioWorker) return false;
  try {
    const queue=readJobs(studioQueueFile());
    return queue.jobs.some(job=>activeJob(job) && (!queue.paused || job.state==="running"));
  } catch { return false; }
}
