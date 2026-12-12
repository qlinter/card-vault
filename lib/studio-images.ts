import { lockStudioFile, studioLockTimeout } from "./studio-file-lock.ts";
import { prepareImageUpload, maxDecodedImagePixels } from "./image-upload";
import { studioAssetVersion, studioCropInfo } from "./studio-crop";
import { cardImageOrder } from "./card-image-order.ts";
import "server-only";
import { studioImageUrl } from "./showcase-source.ts";
import { existsSync } from "node:fs";
import { activeJob, changeJobs, pendingRevision, readJobs } from "./studio-jobs.ts";
import { studioFilename, studioFiles, studioFileStatus } from "./studio-file.js";
import type { StudioCard } from "./studio-file.js";
import { randomUUID } from "node:crypto";
import { lstat, realpath, mkdir, open, readFile, rename, stat, unlink } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { getStudioAiSettings, hasStudioKey } from "./ai-settings";
import { prisma } from "./prisma";
import { getThumbnailsDir, resolveDataDir } from "./storage-paths";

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
  const retired = file.endsWith(".png") ? [file, file + ".crop.json"] : [file];
  await Promise.all(retired.map(target => unlink(target).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") console.warn("Could not clean up a retired studio image.");
  })));
}

export async function existingStudioFile(card: StudioCard) {
  const file = studioFile(card);
  return file && (await fileStat(file))?.isFile() ? file : null;
}

export async function groupPhotoAsset(id: string, file: string | null) {
  const info = await studioCropInfo(file);
  if (!info) return { studio: null, thumb: null, crop: null, version: null, revision: "none" };
  return { ...info, studio: studioImageUrl(id, false, info.version), thumb: studioImageUrl(id, true, info.version) };
}

export async function showcasePhotos(card: StudioCard, preferStudio: boolean) {
  if (!preferStudio || !await existingStudioFile(card)) return card.images;
  return [{ id: "studio-" + card.images[0].id, path: studioImageUrl(card.id), rotation: 0 }];
}

type PendingCard = {
  id:string; title:string; player:string; number:string; serial:string; path:string; rotation:number;
};

export async function studioInventory(settings = getStudioAiSettings(), includeBatch = false) {
  const [cards, files] = await Promise.all([
    prisma.card.findMany({
      select: { ...studioCardSelect, playerName:includeBatch, cardNumber:includeBatch, serialNumber:includeBatch, serialRange:includeBatch },
      orderBy: { id: "asc" }
    }),
    studioFiles(directory())
  ]);
  const batchCards: PendingCard[] = [];
  const pending: string[] = [], previews: {id:string; title:string}[] = [];
  const queue = readJobs(studioQueueFile());
  const active = new Set(queue.jobs.filter(activeJob).map(job => job.version));
  const versions = new Map<string,string>();
  const titles = new Map(queue.jobs.map(job => [job.id, ""]));
  let ready = 0, missingFront = 0;
  for (const card of cards) {
    if (titles.has(card.id)) titles.set(card.id, card.cardTitle);
    const name = studioFilename(card, item => files.has(item));
    if (!name) { missingFront++; continue; }
    if (files.has(name + ".preview") && !active.has(name)) previews.push({id:card.id,title:card.cardTitle});
    versions.set(card.id,name);
    const status = studioFileStatus(files, name);
    if (status === "ready") ready++;
    else if (status === "missing" && !active.has(name)) {
      pending.push(card.id);
      if (includeBatch) batchCards.push({
        id:card.id, title:card.cardTitle, player:card.playerName, number:card.cardNumber ?? "",
        serial:[card.serialNumber,card.serialRange].filter(Boolean).join("/"),
        path:card.images[0].path, rotation:card.images[0].rotation
      });
    }
  }
  const jobs = queue.jobs.map(job => ({...job, title:titles.get(job.id) ?? "", stale:versions.get(job.id)!==job.version}));
  const revision = pendingRevision(pending.map(id => versions.get(id)!),settings);
  const { style, archive, album, imageModel } = settings;
  const batch = includeBatch ? { revision, cards:batchCards, style, archive, album, imageModel } : undefined;
  return { ready, pending, revision, missingFront, review:previews.length, previews, paused:queue.paused, jobs, versions, batch };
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
  const [ready, lock, candidate, failure] = await Promise.all(["", ".lock", ".preview", ".error"].map(suffix => fileStat(file + suffix)));
  const queue = readJobs(studioQueueFile());
  const version = path.basename(file);
  const job = queue.jobs.find(item => item.version === version && activeJob(item));
  return { title:card.cardTitle, player:card.playerName, frontPath:card.images[0].path, frontId:card.images[0].id, rotation:card.images[0].rotation, state:job?.state, paused: Boolean(job && queue.paused && job.state==="waiting"), version, assetVersion: ready ? studioAssetVersion(file, ready) : null, ready: Boolean(ready), generating: Boolean(job || lock && Date.now() - lock.mtimeMs < studioLockTimeout),
    candidate: candidate && job?.state!=="running" ? studioAssetVersion(file,candidate) : null, failure: failure ? await readFile(file + ".error", "utf8").catch(() => "") || "generation" : null, hasKey: hasStudioKey() };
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
    if (await fileStat(file + ".preview")) throw new Error("已有待确认的新图，请先采用或放弃。");
    const { buffer } = await prepareImageUpload(image, "展馆图");
    await sharp(buffer, { limitInputPixels: maxDecodedImagePixels, failOn: "warning" })
      .autoOrient().png().toFile(temp);
    if (await fileForCard(id) !== file) throw new StudioConflictError("首图已更改，请刷新后重试。");
    await rename(temp, file + ".preview");
    await removeStudioFile(file + ".error");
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
      if (front!==file) throw new StudioConflictError("首图已更改，请刷新后重试。");
      if (!current || studioAssetVersion(file,current)!==candidate ||
          (assetVersion!==undefined && (accepted ? studioAssetVersion(file,accepted) : null)!==assetVersion)) {
        throw new StudioConflictError("预览已更新，请刷新后重试。");
      }
    };
    await checkVersions();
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
      await removeStudioFile(file + ".crop.json");
      await removeStudioFile(path.join(getThumbnailsDir(), "studio", path.basename(file) + ".webp"));
    } else await unlink(preview);
    await removeStudioFile(file + ".error");
    const queueFile = studioQueueFile();
    if (existsSync(queueFile)) changeJobs(queueFile,queue=>{
      const job = queue.jobs.find(item=>item.version===version && !activeJob(item));
      if (!job) return;
      if (adopt) { job.state="done"; delete job.reason; }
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
