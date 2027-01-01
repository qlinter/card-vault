const fs = require("node:fs");
const path = require("node:path");
const { isSubPath, pathsEqual, loadJson } = require("./file-utils");
const { readBackupManifest } = require("./backup-manifest");

// Resolve directory junctions even if the selected child has not been created.
function physicalPath(directory) {
  let current = path.resolve(directory);
  const tail = [];
  for (;;) {
    try { return path.join(fs.realpathSync.native(current), ...tail); }
    catch (error) {
      if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
      const parent = path.dirname(current);
      if (parent === current) return path.resolve(directory);
      tail.unshift(path.basename(current));
      current = parent;
    }
  }
}
function overlaps(left, right) {
  const a = physicalPath(left), b = physicalPath(right);
  return pathsEqual(a, b) || isSubPath(a, b) || isSubPath(b, a);
}

function isRestoredLibrary(directory, allowLegacy) {
  try {
    const report = loadJson(path.join(directory, "restore-report.json"));
    if (report?.version !== 1 || !report.verification?.verified || !Number.isFinite(Date.parse(report.restoredAt))) return false;
    const { purpose } = readBackupManifest(directory);
    // A later backup can also contain restore-report.json. Trust a pre-1.8.3
    // report only for the already configured working copy with its live cache.
    return purpose === "restored-library" || (purpose === undefined && allowLegacy &&
      fs.statSync(path.join(directory, "thumbnails"), { throwIfNoEntry: false })?.isDirectory());
  } catch { return false; }
}

function rejectBackupCopy(directory, allowLegacy = false) {
  const target = physicalPath(directory);
  for (let current = target; ; current = path.dirname(current)) {
    if (fs.existsSync(path.join(current, "backup-manifest.json")) &&
        !(pathsEqual(target, current) && isRestoredLibrary(current, allowLegacy))) {
      throw new Error("这是备份副本，不能直接作为工作目录。请在「备份与数据」中使用「从备份恢复」。");
    }
    if (path.dirname(current) === current) break;
  }
}

module.exports = { physicalPath, overlaps, rejectBackupCopy };
