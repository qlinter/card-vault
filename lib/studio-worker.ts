import "server-only";
import { existsSync } from "node:fs";
import { finishStudioCheck, generatedOrigin, readOrigin, recordOrigin } from "./studio-origin";
import { studioAssetVersion } from "./studio-integrity.js";
import { mkdir, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "./prisma";
import { getStudioAiSettings } from "./ai-settings";
import { networkFailure } from "./ai-fetch";
import { getUploadsDir, getThumbnailsDir } from "./storage-paths";
import { prepareStudioFront, verifyStudioImage } from "./studio-orientation";
import { singleCardStudioEdit, studioReferenceImages } from "./studio-card-edit";
import { editStudioImage, StudioModerationError, StudioServiceError } from "./studio-provider";
import { lockStudioFile } from "./studio-file-lock";
import { studioQueueFile, studioFile, fileForCard, studioInventory, studioCardSelect, removeStudioFile } from "./studio-images";
import { activeJob, addJobs, changeJobs, drainJobs, newJob, readJobs, selectedPendingIds, type StudioJob } from "./studio-jobs";

export async function enqueueStudioImage(id:string, expectedVersion?:string, redo=false, automatic=false) {
  const settings=getStudioAiSettings();
  if (automatic && (!settings.automatic || !settings.apiKey)) return false;
  if (!settings.apiKey) throw new Error("请先在设置中保存生图密钥。");
  const file=await fileForCard(id);
  if (!file) throw new Error("卡牌没有可用的正面图。");
  const version=path.basename(file);
  if (expectedVersion!==undefined && expectedVersion!==version) throw new Error("首图已更改，请刷新后重试。");
  if (existsSync(file+".preview") || (!redo && existsSync(file))) return false;
  changeJobs(studioQueueFile(),queue=>addJobs(queue,[newJob(id,version,redo,settings)]));
  return true;
}

export function cancelWaitingJob(token: string) {
  let removed=false;
  changeJobs(studioQueueFile(),queue=>{
    const index=queue.jobs.findIndex(job=>job.token===token && job.state==="waiting");
    if (index<0) return;
    queue.jobs.splice(index,1);
    removed=true;
  });
  return removed;
}

export async function manageStudioJobs(action:"missing"|"selected"|"pause"|"resume"|"clear", expectedRevision?:string, ids?:unknown, requireConfidentFront=false) {
  if (action==="missing" || action==="selected") {
    const settings=getStudioAiSettings();
    if (!settings.apiKey) throw new Error("请先在设置中保存生图密钥。");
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
    if (action==="clear") queue.jobs=queue.jobs.filter(job=>job.state!=="waiting");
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

type Outcome=Pick<StudioJob,"state"|"reason">;
async function generate(job:StudioJob):Promise<Outcome> {
  const card=await prisma.card.findUnique({where:{id:job.id},select:studioCardSelect});
  const file=card && studioFile(card);
  const stale:Outcome={state:"failed",reason:"stale"};
  if (!card || !file || path.basename(file)!==job.version) return stale;
  await mkdir(path.dirname(file),{recursive:true});
  const unlock=await lockStudioFile(file);
  const temp=file+"."+crypto.randomUUID()+".tmp";
  try {
    if (existsSync(file+".checking")) {
      await recoverCheckedImage(file);
      await bindPreview(job,file);
      return {state:"review",reason:"uncertain unavailable"};
    }
    if (existsSync(file+".preview")) return {state:"review"};
    if (!job.redo && existsSync(file)) return {state:"done"};
    const current=getStudioAiSettings();
    const settings={...current,imageModel:job.imageModel,style:job.style,album:job.album,archive:job.archive};
    // Switching providers must not dispatch an old job with new credentials.
    if (job.provider!==current.provider || job.source!==current.source || (job.imageBase && job.imageBase!==current.imageBase)) return {state:"waiting",reason:"settings"};
    if (!settings.apiKey) throw new Error("key");
    const image=card.images[0];
    if (!/^\/media\/[\w.-]+\.(?:webp|jpe?g|png)$/i.test(image.path)) throw new Error("studio-subject");
    const {front,subject,evidence,confident,label}=await prepareStudioFront(path.join(getUploadsDir(),path.basename(image.path)),image.rotation,settings);
    if (job.requireConfidentFront && !confident) {
      await writeFile(file + ".error", "front-uncertain");
      return { state: "failed", reason: "front-uncertain" };
    }
    const refs=await studioReferenceImages(path.join(process.cwd(),"public","studio-style"),settings,front,subject);
    const edit=singleCardStudioEdit(front,refs,settings,subject);
    if (await fileForCard(job.id)!==file) return stale;
    const request=()=>editStudioImage(settings,edit.prompt,"1088x1456",edit.images);
    const png=await request().catch(error=>{
      // No automatic retries for timeouts, dropped responses or HTTP errors.
      if (!["dns","connect"].includes(networkFailure(error).kind)) throw error;
      return request();
    });
    if (await fileForCard(job.id)!==file) return stale;
    // Keep the returned image locally before the separate vision request. A restart
    // can offer it for review without repeating the image edit or replacing an original.
    const checking=file+".checking";
    await writeFile(temp,png,{flush:true});
    await rename(temp,checking);
    await recordOrigin(checking,generatedOrigin(job));
    const verdict=await verifyStudioImage(evidence,png,settings,edit.stand,{graded:subject.packaging==="graded",label})
      .catch(error=>error instanceof StudioServiceError ? error.reason : "uncertain unavailable");
    const warning=verdict ?? (confident ? null : "uncertain subject");
    if (await fileForCard(job.id)!==file) {
      await removeStudioFile(checking);
      return stale;
    }
    const preview=job.redo || Boolean(warning) || existsSync(file);
    const destination=preview ? file+".preview" : file;
    await finishStudioCheck(checking,destination);
    if (await fileForCard(job.id)!==file) {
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
      return {state:warning.startsWith("mismatch") ? "failed" : "review",reason:warning};
    }
    await removeStudioFile(file+".error");
    return {state:preview ? "review" : "done"};
  } catch (error) {
    const reason=error instanceof StudioModerationError ? error.failureRecord()
      : error instanceof StudioServiceError ? error.reason
      : error instanceof Error && ["studio-subject","key"].includes(error.message) ? error.message : "generation";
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
