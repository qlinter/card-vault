import "server-only";
import { createHash } from "node:crypto";
import { lstat } from "node:fs/promises";
import path from "node:path";
import { mapCardAssets } from "./card-batches";
import { readPublication } from "./share-catalog-service";
import { parseSharePresentation } from "./share-presentation";
import { getShareBackgroundsDir, getShareCoversDir, getUploadsDir } from "./storage-paths";
import { studioFile } from "./studio-images";
import { inspectStudioImage } from "./studio-integrity.js";

export const reviewChanged = "分享内容、私密状态或图片已变化，请重新核对后导出。";

async function photoVersion(imagePath: string, directory = getUploadsDir()) {
  try {
    const info = await lstat(path.join(directory, path.basename(imagePath)));
    if (!info.isFile()) throw new Error("分享图片处理失败，请检查图片后重新导出。");
    return [info.size, info.mtimeMs, info.ctimeMs];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** Resolve photo sources once, so a missing studio image cannot silently turn
 * into a set of unreviewed originals during rendering. */
export async function reviewShareExport(id: string, preferStudio: boolean) {
  const snapshot = await readPublication(id, true);
  if (!snapshot) return null;
  const { collection, privateIds } = snapshot;
  const albums = new Set(parseSharePresentation(collection.presentationConfig).albums?.map(album => album.cardId));
  const sources = await mapCardAssets(collection.items, async ({ card }) => {
    const album = albums.has(card.id);
    const file = !album && preferStudio ? studioFile(card) : null;
    const studio = file ? await inspectStudioImage(file, "decode") : null;
    const studioPath = studio?.valid ? file : null;
    const photos = studioPath ? [] : await Promise.all(card.images.map(image => photoVersion(image.path)));
    return { private: privateIds.has(card.id), album, studioPath, version: studio?.version, photos,
      count: album || studioPath ? 1 : photos.filter(Boolean).length };
  });
  const artwork = await Promise.all([
    collection.coverImagePath?.startsWith("/share-covers/") ? photoVersion(collection.coverImagePath, getShareCoversDir()) : null,
    collection.backgroundImagePath?.startsWith("/share-backgrounds/") ? photoVersion(collection.backgroundImagePath, getShareBackgroundsDir()) : null
  ]);
  const version = createHash("sha256").update(JSON.stringify({ collection, preferStudio, sources, artwork })).digest("hex");
  return { collection, sources, version, privateCount: privateIds.size };
}

export type ShareExportReview = NonNullable<Awaited<ReturnType<typeof reviewShareExport>>>;
