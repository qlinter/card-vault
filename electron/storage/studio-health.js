const { readFile } = require("node:fs/promises");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { inspectStudioImage, saveDamageReport } = require("../../lib/studio-integrity");
const { studioFilename, studioFiles, studioFileStatus } = require("../../lib/studio-file");

async function inspectStudioHealth(dataDir, { cache = true, signal } = {}) {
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
  const damagedVersions = new Set();
  const versions = new Map();
  for (const card of cards) {
    signal?.throwIfAborted();
    const name = studioFilename({ ...card, images: [{ id: card.imageId, path: card.path, rotation: card.rotation }] }, item=>files.has(item));
    versions.set(card.id,name);
    const item = { id: card.id, title: card.cardTitle };
    const status = studioFileStatus(files, name);
    const preview = name + ".preview";
    files.delete(name + ".crop.json");
    if (status === "missing") result.missing.push(item);
    if (files.has(name+".error")) {
      const code = await readFile(path.join(directory,name+".error"),"utf8");
      if (!code.startsWith("uncertain ")) result.failures.push(item);
    }
    if (files.has(preview)) result.review.push(item);
    let damaged=false;
    for (const target of [name,preview]) {
      if (!files.delete(target)) continue;
      const entry = await inspectStudioImage(path.join(directory,target), "verify");
      if (!entry?.valid) {
        damaged = true;
        if (entry) damagedVersions.add(entry.version);
      } else if (target === name) result.ready++;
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
  signal?.throwIfAborted();
  if (cache) saveDamageReport(dataDir,damagedVersions);
  result.historicalPreviews = [...files].filter(name => name.endsWith(".png.preview")).sort();
  result.historicalCrops = [...files].filter(name => name.endsWith(".png.crop.json")).sort();
  result.historical = [...files].filter(name => name.endsWith(".png")).sort();
  return result;
}
module.exports = { inspectStudioHealth };
