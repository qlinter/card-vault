const { createHash } = require("node:crypto");
function oversized(card) {
  return card.id === "cmniroib20006aulo4cvtlxn2" || /^2016[-–]17 Panini Immaculate Special Event Materials Manu Ginobili\s*\/\s*Tim Duncan\s*\/\s*Tony(?: Parker)?$/i.test(card.cardTitle.trim());
}
function studioFilename(card) {
  const front = card.images[0];
  if (!front) return null;
  const digest = createHash("sha256").update(JSON.stringify([card.id, front.id, front.path, front.rotation, oversized(card)])).digest("hex");
  return digest + ".png";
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

module.exports = { studioFilename, oversized, studioFiles, studioFileStatus };
