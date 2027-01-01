const { createHash } = require("node:crypto");
// v1.7 embedded a size flag in the digest. Never infer size from a title or style.
function studioAssetName(card, legacy) {
  const front = card.images[0];
  if (!front) return null;
  return createHash("sha256").update(JSON.stringify([card.id, front.id, front.path, front.rotation, legacy])).digest("hex") + ".png";
}
function studioFilename(card, exists) {
  const regular = studioAssetName(card, false);
  if (!regular) return null;
  if (!exists) return regular;
  if (exists(regular)) return regular;
  const legacy = studioAssetName(card, true);
  return (exists(legacy) || exists(legacy + ".preview") || exists(legacy + ".checking") || exists(legacy + ".error")) ? legacy : regular;
}

// Health and inventory use the same snapshot of regular files. An empty collection
// may not have a studio directory yet. Other read failures must remain visible.
async function studioFiles(directory) {
  const { readdir } = require("node:fs/promises");
  try {
    const entries = await readdir(directory, { withFileTypes: true });
    return new Set(entries.filter(entry => entry.isFile()).map(entry => entry.name));
  } catch (error) {
    if (error.code === "ENOENT") return new Set();
    throw error;
  }
}

function studioFileStatus(files, name) {
  if (files.has(name)) return "ready";
  return files.has(name + ".preview") ? "review" : "missing";
}

module.exports = { studioAssetName, studioFilename, studioFiles, studioFileStatus };
