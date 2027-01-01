const fs = require("node:fs");
const path = require("node:path");
const { resolveDbPath, resolveShareBackgroundsDir, resolveShareCoversDir, resolveThumbnailsDir, resolveUploadsDir } = require("../../lib/storage-paths-core.js");
const { isSubPath, loadJson, pathsEqual, saveJson } = require("./file-utils");
const { physicalPath, overlaps, rejectBackupCopy } = require("./directory-guards");
const { ensureDataLayout: prepareLayout } = require("./layout");

function createStorageConfig({ appDataRoot, projectRoot }) {
  const defaultDirectory = path.join(appDataRoot, "data");
  const storageConfigPath = path.join(appDataRoot, "storage-config.json");
  const lastPathsPath = path.join(appDataRoot, "storage-paths.last-good.json");
  const loadStorageConfig = () => {
    try {
      const current = loadJson(storageConfigPath);
      if (current === null && !fs.existsSync(storageConfigPath) && !fs.existsSync(lastPathsPath)) return {};
      if (!current || typeof current !== "object" || Array.isArray(current) ||
          ["dataDir", "backupDir"].some(key => key in current && (typeof current[key] !== "string" || !path.isAbsolute(current[key])))) {
        throw new Error("invalid storage config");
      }
      if (!current.dataDir && fs.existsSync(lastPathsPath)) {
        const saved = loadJson(lastPathsPath)?.dataDir;
        if (!saved || !pathsEqual(saved, defaultDirectory)) throw new Error("missing collection path");
      }
      return current;
    } catch {
      let known;
      try { known = loadJson(lastPathsPath)?.dataDir; } catch { /* Keep both files for recovery. */ }
      throw new Error("无法读取存储配置，已停止打开收藏库。请先核对并修复 " + storageConfigPath +
        (known ? "。上次收藏路径：" + known : "。"));
    }
  };
  function saveSettings(changes) {
    const current = { dataDir: defaultDirectory, ...loadStorageConfig(), ...changes };
    saveJson(storageConfigPath, current);
    // Only update the recovery hint after a successful config write. Never use it to silently switch databases.
    try { saveJson(lastPathsPath, { dataDir: current.dataDir, backupDir: current.backupDir }); }
    catch { /* The main configuration was saved. */ }
  }
  const validateDataDir = (directory, current = false) => {
    const canonical = physicalPath(directory), root = physicalPath(appDataRoot);
    if (pathsEqual(canonical, root) || isSubPath(canonical, root)) throw new Error("收藏目录不能包含应用配置目录，请选择独立的数据文件夹，以免备份或恢复改动账户。");
    rejectBackupCopy(canonical, current);
    // Legacy settings may use the drive root for backups. Keep the current
    // library readable so its owner can select a new, disjoint backup folder.
    if (!current && overlaps(canonical, getBackupDir())) throw new Error("收藏目录与备份目录不能相同或互相包含，请选择独立的工作目录。");
    return directory;
  };
  const getDataDir = () => validateDataDir(loadStorageConfig().dataDir || defaultDirectory, true);
  const getBackupDir = () => loadStorageConfig().backupDir || path.join(appDataRoot, "backups");
  const getUploadsDir = () => resolveUploadsDir(projectRoot, { CARD_VAULT_DATA_DIR: getDataDir() });
  const getThumbnailsDir = () => resolveThumbnailsDir(projectRoot, { CARD_VAULT_DATA_DIR: getDataDir() });
  const getShareCoversDir = () => resolveShareCoversDir(projectRoot, { CARD_VAULT_DATA_DIR: getDataDir() });
  const getShareBackgroundsDir = () => resolveShareBackgroundsDir(projectRoot, { CARD_VAULT_DATA_DIR: getDataDir() });
  const getDbPath = () => resolveDbPath(projectRoot, { CARD_VAULT_DATA_DIR: getDataDir(), CARD_VAULT_DB_PATH: process.env.CARD_VAULT_DB_PATH });
  function ensureDataLayout(directory, options) {
    // Only new default profiles are initialized without an existing database.
    // Give the restore journal a chance to recover a temporarily missing database first.
    const active = pathsEqual(directory, getDataDir());
    if (!active) validateDataDir(directory);
    const selected = !pathsEqual(directory, defaultDirectory) && active;
    return prepareLayout(directory, selected ? { ...options, requiredDatabase: getDbPath() } : options);
  }
  const getEnv = () => ({ CARD_VAULT_DATA_DIR: getDataDir(), CARD_VAULT_DB_PATH: getDbPath(), CARD_VAULT_STORAGE_CONFIG_PATH: storageConfigPath });
  const saveStorageConfig = dataDir => saveSettings({ dataDir: validateDataDir(dataDir) });
  const saveBackupConfig = backupDir => { validateBackupDir(backupDir); saveSettings({ backupDir }); };
  const saveBackupResult = lastBackup => saveSettings({ lastBackup });
  const validateBackupDir = (backupDir) => {
    const dataDir = path.resolve(getDataDir());
    const resolvedBackupDir = path.resolve(backupDir);
    if (overlaps(dataDir, resolvedBackupDir)) throw new Error("收藏目录与备份目录不能相同或互相包含，请选择独立的备份目录。");
    rejectBackupCopy(resolvedBackupDir);
  };
  return { storageConfigPath, loadStorageConfig, getDataDir, getBackupDir, getUploadsDir, getThumbnailsDir, getShareCoversDir, getShareBackgroundsDir, getDbPath, getEnv, saveStorageConfig, saveBackupConfig, saveBackupResult, validateDataDir, validateBackupDir, ensureDataLayout };
}

module.exports = { createStorageConfig };
