const path = require("node:path");

const dataDirectoryName = "data";
const databaseDirectoryName = "prisma";
const databaseFileName = "dev.db";
// Original media only. Thumbnails are a rebuildable cache, never a cleanup candidate.
const mediaDirectories = Object.freeze({
  cardImage: "uploads", queueSource: "entry-queue", shareCover: "share-covers", shareBackground: "share-backgrounds"
});

function valueFromEnv(env, key) {
  const value = env?.[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function projectRootPath(projectRoot = process.cwd()) {
  return path.resolve(projectRoot);
}

function resolveDataDir(projectRoot = process.cwd(), env = process.env) {
  return valueFromEnv(env, "CARD_VAULT_DATA_DIR") || path.join(projectRootPath(projectRoot), dataDirectoryName);
}

function resolveDbPath(projectRoot = process.cwd(), env = process.env) {
  const customDbPath = valueFromEnv(env, "CARD_VAULT_DB_PATH");
  if (customDbPath) return customDbPath;

  const customDataDir = valueFromEnv(env, "CARD_VAULT_DATA_DIR");
  if (customDataDir) return path.join(customDataDir, databaseFileName);

  return path.join(projectRootPath(projectRoot), databaseDirectoryName, databaseFileName);
}

function subdirectory(name) {
  return (projectRoot, env) => path.join(resolveDataDir(projectRoot, env), name);
}

const resolveUploadsDir = subdirectory(mediaDirectories.cardImage);
const resolveThumbnailsDir = subdirectory("thumbnails");
const resolveShareCoversDir = subdirectory(mediaDirectories.shareCover);
const resolveShareBackgroundsDir = subdirectory(mediaDirectories.shareBackground);
const resolveEntryQueueDir = subdirectory(mediaDirectories.queueSource);

module.exports = {
  mediaDirectories,
  resolveDataDir,
  resolveDbPath,
  resolveEntryQueueDir,
  resolveShareBackgroundsDir,
  resolveShareCoversDir,
  resolveThumbnailsDir,
  resolveUploadsDir
};
