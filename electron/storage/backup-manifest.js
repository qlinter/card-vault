const { createHash } = require("node:crypto");
const { sha256File } = require("../../lib/file-hash");
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const manifestName = "backup-manifest.json";
function backupFiles(root, relative = "") {
  return fs.readdirSync(path.join(root, relative), { withFileTypes: true }).flatMap(entry => {
    const name = path.join(relative, entry.name);
    if (entry.isSymbolicLink()) throw new Error("备份包含符号链接，已取消。");
    if (entry.isDirectory()) return backupFiles(root, name);
    return name === manifestName ? [] : [name.replaceAll(path.sep, "/")];
  }).sort();
}
function databaseCounts(root) {
  const db = new DatabaseSync(path.join(root, "dev.db"), { readOnly: true });
  try { return Object.fromEntries(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map(({ name }) => [name, Number(db.prepare(`SELECT COUNT(*) AS n FROM "${name.replaceAll('"', '""')}"`).get().n)])); }
  finally { db.close(); }
}
function writeBackupManifest(root, metadata = {}) {
  const manifest = { purpose: "backup", ...metadata, version: 1, appVersion: require("../../package.json").version, createdAt: new Date().toISOString(), counts: databaseCounts(root), files: backupFiles(root).map(name => ({ name, bytes: fs.statSync(path.join(root, name)).size, sha256: sha256File(path.join(root, name)) })) };
  fs.writeFileSync(path.join(root, manifestName), JSON.stringify(manifest, null, 2));
  return manifest;
}
function readBackupManifest(root) {
  const manifestPath = path.join(root, manifestName);
  if (!fs.existsSync(manifestPath)) throw new Error("缺少 backup-manifest.json，仅支持当前格式的完整备份。");
  const stat = fs.lstatSync(manifestPath);
  if (!stat.isFile()) throw new Error("备份清单无效。");
  if (stat.size > 50 * 1024 * 1024) throw new Error("备份清单过大。");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (manifest.version !== 1 || !Array.isArray(manifest.files)) throw new Error("备份清单无效。");
  return manifest;
}

function checkBackupFiles(root) {
  const manifest = readBackupManifest(root);
  const actual = new Set(backupFiles(root));
  if (actual.size !== manifest.files.length) throw new Error("备份文件数量与清单不一致。");
  for (const file of manifest.files) {
    // Requiring each path exactly once also prevents access outside the selected backup.
    if (!file || !actual.delete(file.name) || !/^[0-9a-f]{64}$/.test(file.sha256) ||
        fs.statSync(path.join(root, file.name)).size !== file.bytes) {
      throw new Error(`备份文件校验失败：${file?.name ?? ""}`);
    }
  }
  return manifest;
}

function verifyBackupManifest(root) {
  const manifest = checkBackupFiles(root);
  for (const file of manifest.files) {
    if (sha256File(path.join(root, file.name)) !== file.sha256) throw new Error(`备份文件校验失败：${file.name}`);
  }
  return verifyCounts(root, manifest);
}

// The read-only inspection accepts cancellation even while hashing a single large database.
// Actual restoration uses the synchronous verifier above during its non-interruptible switch.
async function recheckBackupManifest(root, onProgress, signal) {
  signal?.throwIfAborted();
  const manifest = checkBackupFiles(root);
  const total = manifest.files.reduce((sum, file) => sum + file.bytes, 0);
  let completed = 0, last = -1;
  for (const file of manifest.files) {
    signal?.throwIfAborted();
    const hash = createHash("sha256");
    const stream = fs.createReadStream(path.join(root, file.name), { signal, highWaterMark: 1024 * 1024 });
    for await (const chunk of stream) {
      hash.update(chunk);
      completed += chunk.length;
      const percent = Math.floor(completed * 100 / Math.max(1, total));
      if (percent !== last) onProgress?.({ percent, message: "正在核对备份清单与文件内容..." });
      last = percent;
      signal?.throwIfAborted();
    }
    if (hash.digest("hex") !== file.sha256) throw new Error(`备份文件校验失败：${file.name}`);
  }
  return verifyCounts(root, manifest);
}

function verifyCounts(root, manifest) {
  const counts = databaseCounts(root);
  if (!manifest.counts || typeof manifest.counts !== "object" || Array.isArray(manifest.counts) || Object.keys(manifest.counts).length !== Object.keys(counts).length) throw new Error("备份记录数量清单不完整。");
  for (const [table, count] of Object.entries(counts)) if (manifest.counts[table] !== count) throw new Error(`备份记录数量不一致：${table}`);
  return { verified: true, counts, createdAt: manifest.createdAt };
}
module.exports = { readBackupManifest, checkBackupFiles, recheckBackupManifest, writeBackupManifest, verifyBackupManifest, databaseCounts };
