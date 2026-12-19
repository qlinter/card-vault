const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const sharp = require("sharp");
const { initializeDatabase } = require("../scripts/database-schema");
const { studioFilename } = require("../lib/studio-file");
const { inspectStudioHealth } = require("../electron/storage/studio-health");

test("studio health distinguishes current intact, truncated, missing and historical images", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cv-studio-health-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const database = path.join(root, "dev.db"), studio = path.join(root, "studio-images");
  initializeDatabase(database); fs.mkdirSync(studio);
  const db = new DatabaseSync(database);
  const bytes = await sharp({ create: { width: 64, height: 64, channels: 3, background: "blue" } }).png().toBuffer();
  try {
    for (const id of ["ready", "missing", "damaged", "review"]) {
      db.prepare("INSERT INTO Card(id,playerName,cardTitle,sport) VALUES(?,?,?,'Football')").run(id,id,id);
      const image = { id, path: "/media/" + id + ".png", rotation: 0 };
      db.prepare("INSERT INTO CardImage(id,cardId,path) VALUES(?,?,?)").run(id,id,image.path);
      const name = studioFilename({ id, cardTitle:id, images:[image] });
      if (id === "ready" || id === "review") fs.writeFileSync(path.join(studio, name + ".preview"), bytes);
      if (id === "ready") fs.writeFileSync(path.join(studio,name+".error"),"mismatch label");
      if (id === "ready" || id === "damaged") fs.writeFileSync(path.join(studio,name), id === "ready" ? bytes : bytes.subarray(0,55));
    }
  } finally { db.close(); }
  fs.writeFileSync(path.join(studio,"old.png"),bytes);
  fs.writeFileSync(path.join(studio,"old.png.preview"),bytes);
  fs.writeFileSync(path.join(studio,"old.png.crop.json"),"{}");
  fs.mkdirSync(path.join(studio, "folder.png"));
  fs.writeFileSync(path.join(root,"studio-queue.json"),JSON.stringify({jobs:[{id:"removed",version:"old.png"}]}));
  const result = await inspectStudioHealth(root);
  assert.equal(result.ready,1);
  assert.deepEqual(result.failures.map(c=>c.id),["ready"]);
  assert.deepEqual(result.stale.map(c=>c.id),["removed"]);
  assert.deepEqual(result.missing.map(c => c.id),["missing"]);
  assert.deepEqual(result.review.map(c => c.id),["ready","review"]);
  assert.deepEqual(result.damaged.map(c => c.id),["damaged"]);
  assert.deepEqual(result.historical,["old.png"]);
  assert.deepEqual(result.historicalPreviews, ["old.png.preview"]);
  assert.deepEqual(result.historicalCrops, ["old.png.crop.json"]);
  const { knownDamage, inspectStudioImage } = require("../lib/studio-integrity");
  const known = await knownDamage(root);
  assert.equal(known.size, 1);
  const broken = path.join(studio, [...known][0].split(":")[0]);
  assert.equal((await inspectStudioImage(broken, "quick", known)).valid, false);
  fs.writeFileSync(broken, bytes);
  assert.equal((await inspectStudioImage(broken, "quick", known)).valid, true);
  fs.writeFileSync(broken, bytes.subarray(0,55));
  assert.deepEqual(fs.readFileSync(path.join(studio,"old.png")),bytes);
  const review=studioFilename({id:"review",images:[{id:"review",path:"/media/review.png",rotation:0}]});
  fs.writeFileSync(path.join(studio,review+".preview"),bytes.subarray(0,55));
  const damagedPreview=await inspectStudioHealth(root);
  assert.deepEqual(damagedPreview.damaged.map(card=>card.id),["damaged","review"]);
});
