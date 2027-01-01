const fs = require("node:fs");
const { mediaDirectories } = require("../../lib/storage-paths-core");
const { readDraftImages } = require("../../lib/card-entry-draft-images");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { directoryFiles } = require("./file-utils");
const { reportProgress, mapProgress } = require("./progress");
const { decodeImage, imageExtension } = require("../../lib/image-validation");

function inspectImageHeader(file) {
  let handle;
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.size < 20) return "damaged";
    handle = fs.openSync(file, "r");
    const header = Buffer.alloc(12);
    if (fs.readSync(handle, header, 0, header.length, 0) !== header.length) return "damaged";
    const extension = imageExtension(header);
    if (!extension || (extension === "webp" && header.readUInt32LE(4) + 8 > stat.size)) return "damaged";
    if (extension === "png" && stat.size < 57) return "damaged";
    return null;
  } catch (error) {
    return error.code === "ENOENT" ? "missing" : "damaged";
  } finally {
    if (handle !== undefined) fs.closeSync(handle);
  }
}

function tableExists(db, tableName) {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(tableName));
}

function publicFileName(value, prefix) {
  if (typeof value !== "string" || !value.startsWith(prefix)) return null;
  const fileName = value.slice(prefix.length);
  return fileName && fileName !== "." && fileName !== ".." && !fileName.includes("\0") && !/[\\/:]/.test(fileName) ? fileName : null;
}

function inspectDataFolder(dataDir, onProgress, media, inProgress = false) {
  const resolvedDataDir = path.resolve(dataDir);
  const dbPath = path.join(resolvedDataDir, "dev.db");
  const issues = [];
  const missingFiles = [];
  const repairableDraftIds = [];
  const damagedFiles = [];
  const invalidFiles = [];
  const orphanFiles = [];
  const counts = { cards: 0, images: 0, queueItems: 0, shares: 0, shareCovers: 0, shareBackgrounds: 0 };
  reportProgress(onProgress, 5, "正在定位数据库和媒体目录...");
  if (!fs.existsSync(dbPath)) {
    reportProgress(onProgress, 100, "健康检查完成：未找到数据库。");
    return { ok: false, checkedAt: new Date().toISOString(), dataPath: resolvedDataDir, databasePath: dbPath, integrity: "missing", counts, missingFiles, damagedFiles, invalidFiles, orphanFiles, issues: ["数据库文件 dev.db 不存在。"] };
  }

  const referenced = Object.fromEntries(Object.values(mediaDirectories).map(directory => [directory, new Set()]));
  const checked = new Map();
  function inspectFile(directory, file, type, value, cardId) {
    referenced[directory].add(file.toLowerCase());
    const absolute = path.join(resolvedDataDir, directory, file);
    const record = { type, path: value, ...(cardId && { cardId }) };
    if (!checked.has(absolute)) checked.set(absolute, inspectImageHeader(absolute));
    const problem = checked.get(absolute);
    if (problem === "missing") missingFiles.push(record);
    else if (problem) damagedFiles.push(record);
    else if (media) {
      if (!media.has(absolute)) media.set(absolute, []);
      media.get(absolute).push(record);
    }
  }
  function track(type, value, label, cardId) {
    const directory = mediaDirectories[type] ?? mediaDirectories.cardImage;
    const prefix = directory === mediaDirectories.cardImage ? "/media/" : "/" + directory + "/";
    const file = publicFileName(value, prefix);
    if (!file) {
      invalidFiles.push({ type, path: String(value), ...(cardId && { cardId }) });
      issues.push(label + "路径格式无效：" + value);
      return;
    }
    inspectFile(directory, file, type, value, cardId);
  }
  let integrity = "error";
  try {
    reportProgress(onProgress, 20, "正在检查 SQLite 数据库完整性...");
    const db = new DatabaseSync(dbPath, { readOnly: true });
    try {
      const rows = db.prepare("PRAGMA integrity_check;").all();
      const valid = rows.length === 1 && Object.values(rows[0]).some((value) => String(value).toLowerCase() === "ok");
      integrity = valid ? "ok" : "failed";
      if (!valid) issues.push("SQLite 数据库完整性检查未通过。");
      else if (db.prepare("PRAGMA foreign_key_check").get()) {
        integrity = "failed";
        issues.push("数据库中存在失效的关联记录。");
      }
      if (!tableExists(db, "Card") || !tableExists(db, "CardImage")) {
        issues.push("数据库缺少 Card 或 CardImage 核心数据表。");
      } else {
        counts.cards = Number(db.prepare("SELECT COUNT(*) AS count FROM Card").get().count);
        const images = db.prepare("SELECT path, cardId FROM CardImage").all();
        counts.images = images.length;
        for (const image of images) track("cardImage", image.path, "卡牌图片", image.cardId);
      }
      if (tableExists(db, "ShareCollection")) {
        const shares = db.prepare("SELECT coverImagePath, backgroundImagePath FROM ShareCollection").all();
        counts.shares = shares.length;
        for (const share of shares) {
          if (share.coverImagePath) track("shareCover", share.coverImagePath, "分享封面");
          if (share.backgroundImagePath) track("shareBackground", share.backgroundImagePath, "分享背景");
        }
      }
      if (tableExists(db, "CardEntryQueueItem") && tableExists(db, "CardEntryQueueImage")) {
        counts.queueItems = Number(db.prepare("SELECT COUNT(*) AS count FROM CardEntryQueueItem").get().count);
        const queueImages = db.prepare("SELECT sourcePath, processedPath FROM CardEntryQueueImage").all();
        for (const image of queueImages) {
          if (image.processedPath) track("queueImage", image.processedPath, "队列图片");
          const source = typeof image.sourcePath === "string" ? path.basename(image.sourcePath) : null;
          if (source) {
            const directory = mediaDirectories.queueSource;
            inspectFile(directory, source, "queueSource", path.join(directory, source));
          }
        }
      }
      if (tableExists(db, "CardEntryDraft")) {
        // Orphaned queue links can be repaired without blocking backup of
        // the remaining text. Missing physical media still fails validation.
        const queuePhotos = db.prepare("SELECT processedPath FROM CardEntryQueueImage JOIN CardEntryQueueItem ON CardEntryQueueItem.id=itemId WHERE itemId=? AND status='ready'");
        const getItem = db.prepare("SELECT itemId FROM CardEntryQueueImage WHERE id=?");
        for (const draft of db.prepare("SELECT id,valuesJson FROM CardEntryDraft WHERE status='draft'").all()) {
          let data;
          try { data = JSON.parse(draft.valuesJson); } catch { data = null; }
          const front = typeof data?.frontChoice === "string" && data.frontChoice.startsWith("queued:") ? data.frontChoice.slice(7) : null;
          const queueId = typeof data?.queueItemId === "string" ? data.queueItemId : front ? getItem.get(front)?.itemId : null;
          const queued = queueId ? queuePhotos.all(queueId) : [];
          const missing = value => !value || !fs.existsSync(path.join(resolvedDataDir, mediaDirectories.cardImage, path.basename(value)));
          const images = readDraftImages(draft.valuesJson);
          if (((front || queueId) && (!queued.length || queued.some(photo => missing(photo.processedPath)))) ||
              images.some(image => missing(image.path))) repairableDraftIds.push(draft.id);
          for (const image of images) {
            track("draftImage", image.path, "草稿图片");
          }
        }
      }
    } finally { db.close(); }
  } catch (error) { issues.push(`无法读取数据库：${error instanceof Error ? error.message : "未知错误"}`); }

  const groups = Object.entries(mediaDirectories);
  for (const [index, [type, directory]] of groups.entries()) {
    for (const file of directoryFiles(path.join(resolvedDataDir, directory))) {
      if (!referenced[directory].has(file.toLowerCase())) orphanFiles.push({ type, path: path.join(directory, file) });
    }
    reportProgress(onProgress, 70 + ((index + 1) / groups.length) * 25, "正在检查 " + directory + " 目录...");
  }
  counts.shareCovers = referenced[mediaDirectories.shareCover].size;
  counts.shareBackgrounds = referenced[mediaDirectories.shareBackground].size;
  if (missingFiles.length > 0) issues.push(`发现 ${missingFiles.length} 个数据库引用的文件缺失。`);
  if (damagedFiles.length) issues.push(`发现 ${damagedFiles.length} 个损坏或不可读的图片引用。`);
  const result = { repairableDraftIds, ok: integrity === "ok" && issues.length === 0, checkedAt: new Date().toISOString(), dataPath: resolvedDataDir, databasePath: dbPath, integrity, counts, missingFiles, damagedFiles, invalidFiles, orphanFiles, issues };
  if (!inProgress) reportProgress(onProgress, 100, result.ok ? "数据健康检查通过。" : "数据健康检查发现问题。");
  return result;
}

async function inspectAllMedia(dataDir, onProgress, { cache = false, decode = true, signal } = {}) {
  const media = decode ? new Map() : null;
  const health = inspectDataFolder(dataDir, mapProgress(onProgress, 0, 20), media, true);
  if (health.integrity !== "ok") return health;
  if (media) {
    signal?.throwIfAborted();
    const files = [...media.keys()];
    const damaged = [];
    let progress = -1;
    for (let i = 0; i < files.length; i += 2) {
      await Promise.all(files.slice(i, i + 2).map(async file => {
        try { await decodeImage(file); }
        catch { damaged.push(...media.get(file)); }
      }));
      signal?.throwIfAborted();
      const percent = 20 + Math.floor(60 * Math.min(i + 2, files.length) / files.length);
      if (percent !== progress) reportProgress(onProgress, percent, "正在检查原图和媒体文件...");
      progress = percent;
    }
    if (damaged.length) {
      health.issues.push(`发现 ${damaged.length} 个无法完整解码的图片引用。`);
      health.damagedFiles.push(...damaged);
    }
    health.decoded = files.length;
  }
  reportProgress(onProgress, decode ? 82 : 25, "正在检查展馆图...");
  const { inspectStudioHealth } = require("./studio-health");
  health.studio = await inspectStudioHealth(dataDir, { cache, signal });
  health.ok = health.ok && !health.damagedFiles.length && !health.studio.damaged.length;
  health.checkedAt = new Date().toISOString();
  reportProgress(onProgress, 100, health.ok ? "数据健康检查通过。" : "数据健康检查发现问题。");
  return health;
}

module.exports = { inspectDataFolder, inspectAllMedia };
