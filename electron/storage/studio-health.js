const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const sharp = require("sharp");
const { studioFilename, studioFiles, studioFileStatus } = require("../../lib/studio-file");

async function inspectStudioHealth(dataDir) {
  const db = new DatabaseSync(path.join(dataDir, "dev.db"), { readOnly: true });
  let cards;
  try {
    cards = db.prepare(`SELECT c.id, c.cardTitle, i.id AS imageId, i.path, i.rotation FROM Card c
      JOIN CardImage i ON i.id = (SELECT id FROM CardImage WHERE cardId = c.id ORDER BY sortOrder,createdAt,id LIMIT 1)
      ORDER BY c.cardTitle,c.id`).all();
  } finally { db.close(); }
  const directory = path.join(dataDir, "studio-images");
  const files = await studioFiles(directory);
  const result = { ready: 0, missing: [], review: [], damaged: [], historical: [] };
  for (const card of cards) {
    const name = studioFilename({ ...card, images: [{ id: card.imageId, path: card.path, rotation: card.rotation }] });
    const item = { id: card.id, title: card.cardTitle };
    const status = studioFileStatus(files, name);
    if (status !== "ready") { result[status].push(item); continue; }
    files.delete(name);
    try {
      const image = sharp(path.join(directory, name), { failOn: "warning" });
      if ((await image.metadata()).format !== "png") throw new Error("Expected PNG");
      await image.stats();
      result.ready++;
    } catch { result.damaged.push(item); }
  }
  result.historical = [...files].filter(name => name.endsWith(".png")).sort();
  return result;
}
module.exports = { inspectStudioHealth };
