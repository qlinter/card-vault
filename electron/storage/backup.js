const fs = require("node:fs");
const path = require("node:path");
const { copyDataFilesForBackup, createDatabaseSnapshot } = require("./database-snapshot");
const { mapProgress, reportProgress } = require("./progress");
const { inspectAllMedia, inspectDataFolder } = require("./health");
const { validateDatabase } = require("../../scripts/database-schema");
const { pathsEqual } = require("./file-utils");
const { checkBackupFiles, recheckBackupManifest, writeBackupManifest } = require("./backup-manifest");
const { directoryBytes, ensureFreeSpace } = require("./free-space");
const { createHash } = require("node:crypto");

function dateFolderName(date = new Date()) { return [String(date.getFullYear()), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-"); }
function timeSuffix(date = new Date()) { return [String(date.getHours()).padStart(2, "0"), String(date.getMinutes()).padStart(2, "0"), String(date.getSeconds()).padStart(2, "0")].join(""); }
function uniqueBackupTarget(dateDir) {
  const firstTarget = path.join(dateDir, "data");
  if (!fs.existsSync(firstTarget)) return firstTarget;
  let index = 0;
  while (true) {
    const suffix = index === 0 ? timeSuffix() : `${timeSuffix()}-${index + 1}`;
    const target = path.join(dateDir, `data-${suffix}`);
    if (!fs.existsSync(target)) return target;
    index += 1;
  }
}

function createBackupService({ config, ensureDataLayout }) {
  function sourceIdentity() {
    const database = path.resolve(config.getDbPath());
    let created = "";
    try { created = String(fs.statSync(database).birthtimeMs); } catch { /* Database not initialized yet. */ }
    return createHash("sha256").update(`${path.resolve(config.getDataDir())}|${database}|${created}`).digest("hex");
  }
  function chooseBackupDir(selectedPath) {
    const backupDir = path.resolve(selectedPath);
    config.validateBackupDir(backupDir);
    fs.mkdirSync(backupDir, { recursive: true });
    config.saveBackupConfig(backupDir);
    return { path: backupDir };
  }
  function backupDataFolder(onProgress) {
    reportProgress(onProgress, 2, "正在准备备份目录...");
    const sourceDataDir = config.getDataDir();
    const sourceDbPath = config.getDbPath();
    const backupDir = config.getBackupDir();
    config.validateBackupDir(backupDir);
    ensureDataLayout(sourceDataDir);
    if (!fs.existsSync(sourceDataDir)) throw new Error("Data folder does not exist.");
    // Include an external database conservatively; the reserve covers snapshot overhead.
    ensureFreeSpace(backupDir, directoryBytes(sourceDataDir) + directoryBytes(sourceDbPath));
    const dateDir = path.join(backupDir, dateFolderName());
    fs.mkdirSync(dateDir, { recursive: true });
    const targetDataDir = uniqueBackupTarget(dateDir);
    let lastBackup;
    try {
      copyDataFilesForBackup(sourceDataDir, targetDataDir, sourceDbPath, mapProgress(onProgress, 12, 58));
      const targetDbPath = path.join(targetDataDir, "dev.db");
      fs.rmSync(targetDbPath, { force: true });
      createDatabaseSnapshot(sourceDbPath, targetDbPath, mapProgress(onProgress, 62, 96));
      const health = inspectDataFolder(targetDataDir);
      if (!health.ok) throw new Error("备份验证失败：" + health.issues.slice(0, 3).join(" "));
      const sourceKey = sourceIdentity();
      const manifest = writeBackupManifest(targetDataDir);
      lastBackup = { path: targetDataDir, dataPath: path.resolve(sourceDataDir), sourceKey, createdAt: manifest.createdAt, bytes: manifest.files.reduce((sum, file) => sum + file.bytes, 0), fileCount: manifest.files.length, imageCount: manifest.files.filter(file => /\.(?:jpg|jpeg|png|webp)$/i.test(file.name)).length, verified: true };
    } catch (error) { fs.rmSync(targetDataDir, { recursive: true, force: true }); throw error; }
    let metadataWarning;
    try { config.saveBackupResult(lastBackup); }
    catch { metadataWarning = "备份文件已完成校验，但最近备份状态未能保存。请保留本次备份路径。"; }
    reportProgress(onProgress, 100, "备份完成。");
    return { backupRoot: backupDir, datePath: dateDir, backupPath: targetDataDir, metadataWarning };
  }
  function currentBackup() {
    const last = config.loadStorageConfig().lastBackup;
    if (!last || typeof last.path !== "string" || !path.isAbsolute(last.path) ||
        !Number.isFinite(Date.parse(last.createdAt)) || !Number.isFinite(last.bytes) || !Number.isFinite(last.imageCount)) return null;
    return last.dataPath === path.resolve(config.getDataDir()) && last.sourceKey === sourceIdentity() ? last : null;
  }

  function getBackupSettings() {
    const last = currentBackup();
    const settings = { path: config.getBackupDir(), lastBackup: null };
    if (last) {
      let available = false;
      try {
        const manifest = checkBackupFiles(last.path);
        available = manifest.createdAt === last.createdAt;
      } catch { /* The directory may have been moved, disconnected or changed. */ }
      settings.lastBackup = { ...last, available };
    }
    return settings;
  }

  async function verifyBackup(selectedPath, onProgress, signal) {
    const last = currentBackup();
    const sourcePath = selectedPath || last?.path;
    if (!sourcePath) throw new Error("当前收藏库尚无成功备份记录。");
    if (pathsEqual(sourcePath, config.getDataDir())) throw new Error("请选择备份副本，不能选择当前收藏目录。");
    const isLast = last && pathsEqual(last.path, sourcePath);
    let health, problem;
    try {
      const verification = await recheckBackupManifest(sourcePath, mapProgress(onProgress, 0, 40), signal);
      if (isLast && verification.createdAt !== last.createdAt) throw new Error("该位置的备份已被替换，请重新核对备份路径。");
      validateDatabase(path.join(sourcePath, "dev.db"));
      signal?.throwIfAborted();
      health = await inspectAllMedia(sourcePath, mapProgress(onProgress, 40, 100), { signal });
      if (!health.ok) problem = health.issues[0] || "备份中的展馆图已损坏。";
    } catch (error) {
      problem = error instanceof Error ? error.message : "备份复检失败。";
    }
    signal?.throwIfAborted();
    const checkedAt = new Date().toISOString();
    const verified = !problem;
    if (isLast) {
      const current = currentBackup();
      if (current?.path === last.path && current.createdAt === last.createdAt) {
        config.saveBackupResult({ ...current, verified, checkedAt });
      }
    }
    return { sourcePath, checkedAt, verified, problem, health };
  }
  return { chooseBackupDir, backupDataFolder, getBackupSettings, verifyBackup };
}

module.exports = { createBackupService, dateFolderName, uniqueBackupTarget };
