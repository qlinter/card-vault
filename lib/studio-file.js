const { createHash } = require("node:crypto");
function studioFilename(card, exists) {
  const front = card.images[0];
  if (!front) return null;
  // v1.7 embedded a size flag in the digest. Resolve either legacy name without
  // inferring physical size from a title, card id, grading or current style.
  function name(flag) {
    return createHash("sha256").update(JSON.stringify([card.id, front.id, front.path, front.rotation, flag])).digest("hex") + ".png";
  }
  const regular = name(false);
  if (!exists) return regular;
  if (exists(regular)) return regular;
  const legacy = name(true);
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

module.exports = { studioFilename, studioFiles, studioFileStatus };
