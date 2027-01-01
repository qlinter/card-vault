import { lockStudioFile, studioLockTimeout } from "./studio-file-lock.ts";
import { prepareImageUpload, maxDecodedImagePixels } from "./image-upload";
import { readOrigin, studioRecord, recordOrigin, ownsPreview } from "./studio-origin";
import { studioAssetVersion, studioCropInfo } from "./studio-crop";
import type { PhotoAsset } from "./group-photo-parameters";
import { cardPages } from "./card-batches";
import { cardImageOrder } from "./card-image-order.ts";
import "server-only";
import { studioImageUrl } from "./showcase-source.ts";
import { inspectStudioImage, knownDamage } from "./studio-integrity.js";
import { existsSync } from "node:fs";
import { activeJob, reservedJob, progressFor, changeJobs, pendingRevision, readJobs } from "./studio-jobs.ts";
import { studioAssetName, studioFilename, studioFiles, studioFileStatus } from "./studio-file.js";
import type { StudioCard } from "./studio-file.js";
import { randomUUID } from "node:crypto";
import { lstat, realpath, mkdir, open, readFile, rename, stat, unlink } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { studioSettingsForStyle, getStudioEntrySettings } from "./ai-settings";
import type { EntryDefaults } from "./studio-framing";
import { publicPhoto, studioPhotos, studioSource } from "./studio-source";
import { selectStudioPhoto } from "./studio-selection";
import { studioEvidence } from "./studio-orientation";
import { prisma } from "./prisma";
import { getThumbnailsDir, resolveDataDir } from "./storage-paths";

// Use the same credential-free recipe revision for one card and for batch review.
export function studioEntryDefaults(): EntryDefaults {
  return getStudioEntrySettings(settings => pendingRevision([], settings));
}

export const studioCardSelect = {
  id: true, cardTitle: true,
  images: { take: 1, orderBy: cardImageOrder, select: { id: true, path: true, rotation: true } }
};
export const studioQueueFile = () => path.join(resolveDataDir(), "studio-queue.json");
const directory = () => path.join(resolveDataDir(), "studio-images");
export function studioFile(card: StudioCard) {
  const folder = directory();
  const name = studioFilename(card, item => existsSync(path.join(folder,item)));
  return name ? path.join(folder, name) : null;
}
export async function removeStudioFile(file: string | null) {
  if (!file) return;
  const retired = [file];
  if (file.endsWith(".png")) retired.push(file + ".crop.json");
  if (file.endsWith(".png") || file.endsWith(".png.preview") || file.endsWith(".png.checking")) retired.push(file + ".source.json");
  await Promise.all(retired.map(target => unlink(target).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") console.warn("Could not clean up a retired studio image.");
  })));
}

export function studioActivity(card:StudioCard) {
  const file=studioFile(card);
  if (!file) return null;
  const version=path.basename(file);
  try {
    const job=readJobs(studioQueueFile()).jobs.find(item=>item.version===version);
    if (job?.state==="waiting" || job?.state==="running" || job?.state==="input") return job.state;
    if (existsSync(file+".preview")) return "review";
    if (job?.state==="failed") return "failed";
  } catch { /* A damaged queue must not prevent reading a collection entry. */ }
  return null;
}

// Don't decode every full-size PNG just to render the wall. The authenticated
// thumbnail route validates pixels when the browser requests a visible image.
export async function wallStudioIds(cards: StudioCard[]) {
  const folder = directory();
  const damaged = await knownDamage(resolveDataDir());
  const ids = new Set<string>();
  await Promise.all(cards.map(async card => {
    for (const legacy of [false, true]) {
      const name = studioAssetName(card, legacy);
      if (!name) return;
      const asset = await inspectStudioImage(path.join(folder, name), "quick", damaged);
      if (!asset) continue;
      if (asset.valid) ids.add(card.id);
      return;
    }
  }));
  return ids;
}

export async function existingStudioFile(card: StudioCard) {
  const file = studioFile(card);
  return file && (await inspectStudioImage(file, "decode"))?.valid ? file : null;
}

export async function groupPhotoAsset(id: string, file: string | null): Promise<PhotoAsset> {
  const info = file && (await inspectStudioImage(file, "decode"))?.valid ? await studioCropInfo(file) : null;
  if (!info) return { studio: null, thumb: null, crop: null, version: null, revision: "none" };
  return { ...info, studio: studioImageUrl(id, false, info.version), thumb: studioImageUrl(id, true, info.version) };
}

export async function showcasePhotos(card: StudioCard, preferStudio: boolean) {
  if (!preferStudio || !await existingStudioFile(card)) return card.images;
  return [{ id: "studio-" + card.images[0].id, path: studioImageUrl(card.id), rotation: 0 }];
}

// A single directory snapshot avoids repeated probes for every absent file.
export async function studioFileIndex() {
  const folder = directory();
  const [files, damage] = await Promise.all([studioFiles(folder), knownDamage(resolveDataDir())]);
  const damaged = new Set<string>();
  const accepted = [...files].filter(name => /^[a-f0-9]{64}\.png$/.test(name));
  for (let i = 0; i < accepted.length; i += 24) {
    await Promise.all(accepted.slice(i, i+24).map(async name => {
      const entry = await inspectStudioImage(path.join(folder,name), "quick", damage);
      if (!entry?.valid) damaged.add(name);
    }));
  }
  const filename = (card: StudioCard) => studioFilename(card, item => files.has(item));
  const ready = (card: StudioCard) => {
    if (!accepted.length) return false;
    const name = filename(card);
    return Boolean(name && files.has(name) && !damaged.has(name));
  };
  return { files, damaged, filename, ready, hasImages: accepted.length > 0 };
}

type PendingCard = {
  id:string; title:string; player:string; number:string; serial:string; path:string; rotation:number;
};

export async function studioInventory(settings = studioSettingsForStyle(), includeBatch = false) {
  const index = await studioFileIndex();
  const { files } = index;
  const damaged: {id:string; title:string}[] = [];
  const batchCards: PendingCard[] = [];
  const pending: string[] = [], previews: {id:string; title:string}[] = [];
  const queue = readJobs(studioQueueFile());
  const active = new Set(queue.jobs.filter(reservedJob).map(job => job.version));
  const versions = new Map<string,string>();
  const titles = new Map(queue.jobs.map(job => [job.id, ""]));
  let ready = 0, missingFront = 0;
  await prisma.$transaction(async tx => {
    const pages = cardPages(page => tx.card.findMany({
      ...page,
      select: { ...studioCardSelect, playerName: includeBatch, cardNumber: includeBatch, serialNumber: includeBatch, serialRange: includeBatch }
    }));
    for await (const cards of pages) {
      for (const card of cards) {
        if (titles.has(card.id)) titles.set(card.id, card.cardTitle);
        const name = index.filename(card);
        if (!name) { missingFront++; continue; }
        if (files.has(name + ".preview") && !active.has(name)) previews.push({id:card.id,title:card.cardTitle});
        versions.set(card.id,name);
        const status = studioFileStatus(files, name);
        if (index.damaged.has(name)) damaged.push({id:card.id, title:card.cardTitle});
        else if (status === "ready") ready++;
        else if (status === "missing" && !active.has(name)) {
          pending.push(card.id);
          if (includeBatch) batchCards.push({
            id:card.id, title:card.cardTitle, player:card.playerName, number:card.cardNumber ?? "",
            serial:[card.serialNumber,card.serialRange].filter(Boolean).join("/"),
            path:card.images[0].path, rotation:card.images[0].rotation
          });
        }
      }
    }
  }, { timeout: 30_000 });
  const medians = new Map<string,number|null>();
  const jobs = await Promise.all(queue.jobs.map(async job => {
    const { candidate, token, state, id, version, reason, style, album, archive, provider, imageModel } = job;
    const filename = path.join(directory(), job.version);
    const preview = candidate && files.has(job.version+".preview") ? await fileStat(filename+".preview") : null;
    const owned = Boolean(preview && ownsPreview(job, studioAssetVersion(filename, preview), await readOrigin(filename+".preview")));
    return { token, state, id, version, reason, style, album, archive, provider, imageModel,
      readerModel:job.reader?.model, inputReason:job.input?.reason, progress:progressFor(queue,job,medians),
      title:titles.get(job.id) ?? "", ownsPreview: owned,
      stale:versions.get(job.id)!==job.version || job.state==="review" && !owned };
  }));
  const revision = pendingRevision(pending.map(id => versions.get(id)!),settings);
  const { style, archive, album, imageModel, provider } = settings;
  const batch = includeBatch ? { revision, cards:batchCards, style, archive, album, imageModel, provider, reader: settings.reader?.provider } : undefined;
  return { ready, damaged, pending, revision, missingFront, input:jobs.filter(j=>j.state==="input" && !j.stale).length, review:previews.length, previews, paused:queue.paused, jobs, versions, batch };
}

export async function fileForCard(id: string) {
  const card = await prisma.card.findUnique({ where: { id }, select: studioCardSelect });
  return card && studioFile(card);
}

async function fileStat(file: string) {
  try { return await stat(file); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
}
export async function singleStudioStatus(id: string) {
  const card = await prisma.card.findUnique({where:{id},select:{...studioCardSelect,playerName:true}});
  const file = card && studioFile(card);
  if (!card || !file) return null;
  const [accepted, lock, candidate, failure] = await Promise.all([
    inspectStudioImage(file, "decode"), fileStat(file+".lock"), fileStat(file+".preview"), fileStat(file+".error")
  ]);
  const queue = readJobs(studioQueueFile());
  const version = path.basename(file);
  const job = queue.jobs.find(item => item.version === version);
  const [saved, proposed, sources] = await Promise.all([
    accepted?.valid ? studioRecord(file) : null, candidate ? studioRecord(file+".preview") : null, studioPhotos(id)
  ]);
  const origin=saved?.origin ?? null,previewOrigin=proposed?.origin ?? null;
  const preview=candidate && job?.state!=="running" ? studioAssetVersion(file,candidate) : null;
  const owns=Boolean(job && preview && ownsPreview(job,preview,previewOrigin));
  const record=preview ? proposed : saved;
  const related=preview ? owns : origin?.kind==="ai" && origin.token===job?.token;
  const binding=record?.binding ?? (related && job?.proof && job.photo ? job : undefined);
  const source=binding?.photo && sources.find(item=>item.version===binding.photo?.version);
  const token=record?.origin.kind==="ai" ? record.origin.token : related ? job?.token : undefined;
  const active=Boolean(job && activeJob(job));
  const sourceChanged=Boolean(binding && !source);
  const recipe=job ?? record?.binding;
  const defaults = studioEntryDefaults();
  return {
    origin, previewOrigin, title:card.cardTitle, player:card.playerName,
    frontPath:card.images[0].path, frontId:card.images[0].id, rotation:card.images[0].rotation,
    photos:sources.map(publicPhoto), defaults,
    photo:recipe?.photo, frame:recipe?.frame,
    style:job?.style ?? (record?.origin.kind==="ai" ? record.origin.style : undefined), jobToken:job?.token,
    progress:job ? progressFor(queue,job) : null, state:job?.state,
    paused:Boolean(job && queue.paused && job.state==="waiting"), version,
    assetVersion:accepted?.version ?? null, ready:accepted?.valid === true, damaged:accepted?.valid === false,
    generating:Boolean(active || lock && Date.now() - lock.mtimeMs < studioLockTimeout),
    candidate:preview, issues:owns ? job?.issues : undefined, sourceChanged,
    evidence:token && source ? "/api/studio?id="+encodeURIComponent(id)+"&evidence="+encodeURIComponent(token) : null,
    canRecheck:Boolean(owns && source && job?.proof && job.candidate===preview && job.stand!==undefined && !active),
    input:job?.state==="input" ? job.input : undefined,
    failure:failure && previewOrigin?.kind!=="upload" ? await readFile(file+".error","utf8").catch(()=>"") || "generation" : null,
    hasKey:defaults.available.includes(defaults.style)
  };
}

export async function readStudioEvidence(id:string,token:string) {
  const file=await fileForCard(id);
  if (!file) return null;
  const preview=await fileStat(file+".preview");
  const record=await studioRecord(preview ? file+".preview" : file);
  const job=readJobs(studioQueueFile()).jobs.find(item=>item.id===id && item.token===token && item.version===path.basename(file));
  if (record?.origin.kind==="ai" ? record.origin.token!==token :
    !preview || !job || !ownsPreview(job,studioAssetVersion(file,preview),record?.origin ?? null)) return null;
  const selection=record?.binding ?? job;
  if (!selection?.proof || !selection.photo) return null;
  const source=await studioSource(id,selection.photo);
  if (!source) return null;
  const selected=await selectStudioPhoto(source.file,selection.frame?.points,3200);
  return studioEvidence(selected,selection.proof.angle,3200);
}

export class StudioConflictError extends Error {}

async function currentStudioFile(id: string, version: string) {
  const file = await fileForCard(id);
  if (!file || path.basename(file) !== version) throw new StudioConflictError("首图已更改，请刷新后重试。");
  return file;
}

export async function uploadStudioPreview(id: string, version: string, image: File) {
  const file = await currentStudioFile(id, version);
  await mkdir(directory(), { recursive: true });
  const unlock = await lockStudioFile(file);
  const temp = file + "." + randomUUID() + ".tmp";
  try {
    if (readJobs(studioQueueFile()).jobs.some(job => job.version === version && reservedJob(job))) {
      throw new StudioConflictError("这张卡牌正在生成。");
    }
    if (await fileStat(file + ".preview")) throw new Error("已有待确认的新图，请先采用或放弃。");
    const { buffer } = await prepareImageUpload(image, "展馆图");
    await sharp(buffer, { limitInputPixels: maxDecodedImagePixels, failOn: "warning" })
      .autoOrient().png().toFile(temp);
    if (await fileForCard(id) !== file) throw new StudioConflictError("首图已更改，请刷新后重试。");
    await rename(temp, file + ".preview");
    await recordOrigin(file + ".preview", { kind: "upload" });
    if (await fileForCard(id) !== file) {
      await removeStudioFile(file + ".preview");
      throw new StudioConflictError("首图已更改，请刷新后重试。");
    }
  } finally {
    await unlink(temp).catch(() => {});
    await unlock();
  }
}

export async function reviewStudioImage(id: string, version: string, candidate: string, adopt: boolean, assetVersion?: string | null) {
  const file = await currentStudioFile(id, version);
  const unlock = await lockStudioFile(file);
  try {
    const preview = file + ".preview";
    const checkVersions = async () => {
      const [current,accepted,front] = await Promise.all([fileStat(preview),fileStat(file),fileForCard(id)]);
      const owner=readJobs(studioQueueFile()).jobs.find(job=>job.version===version);
      if (owner && activeJob(owner)) throw new StudioConflictError("任务进行中，请稍后再试。");
      const proposed=await studioRecord(preview);
      const ref=proposed?.binding?.photo ?? (owner && ownsPreview(owner,candidate,proposed?.origin ?? null) ? owner.photo : undefined);
      if (adopt && ref && !await studioSource(id,ref)) {
        throw new StudioConflictError("生图原照已更改，无法采用旧候选图。");
      }
      if (front!==file) throw new StudioConflictError("首图已更改，请刷新后重试。");
      if (!current || studioAssetVersion(file,current)!==candidate ||
          (assetVersion!==undefined && (accepted ? studioAssetVersion(file,accepted) : null)!==assetVersion)) {
        throw new StudioConflictError("预览已更新，请刷新后重试。");
      }
    };
    await checkVersions();
    const record=await studioRecord(preview);
    const origin=record?.origin ?? null;
    if (adopt) {
      const bytes = await readStudioPreview(version,true,candidate);
      if (!bytes) throw new StudioConflictError("预览已更新，请刷新后重试。");
      try {
        const png = sharp(bytes,{limitInputPixels:maxDecodedImagePixels,failOn:"warning"});
        if ((await png.metadata()).format !== "png") throw new Error();
        await png.stats();
      } catch { throw new Error("预览图片损坏，请放弃新图后重试。"); }
      await checkVersions();
      await rename(preview, file);
      await recordOrigin(file,origin,record?.binding);
      await removeStudioFile(file + ".crop.json");
      await removeStudioFile(path.join(getThumbnailsDir(), "studio", path.basename(file) + ".webp"));
    } else {
      await checkVersions();
      await unlink(preview);
    }
    await removeStudioFile(preview + ".source.json");
    if (adopt || origin?.kind !== "upload") await removeStudioFile(file + ".error");
    const queueFile = studioQueueFile();
    const owner = readJobs(queueFile).jobs.find(item => item.id === id && item.version === version &&
      !activeJob(item) && ownsPreview(item, candidate, origin));
    if (owner) changeJobs(queueFile,queue=>{
      const job = queue.jobs.find(item=>item.token===owner.token);
      if (!job) return;
      if (adopt) { job.state="done"; delete job.reason; delete job.candidate; }
      else queue.jobs=queue.jobs.filter(item=>item!==job);
    });
  } finally { await unlock(); }
}

export async function readStudioPreview(name: string, candidate: boolean, expected?:string|null) {
  if (!name.endsWith(".png") || name !== path.basename(name) || /[\\/:]/.test(name) || [...name].some(char => char.charCodeAt(0) < 32)) return null;
  const file = path.join(directory(), name + (candidate ? ".preview" : ""));
  const entry = await lstat(file).catch(() => null);
  if (!entry?.isFile() || path.dirname(await realpath(file)) !== await realpath(directory())) return null;
  const handle = await open(file,"r").catch(()=>null);
  if (!handle) return null;
  try {
    if (expected && expected!==studioAssetVersion(name,await handle.stat())) return null;
    return await handle.readFile();
  } finally { await handle.close(); }
}
