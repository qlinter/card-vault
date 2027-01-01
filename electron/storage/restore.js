const fs = require("node:fs");
const path = require("node:path");
const { initializeDatabase, validateDatabase } = require("../../scripts/database-schema");
const { dateFolderName, uniqueBackupTarget } = require("./backup");
const { overlaps } = require("./directory-guards");
const { pathsEqual } = require("./file-utils");
const { inspectDataFolder } = require("./health");
const { mapProgress, reportProgress } = require("./progress");
const { readBackupManifest, verifyBackupManifest, writeBackupManifest, databaseCounts } = require("./backup-manifest");
const { journalPath, saveRestoreJournal, clearRestoreJournal, recoverInterruptedRestore, moveEntries } = require("./restore-journal");
const { directoryBytes, ensureFreeSpace } = require("./free-space");

function backupChoices(selectedPath) {
  if (typeof selectedPath !== "string" || !selectedPath.trim()) return [];
  const folder = path.resolve(selectedPath);
  if (fs.existsSync(path.join(folder, "dev.db"))) return [{ path: folder }];
  let entries;
  try { entries = fs.readdirSync(folder, { withFileTypes: true }); } catch { return []; }
  const copies = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !/^data(?:-\d{6}(?:-\d+)?)?$/.test(entry.name)) continue;
    const directory = path.join(folder, entry.name);
    if (!fs.existsSync(path.join(directory, "dev.db"))) continue;
    try {
      const { createdAt, counts } = readBackupManifest(directory);
      if (!Number.isFinite(Date.parse(createdAt))) continue;
      copies.push({ path: directory, createdAt, cards: counts?.Card, images: counts?.CardImage });
    } catch { /* A raw recovery copy has no restorable manifest. */ }
  }
  return copies.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.path.localeCompare(a.path, "en", { numeric: true }));
}

function resolveRestoreSourcePath(selectedPath) {
  const copies = backupChoices(selectedPath);
  if (copies.length > 1) throw new Error("此目录有多份备份，请选择要使用的 data 子目录。");
  return copies[0]?.path ?? null;
}

function createRestoreService({ config, backupDataFolder, ensureDataLayout }) {
  function restoreDataFolder(selectedPath, onProgress) {
    reportProgress(onProgress, 2, "正在验证恢复来源...");
    const sourceDataDir = resolveRestoreSourcePath(selectedPath);
    if (!sourceDataDir) throw new Error("所选文件夹中未找到可恢复的 dev.db。请选择一键备份生成的日期文件夹或其中的 data 文件夹。");
    const targetDataDir = path.resolve(config.getDataDir());
    recoverInterruptedRestore(targetDataDir);
    if (overlaps(sourceDataDir, targetDataDir)) throw new Error("恢复来源和当前数据目录不能互相包含。");
    const verification = verifyBackupManifest(sourceDataDir);
    validateDatabase(path.join(sourceDataDir, "dev.db"));
    const sourceHealth = inspectDataFolder(sourceDataDir, mapProgress(onProgress, 4, 18));
    if (!sourceHealth.ok) throw new Error("所选备份未通过健康检查，已取消恢复。" + sourceHealth.issues.join(" "));
    let safetyBackupPath = null;
    if (fs.existsSync(config.getDbPath())) {
      // Do this before either safety-copy path, including raw fallback.
      if (config.validateBackupDir) config.validateBackupDir(config.getBackupDir());
      try { safetyBackupPath = backupDataFolder(mapProgress(onProgress, 20, 48)).backupPath; }
      catch { ensureFreeSpace(config.getBackupDir(), directoryBytes(targetDataDir)); const dateDir = path.join(config.getBackupDir(), dateFolderName()); fs.mkdirSync(dateDir, { recursive: true }); safetyBackupPath = uniqueBackupTarget(dateDir); fs.cpSync(targetDataDir, safetyBackupPath, { recursive: true }); reportProgress(onProgress, 48, "当前数据原始副本已保留。"); }
    }
    const parentDir = path.dirname(targetDataDir);
    const baseName = path.basename(targetDataDir);
    const suffix = `${Date.now()}-${process.pid}`;
    const stagingDir = path.join(parentDir, `.${baseName}-restore-staging-${suffix}`);
    const rollbackDir = path.join(parentDir, `.${baseName}-restore-rollback-${suffix}`);
    let journal = { suffix, staging: stagingDir, rollback: rollbackDir };
    let schema = { schemaVersion: null };
    let restoredHealth = null;
    const retainedPaths = [];
    let retainedRollbackPath = null;
    if (pathsEqual(targetDataDir, path.parse(targetDataDir).root)) throw new Error("不能将文件系统根目录作为恢复目标。");
    fs.mkdirSync(parentDir, { recursive: true });
    ensureFreeSpace(parentDir, directoryBytes(sourceDataDir));
    try {
      fs.cpSync(sourceDataDir, stagingDir, { recursive: true });
      verifyBackupManifest(stagingDir);
      if (!inspectDataFolder(stagingDir, mapProgress(onProgress, 64, 80)).ok) throw new Error("备份复制到临时目录后完整性检查失败。");
      reportProgress(onProgress, 81, "正在验证恢复数据的数据库结构...");
      schema = initializeDatabase(path.join(stagingDir, "dev.db"));
      if (!inspectDataFolder(stagingDir, mapProgress(onProgress, 82, 86)).ok) throw new Error("备份数据库结构验证后的完整性检查失败。");
      // A backup may contain requests already billed since it was made.
      const queuePath = path.join(stagingDir,"studio-queue.json");
      if (fs.existsSync(queuePath)) {
        const queue = JSON.parse(fs.readFileSync(queuePath,"utf8"));
        if (queue.jobs?.some(job=>job.state==="waiting" || job.state==="running")) {
          queue.paused = true;
          fs.writeFileSync(queuePath,JSON.stringify(queue,null,2));
        }
      }
      const report = { version: 1, restoredAt: new Date().toISOString(), verification, afterCounts: databaseCounts(stagingDir), schemaVersion: schema.schemaVersion, safetyBackupPath };
      fs.writeFileSync(path.join(stagingDir, "restore-report.json"), JSON.stringify(report, null, 2));
      writeBackupManifest(stagingDir, { purpose: "restored-library" });
      journal = saveRestoreJournal(targetDataDir, journal, "prepared");
      if (fs.existsSync(targetDataDir)) {
        reportProgress(onProgress, 84, "正在保留当前数据以便回滚...");
        try { fs.renameSync(targetDataDir, rollbackDir); }
        catch (error) {
          if (process.platform !== "win32" || !["EPERM", "EBUSY", "EACCES"].includes(error.code)) throw error;
          journal = saveRestoreJournal(targetDataDir, { ...journal, moveEntries: true }, "prepared");
          fs.mkdirSync(rollbackDir);
          moveEntries(targetDataDir, rollbackDir);
        }
      }
      journal = saveRestoreJournal(targetDataDir, journal, "original-preserved");
      try {
        reportProgress(onProgress, 88, "正在切换到恢复后的数据目录...");
        if (journal.moveEntries) moveEntries(stagingDir, targetDataDir);
        else fs.renameSync(stagingDir, targetDataDir);
        journal = saveRestoreJournal(targetDataDir, journal, "switched");
        ensureDataLayout(targetDataDir, { recover: false });
        restoredHealth = inspectDataFolder(targetDataDir, mapProgress(onProgress, 92, 99));
        if (!restoredHealth.ok) throw new Error("恢复后的数据库校验失败，正在还原原数据。");
        saveRestoreJournal(targetDataDir, journal, "verified");
      } catch (error) {
        if (!journal.moveEntries && fs.existsSync(rollbackDir)) {
          if (fs.existsSync(targetDataDir)) fs.renameSync(targetDataDir, stagingDir);
          fs.renameSync(rollbackDir, targetDataDir);
        }
        throw error;
      }
    } catch (error) {
      if (fs.existsSync(rollbackDir)) {
        // This also covers journal writes failing immediately after preserving the original.
        try { recoverInterruptedRestore(targetDataDir); }
        catch { /* Keep the journal and original directory for recovery on the next start. */ }
      }
      if (!fs.existsSync(rollbackDir)) clearRestoreJournal(targetDataDir);
      if (!fs.existsSync(rollbackDir) && fs.existsSync(stagingDir)) fs.rmSync(stagingDir, { recursive: true, force: true });
      throw error;
    }
    // The verified collection is already live. Cleanup failures must never trigger rollback.
    if (fs.existsSync(rollbackDir)) {
      try { fs.rmSync(rollbackDir, { recursive: true, force: true }); }
      catch { retainedRollbackPath = rollbackDir; retainedPaths.push(rollbackDir); }
    }
    if (journal.moveEntries) {
      try { fs.rmdirSync(stagingDir); } catch { retainedPaths.push(stagingDir); }
    }
    try { clearRestoreJournal(targetDataDir); } catch { retainedPaths.push(journalPath(targetDataDir)); }
    const result = { retainedPaths, restoredFrom: sourceDataDir, restoredTo: targetDataDir, safetyBackupPath, retainedRollbackPath, schemaVersion: schema.schemaVersion, health: restoredHealth };
    reportProgress(onProgress, 100, "数据恢复完成。");
    return result;
  }
  return { restoreDataFolder };
}

module.exports = { createRestoreService, resolveRestoreSourcePath, backupChoices };
