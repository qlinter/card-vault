import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import files from "../../lib/studio-file.js";
import { uiDatabasePath, withUiDatabase } from "./database-fixture.mjs";

export async function installStudioPhoto(id, png) {
  const card = withUiDatabase(db => ({
    ...db.prepare("SELECT id,cardTitle FROM Card WHERE id=?").get(id),
    images:db.prepare("SELECT id,path,rotation FROM CardImage WHERE cardId=? ORDER BY sortOrder,createdAt,id LIMIT 1").all(id)
  }));
  const dir = path.join(path.dirname(uiDatabasePath),"studio-images");
  await mkdir(dir,{recursive:true});
  const file = path.join(dir,files.studioFilename(card));
  await writeFile(file,png,{flag:"wx"});
  return () => Promise.all([file, file + ".crop.json"].map(target => rm(target,{force:true})));
}

// Enables the controls in the isolated UI test profile. Refine calls are intercepted by the tests.
export async function installLightingService() {
  const file = new URL("../.ui-test-runtime/ai-fixture.json",import.meta.url);
  const previous = await readFile(file).catch(error => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  await writeFile(file, JSON.stringify({ openai: { apiKey: "ui-fixture-only" } }));
  return () => previous ? writeFile(file,previous) : rm(file,{force:true});
}
