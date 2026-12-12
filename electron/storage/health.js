const fs = require("node:fs");
const { mediaDirectories } = require("../../lib/storage-paths-core");
const { readDraftImages } = require("../../lib/card-entry-draft-images");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { directoryFiles } = require("./file-utils");
const { reportProgress } = require("./progress");

function tableExists(db, tableName) {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(tableName));
}

function publicFileName(value, prefix) {
  if (typeof value !== "string" || !value.startsWith(prefix)) return null;
  const fileName = value.slice(prefix.length);
  return fileName && fileName !== "." && fileName !== ".." && !fileName.includes("\0") && !/[\\/]/.test(fileName) ? fileName : null;
}

function inspectDataFolder(dataDir, onProgress) {
  const resolvedDataDir = path.resolve(dataDir);
  const dbPath = path.join(resolvedDataDir, "dev.db");
  const issues = [];
  const missingFiles = [];
  const orphanFiles = [];
  const counts = { cards: 0, images: 0, queueItems: 0, shares: 0, shareCovers: 0, shareBackgrounds: 0 };
  reportProgress(onProgress, 5, "正在定位数据库和媒体目录...");
  if (!fs.existsSync(dbPath)) {
    reportProgress(onProgress, 100, "健康检查完成：未找到数据库。");
    return { ok: false, checkedAt: new Date().toISOString(), dataPath: resolvedDataDir, databasePath: dbPath, integrity: "missing", counts, missingFiles, orphanFiles, issues: ["数据库文件 dev.db 不存在。"] };
  }

  const referenced = Object.fromEntries(Object.values(mediaDirectories).map(directory => [directory, new Set()]));
  function track(type, value, label) {
    const directory = mediaDirectories[type] ?? mediaDirectories.cardImage;
    const prefix = directory === mediaDirectories.cardImage ? "/media/" : "/" + directory + "/";
    const file = publicFileName(value, prefix);
    if (!file) {
      issues.push(label + "路径格式无效：" + value);
      return;
    }
    referenced[directory].add(file.toLowerCase());
    if (!fs.existsSync(path.join(resolvedDataDir, directory, file))) missingFiles.push({ type, path: value });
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
      if (!tableExists(db, "Card") || !tableExists(db, "CardImage")) {
        issues.push("数据库缺少 Card 或 CardImage 核心数据表。");
      } else {
        counts.cards = Number(db.prepare("SELECT COUNT(*) AS count FROM Card").get().count);
        const images = db.prepare("SELECT path FROM CardImage").all();
        counts.images = images.length;
        for (const image of images) track("cardImage", image.path, "卡牌图片");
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
            referenced[directory].add(source.toLowerCase());
            if (!fs.existsSync(path.join(resolvedDataDir, directory, source))) missingFiles.push({ type: "queueSource", path: path.join(directory, source) });
          }
        }
      }
      if (tableExists(db, "CardEntryDraft")) {
        for (const draft of db.prepare("SELECT valuesJson FROM CardEntryDraft WHERE status='draft'").all()) {
          for (const image of readDraftImages(draft.valuesJson)) {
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
  const result = { ok: integrity === "ok" && issues.length === 0, checkedAt: new Date().toISOString(), dataPath: resolvedDataDir, databasePath: dbPath, integrity, counts, missingFiles, orphanFiles, issues };
  reportProgress(onProgress, 100, result.ok ? "数据健康检查通过。" : "数据健康检查发现问题。");
  return result;
}

module.exports = { inspectDataFolder };
