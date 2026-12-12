const { readFile } = require("node:fs/promises");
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
  const result = { ready: 0, missing: [], review: [], damaged: [], historical: [], failures: [], stale: [] };
  const versions = new Map();
  for (const card of cards) {
    const name = studioFilename({ ...card, images: [{ id: card.imageId, path: card.path, rotation: card.rotation }] }, item=>files.has(item));
    versions.set(card.id,name);
    const item = { id: card.id, title: card.cardTitle };
    const status = studioFileStatus(files, name);
    const preview = name + ".preview";
    if (status === "missing") result.missing.push(item);
    if (files.has(name+".error")) {
      const code = await readFile(path.join(directory,name+".error"),"utf8");
      if (!code.startsWith("uncertain ")) result.failures.push(item);
    }
    if (files.has(preview)) result.review.push(item);
    let damaged=false;
    for (const target of [name,preview]) {
      if (!files.delete(target)) continue;
      try {
        const image = sharp(path.join(directory, target), { failOn: "warning" });
        if ((await image.metadata()).format !== "png") throw new Error("Expected PNG");
        await image.stats();
        if (target===name) result.ready++;
      } catch { damaged=true; }
    }
    if (damaged) result.damaged.push(item);
  }
  const tasks=await readFile(path.join(dataDir,"studio-queue.json"),"utf8").catch(error=>{
    if (error.code!=="ENOENT") throw error;
    return null;
  });
  if (tasks!==null) {
    const titles=new Map(cards.map(card=>[card.id,card.cardTitle]));
    for (const job of JSON.parse(tasks).jobs) {
      if (typeof job?.id==="string" && versions.get(job.id)!==job.version)
        result.stale.push({id:job.id,title:titles.get(job.id) || ""});
    }
  }
  result.historical = [...files].filter(name => name.endsWith(".png")).sort();
  return result;
}
module.exports = { inspectStudioHealth };
