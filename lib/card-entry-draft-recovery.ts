import "server-only";
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { copyFile, lstat } from "node:fs/promises";
import path from "node:path";
import type { CardEntryQueueImage, Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { getUploadsDir } from "./storage-paths";
import { assertDraftVersion, draftVersion } from "./card-write-guards";
import { cardEntryDraftSchemaVersion, normalizeCardEntryId } from "./card-entry-domain";
import { parseStudioEntry } from "./studio-framing";
import { removeCardImageIfExists } from "./card-media-service";
import { normalizeCardImageRotation } from "./card-image-rotation";
import { maxImagesPerCard } from "./card-image-limits.js";
import { readDraftImages, type DraftImage } from "./card-entry-draft-images.js";

type DraftRow = { id: string; valuesJson: string };
type Tx = Prisma.TransactionClient;

export async function photoAvailable(url?: string | null) {
  if (!url || !/^\/media\/[\w.-]+\.(?:jpg|jpeg|png|webp)$/i.test(url)) return false;
  try { return (await lstat(path.join(getUploadsDir(), path.basename(url)))).isFile(); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return false; throw error; }
}

export async function queueDrafts(tx: Tx, itemId: string) {
  const drafts = await tx.$queryRaw<DraftRow[]>`
    SELECT id, valuesJson FROM CardEntryDraft
    WHERE status='draft' AND CASE WHEN json_valid(valuesJson) THEN COALESCE(json_extract(valuesJson,'$.queueItemId'),
      CASE WHEN json_extract(valuesJson,'$.frontChoice') LIKE 'queued:%' THEN
        (SELECT itemId FROM CardEntryQueueImage WHERE id=substr(json_extract(CardEntryDraft.valuesJson,'$.frontChoice'),8)) END) END = ${itemId}
    ORDER BY id`;
  return { drafts, count: drafts.length, version: draftVersion(JSON.stringify(drafts)) };
}

// Each surviving draft owns its copies. Reusing queue files would allow a
// later deletion of one draft to break another draft or a committed card.
export async function detachDraft(tx: Tx, draft: DraftRow, photos: CardEntryQueueImage[], copies: string[],
  options: { repair?: boolean; replacement?: string } = {}) {
  const data = JSON.parse(draft.valuesJson);
  const images: DraftImage[] = [], keys: string[] = [];
  const unavailable = () => { throw new Error("草稿图片缺失，请先打开草稿并修复。"); };
  for (const photo of photos) {
    const url = photo.processedPath;
    if (!url || !await photoAvailable(url)) {
      if (!options.repair) unavailable();
      continue;
    }
    const extension = path.extname(url).toLowerCase().replace(".jpeg", ".jpg");
    const name = "draft-" + randomUUID() + extension;
    await copyFile(path.join(getUploadsDir(), path.basename(url)), path.join(getUploadsDir(), name), constants.COPYFILE_EXCL);
    const stored = "/media/" + name;
    copies.push(stored);
    images.push({ path: stored, name: photo.originalName, rotation: normalizeCardImageRotation(data.queuedImageRotations?.[photo.id]) });
    keys.push("queued:" + photo.id);
  }
  for (const [i, image] of readDraftImages(draft.valuesJson).entries()) {
    if (!await photoAvailable(image.path)) {
      if (!options.repair) unavailable();
      continue;
    }
    keys.push("new:" + i);
    images.push(image);
  }
  let extra = 0;
  if (options.replacement) {
    const item = await tx.cardEntryQueueItem.findFirst({ where: { id: options.replacement, status: "ready" }, include: { images: true } });
    if (!item?.images.length || (await queueDrafts(tx, item.id)).count ||
        !(await Promise.all(item.images.map(image => photoAvailable(image.processedPath)))).every(Boolean)) {
      throw new Error("请选择图片可用且尚未关联草稿的队列项目。");
    }
    extra = item.images.length;
  }
  if (images.length + extra > maxImagesPerCard) throw new Error("单张卡最多上传 5 张图片。");
  const remap = (key?: string) => key && keys.includes(key) ? "new:" + keys.indexOf(key) : undefined;
  const studio = parseStudioEntry(data.studioEntry);
  const source = remap(studio?.source);
  const updated = {
    ...data, queueItemId: options.replacement, queuedImageRotations: undefined, draftImages: images,
    frontChoice: remap(data.frontChoice),
    studioEntry: options.repair || studio?.source && !source ? { mode: "skip" } : studio && { ...studio, source }
  };
  await tx.cardEntryDraft.update({ where: { id: draft.id }, data: { valuesJson: JSON.stringify(updated) } });
}

export async function repairDraft(id: string, version: string | null, replacement: string | null) {
  const newId = normalizeCardEntryId(replacement);
  if (replacement && !newId) throw new Error("队列编号无效。");
  const copies: string[] = [];
  try {
    await prisma.$transaction(async tx => {
      const draft = await tx.cardEntryDraft.findFirst({ where: { id, status: "draft", schemaVersion: cardEntryDraftSchemaVersion } });
      assertDraftVersion(draft, version);
      if (!draft) throw new Error("草稿不存在。");
      const data = JSON.parse(draft.valuesJson);
      const queuedFront = typeof data.frontChoice === "string" && data.frontChoice.startsWith("queued:") ? data.frontChoice.slice(7) : "";
      const oldId = normalizeCardEntryId(data.queueItemId) ?? (queuedFront ?
        (await tx.cardEntryQueueImage.findUnique({ where: { id: queuedFront } }))?.itemId : undefined);
      const item = oldId ? await tx.cardEntryQueueItem.findUnique({ where: { id: oldId }, include: { images: { orderBy: { sortOrder: "asc" } } } }) : null;
      const linked = Boolean(oldId || queuedFront);
      const validQueue = !linked || (item?.status === "ready" && item.images.length &&
        (await Promise.all(item.images.map(image => photoAvailable(image.processedPath)))).every(Boolean));
      if (validQueue && (await Promise.all(readDraftImages(draft.valuesJson).map(image => photoAvailable(image.path)))).every(Boolean)) {
        throw new Error("草稿图片已恢复，请重新打开草稿。");
      }
      await detachDraft(tx, draft, item?.images ?? [], copies, { repair: true, replacement: newId });
    }, { timeout: 15_000 });
  } catch (error) {
    await Promise.all(copies.map(removeCardImageIfExists));
    throw error;
  }
}
