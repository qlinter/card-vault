const fs = require("node:fs");
const { mediaDirectories } = require("../../lib/storage-paths-core");
const path = require("node:path");
const { recoverInterruptedRestore } = require("./restore-journal");

function ensureDataLayout(dataDir, options = {}) {
  const recovery = options.recover === false ? null : recoverInterruptedRestore(dataDir);
  const uploadsDir = path.join(dataDir, mediaDirectories.cardImage);
  if (fs.existsSync(path.join(uploadsDir, "dev.db")) || fs.existsSync(path.join(uploadsDir, "uploads"))) {
    throw new Error("数据目录不是当前布局，未移动、转换或删除文件。请使用当前格式的完整数据目录。");
  }
  for (const directory of [...Object.values(mediaDirectories), "thumbnails"]) {
    fs.mkdirSync(path.join(dataDir, directory), { recursive: true });
  }
  return recovery;
}

module.exports = { ensureDataLayout };
