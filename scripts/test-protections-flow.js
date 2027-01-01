// Cross-boundary regressions. All cards, media, provider traffic and backup
// locations belong to the temporary profile created here.
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const http = require("node:http");
const { DatabaseSync } = require("node:sqlite");
const { once } = require("node:events");
const assert = require("node:assert/strict");
const root = process.env.CARD_VAULT_TEST_APP_ROOT ? path.resolve(process.env.CARD_VAULT_TEST_APP_ROOT) : path.resolve(__dirname, "..");
const project = name => require(path.join(root, name));
assert.equal(project("package.json").name, "card-vault");
assert.ok(fs.existsSync(path.join(root, ".next/BUILD_ID")), "Build Card Vault in this directory before running.");
const sharp = require("sharp");
const JSZip = require("jszip");
const ExcelJS = require("exceljs");
delete process.env.CARD_VAULT_DB_PATH;
const flow = require("./test-http-flow-utils");
const { createStorageManager } = project("electron/storage.js");
const { verifyBackupManifest } = project("electron/storage/backup-manifest.js");

async function main() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "card-vault-protections-"));
  const data = path.join(temp,"data");
  const file = path.join(data,"dev.db");
  const storage = createStorageManager({appDataRoot:temp, projectRoot:root});
  const output = [], messages = [];
  let server, db;
  const model = http.createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const payload = JSON.parse(Buffer.concat(chunks).toString());
    messages.push(JSON.stringify(payload.messages));
    const content = JSON.stringify({ fields: {playerName:"Fixture"+messages.length, cardTitle:"Example"},
      confidence: {playerName:"high", cardTitle:"high"} });
    setTimeout(() => {
      response.writeHead(200,{"content-type":"application/json"});
      response.end(JSON.stringify({choices:[{message:{content}}]}));
    }, 160);
  });
  try {
    const stubPort = await flow.listenTestServer(model);
    const port = await flow.findAvailablePort();
    const base = "http://127.0.0.1:"+port;
    const env = {
      ...process.env, NEXT_TELEMETRY_DISABLED:"1", NODE_ENV:"production",
      CARD_VAULT_DATA_DIR:data, CARD_VAULT_DB_PATH:file, DATABASE_URL:flow.fileDatabaseUrl(file),
      CARD_VAULT_STORAGE_CONFIG_PATH:path.join(temp,"storage-config.json"),
      CARD_VAULT_AI_CONFIG_PATH:path.join(temp,"ai.json"),
      CARD_VAULT_AI_PROVIDER:"openai", CARD_VAULT_AI_PROXY_JSON:'{"mode":"direct"}',
      CARD_VAULT_SESSION_TOKEN:"", CARD_VAULT_ALLOWED_ORIGIN:base,
      OPENAI_API_ENDPOINT:"http://127.0.0.1:"+stubPort+"/v1/chat/completions",
      OPENAI_MODEL:"fixture", OPENAI_API_KEY:"fixture", MINIMAX_API_KEY:"", DEEPSEEK_API_KEY:""
    };
    storage.ensureDataLayout(data);
    flow.initializeTestDatabase(env);
    server = flow.startTestServer(port,env,output);
    await flow.waitForServer(base,output,server,"Review");
    db = new DatabaseSync(file);
    const post = async (body, route="/api/data-center") => {
      const response = await fetch(base+route,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const value = await response.json();
      assert.equal(response.status,200,JSON.stringify(value).slice(0,240));
      return value;
    };
    const preview = (objects, policy="separate") => {
      const headers=Object.keys(objects[0]);
      return post({action:"preview",policy,headers,mapping:Object.fromEntries(headers.map(k=>[k,k])),
        rows:objects.map(row=>headers.map(k=>row[k]))});
    };
    const apply = async (job, action = "apply") => {
      let state, cursor;
      do {
        state=await post({id:job.id, action, cursor, reviewId:job.reviewId});
        cursor=state.nextCursor ?? undefined;
      } while (cursor !== undefined);
      return state;
    };
    const sample = {playerName:"TestSubject",cardTitle:"TestTitle",sport:"Soccer",purchaseDate:"2026-01-02"};
    const testCard = await apply(await preview([{...sample, visibility:"private",certNumber:"CertExample",
      tags:"TagExample", notes:"PrivateCardNote", historyCurrency:"USD",purchasePrice:"40.12",
      currentValue:"42.19",valuationDate:"2026-10-08",valuationSource:"Others"}]));
    const testId = testCard.rows[0].cardId;
    assert.ok(testId);
    db.exec("INSERT INTO ExchangeRate(id,effectiveDate,rateMicros,source,revision) VALUES('TestRate','2026-01-01',7000000,'RateNoteExample',1); UPDATE CardTransaction SET source='BuySourceExample',notes='TxnNoteExample'");
    const aiRoute = "/api/ai/portfolio-analysis";
    const provider = await post({ mode: "destination" }, aiRoute);
    assert.ok(provider.version);
    assert.equal((await post({ mode: "local" }, aiRoute)).local, true);
    const rejects = async (body, route = "/api/data-center") => {
      const response = await fetch(base + route, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      assert.ok(response.status >= 400 && response.status < 500, "Expected a client error: " + response.status);
      await response.text();
    };
    await rejects({ query: {} }, aiRoute);
    await rejects({ mode: "remote", destination: "old" }, aiRoute);
    assert.equal(messages.length, 0);
    const markers = ["TestSubject", "TestTitle", "RateNoteExample", "TagExample", "CertExample", "PrivateCardNote", "TxnNoteExample", "BuySourceExample", "295.33", "40.12", "42.19"];
    for (const query of [{}, { certNumber: "CertExample" }]) {
      messages.length = 0;
      const report = await post({ query, mode: "remote", destination: provider.version }, aiRoute);
      assert.equal(report.fallback, true);
      assert.equal(messages.length, 1, "A malformed reply must not start another paid analysis");
      for (const marker of markers) assert.ok(!messages.some(body => body.includes(marker)), "Unexpected marker: " + marker);
    }

    // New files must be readable by the same importer. Examples go on a
    // second sheet and leading zeroes must survive both template languages.
    for (const lang of ["zh", "en"]) {
      const res = await fetch(base + "/api/data-center?template=xlsx&lang=" + lang);
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(await res.arrayBuffer());
      assert.equal(book.worksheets.length, 2);
      const first = book.worksheets[0], title = book.worksheets[1].getRow(2);
      assert.equal(first.actualRowCount, 1);
      assert.equal(first.getCell("R2").dataValidation.type, "list");
      assert.equal(first.getCell("X2").dataValidation.type, "list");
      assert.equal(title.getCell("X").value, lang === "zh" ? "非同背" : "false");
      first.getRow(2).values = title.values;
      const upload = new FormData();
      upload.set("file", new File([await book.xlsx.writeBuffer()], "first.xlsx"));
      const table = await (await fetch(base + "/api/data-center", { method: "POST", body: upload })).json();
      assert.equal(table.rows?.length, 1, JSON.stringify(table).slice(0, 120));
      assert.equal(table.rows[0][12], "00012345");
      const keys = "playerName cardTitle sport year brand productLine parallel cardNumber serialNumber serialRange gradingCompany grade certNumber acquisitionMethod initialQuantity purchaseDate purchasePrice historyCurrency currentValue valuationDate valuationSource tags notes isJerseyMatch".split(" ");
      const mapping = Object.fromEntries(table.headers.map((h, i) => [h, keys[i]]));
      const check = await post({ ...table, mapping, policy: "skip", action: "preview" });
      assert.equal(check.rows[0].error, null);
    }
    for (const row of [{ initialQuantity: "0x10" }, { initialQuantity: "1e2" }, { purchasePrice: "￥1234.50", historyCurrency: "USD" }, { purchasePrice: "$1", historyCurrency: "CNY" }]) {
      const bad = await preview([{ ...sample, ...row }]);
      assert.equal(bad.counts.failed, 1);
      assert.equal((await apply(bad)).counts.failed, 1);
    }
    for (const source of ["个人估值", "卡淘成交", "eBay成交", "Others"]) {
      const state = await apply(await preview([{ ...sample, currentValue: "10", valuationSource: source, valuationDate: "2026-04-08" }]));
      assert.equal(state.counts.applied, 1);
      assert.equal(db.prepare("SELECT source FROM CardValuation WHERE cardId=?").get(state.rows[0].cardId).source,
        ({ "个人估值": "个人估计", "卡淘成交": "卡淘", "eBay成交": "eBay", Others: "Others" })[source]);
    }
    const flag = () => db.prepare("SELECT isJerseyMatch FROM Card WHERE id=?").get(testId).isJerseyMatch;
    assert.equal(flag(), 0);
    const marked = await apply(await preview([{id:testId,isJerseyMatch:"同背"}], "update"));
    assert.equal(marked.counts.applied, 1);
    assert.equal(flag(), 1);
    for (const fmt of ["csv", "xlsx"]) {
      const res = await fetch(base + "/api/data-center?export=" + fmt + "&isJerseyMatch=true");
      assert.ok(res.ok);
      const upload = new FormData();
      upload.set("file", new File([await res.arrayBuffer()], "filtered." + fmt));
      const table = await (await fetch(base + "/api/data-center", {method:"POST",body:upload})).json();
      assert.equal(table.rows.length, 1);
      assert.equal(table.rows[0][table.headers.indexOf("isJerseyMatch")], "true");
      assert.equal(table.rows[0][table.headers.indexOf("id")], testId);
    }
    await apply(await preview([{ id:testId, isJerseyMatch:"", team:"Team A" }], "update"));
    assert.equal(flag(),1);
    const unset = await apply(await preview([{id:testId, isJerseyMatch:"非同背"}], "update"));
    assert.equal(flag(),0);
    await apply(unset,"undo");
    assert.equal(flag(),1);
    const invalid = await preview([{...sample, isJerseyMatch:"possibly"}]);
    assert.equal(invalid.counts.failed,1);
    const sold = await apply(await preview([{ ...sample, collectionStatus: "sold", initialQuantity: "" }]));
    assert.equal(db.prepare("SELECT holdingQuantity FROM Card WHERE id=?").get(sold.rows[0].cardId).holdingQuantity, 0);
    const patch = await preview([{ id: testId, notes: "", tags: "#CLEAR" }], "update");
    assert.deepEqual(patch.rows[0].changes, { tags: ["TagExample", null] });
    db.prepare("UPDATE Card SET tags='new tag' WHERE id=?").run(testId);
    assert.equal((await apply(patch)).counts.failed, 1);
    const fresh = await post({ action: "repreview", id: patch.id });
    assert.ok(fresh.reviewId);
    await rejects({ action: "apply", id: patch.id });
    assert.equal((await apply(fresh)).counts.applied, 1);
    assert.equal(db.prepare("SELECT notes FROM Card WHERE id=?").get(testId).notes, "PrivateCardNote");

    const job = await preview(Array.from({ length: 60 }, (_, i) => ({ playerName: "Batch" + i, cardTitle: "Sample", sport: "Tennis" })));
    const first = await post({ action: "apply", id: job.id });
    assert.deepEqual(first.counts, { applied: 50, pending: 10 });
    await rejects({ action: "repreview", id: job.id, repeatCount: 60 });
    const next = await post({ action: "repreview", id: job.id });
    assert.equal(next.id, job.id);
    assert.deepEqual(next.counts, first.counts);
    assert.equal((await apply(next)).counts.applied, 60);
    await apply(next);
    const count = () => db.prepare("SELECT count(*) AS n FROM Card WHERE sport='Tennis'").get().n;
    assert.equal(count(), 60);
    const repeat = () => post({ action: "repreview", id: job.id, repeatCount: 60 });
    assert.equal((await repeat()).id, (await repeat()).id);
    assert.equal((await apply(next, "undo")).counts.undone, 60);
    assert.equal(count(), 0);
    await rejects({ action: "apply", id: job.id });
    console.log("Verified AI consent and payloads, template, financial inputs, resume, deduplication and undo.");

    const photo = await sharp({ create: { width: 2048, height: 1800, channels: 3, background: "#aa7788" } }).png({ compressionLevel: 0 }).toBuffer();
    const batch = async (n, bytes) => {
      const data = new FormData();
      data.set("pairingMode", "single");
      const source = new Blob([bytes], { type: "image/png" });
      for (let i = 0; i < n; i++) data.append("images", source, "image" + i + ".png");
      const res = await fetch(base + "/api/card-entry/queue", { method: "POST", body: data });
      assert.ok(res.status < 500);
      return res.json();
    };
    assert.ok(photo.length * 8 > 76 * 1024 * 1024 && photo.length * 8 < 100 * 1024 * 1024);
    assert.equal((await batch(8, photo)).readyCount, 8);
    assert.match((await batch(21, photo.subarray(0, 50))).error, /20/);
    assert.match((await batch(10, Buffer.alloc(10 * 1024 * 1024 + 1))).error, /100/);
    const items = db.prepare("SELECT id FROM CardEntryQueueItem WHERE status='ready' ORDER BY id").all();
    assert.equal(items.length, 8);
    const recognize = async (id, attempt) => {
      const headers = attempt == null ? {} : { "x-recognition-attempt": String(attempt) };
      const r = await fetch(base + "/api/card-entry/queue/" + id + "/recognize", { method: "POST", headers });
      await r.text();
      return r.status;
    };
    for (const { id } of items) {
      messages.length = 0;
      const pair = await Promise.all([recognize(id, 0), recognize(id, 0)]);
      assert.deepEqual(pair.sort(), [200, 409]);
      assert.equal(await recognize(id), 200);
      assert.equal(messages.length, 1, "Only the initial claimant should call the model");
    }
    const queueItemId = items[0].id;
    messages.length = 0;
    assert.deepEqual((await Promise.all([recognize(queueItemId, 1), recognize(queueItemId, 1)])).sort(), [200, 409]);
    assert.equal(messages.length, 1);
    const photoId = db.prepare("SELECT id FROM CardEntryQueueImage WHERE itemId=?").get(queueItemId).id;
    const save = name => post({ queueItemId, values: { ...sample, notes: name },
      frontChoice: "queued:" + photoId, queuedImageRotations: { [photoId]: 90 } }, "/api/card-entry/drafts");
    const a = await save("Copy A");
    const endpoint = base + "/api/card-entry/queue/" + queueItemId;
    const review = async () => (await fetch(endpoint)).json();
    const remove = async version => {
      const res = await fetch(endpoint, { method: "DELETE", headers: version ? { "x-drafts-version": version } : {} });
      await res.text();
      return res.status;
    };
    assert.equal(await remove(), 400);
    const old = await review();
    const b = await save("Copy B");
    assert.equal(await remove(old.version), 400);
    const approved = await review();
    assert.equal(approved.count, 2);
    assert.equal(await remove(approved.version), 200);
    const copies = [];
    for (const draft of [a, b]) {
      const state = JSON.parse(db.prepare("SELECT valuesJson FROM CardEntryDraft WHERE id=?").get(draft.id).valuesJson);
      assert.ok(!state.queueItemId);
      assert.equal(state.frontChoice, "new:0");
      assert.equal(state.draftImages[0].rotation, 90);
      const copy = path.join(data, "uploads", path.basename(state.draftImages[0].path));
      assert.ok(fs.existsSync(copy));
      copies.push(copy);
      assert.ok((await flow.fetchPage(base, "/cards/new?draft=" + draft.id)).includes('name="playerName"'));
    }
    assert.notEqual(copies[0], copies[1]);
    assert.equal(storage.inspectDataFolder().ok, true);
    console.log("Verified 84.5 MiB upload, caps, concurrent recognition and independent draft media.");
    // Use only public fixtures for the first export. Then remove one from the
    // selection and set that card to private before exporting the same share.
    db.exec("INSERT INTO Card(id,playerName,cardTitle,sport,visibility) VALUES ('pair','Pair','Panel','Tennis','public'),('old','PreviousSubject','Before','Tennis','public'); INSERT INTO ShareCollection(id,title,slug) VALUES('gallery','Gallery','gallery'); INSERT INTO ShareCollectionItem(id,shareCollectionId,cardId,sortOrder,displayTitle) VALUES('current','gallery','pair',1,'Panel'),('former','gallery','old',2,'PreviousTitle')");
    for(const [i,side] of ["front","back"].entries()) {
      await sharp({create:{width:320,height:480,channels:3,background:i?"#234578":"#ab4040"}}).png().toFile(path.join(data,"uploads",side+".png"));
      db.prepare("INSERT INTO CardImage(id,cardId,path,rotation,sortOrder) VALUES(?,'pair',?,0,?)").run(side,"/media/"+side+".png",i);
    }
    const photos=(await (await fetch(base+"/api/studio?id=pair")).json()).photos;
    const side=key=>({id:key,version:photos.find(i=>i.id===key).version,rotation:0,confirmed:true});
    const edit=async tone=>{
      const route="/shares/gallery/edit", form=new FormData();
      flow.appendActionFields(form,await flow.fetchPage(base,route),'<form class="share-form"');
      form.set("title","Gallery");
      form.set("cardIds","pair");
      form.set("theme","archive");
      form.set("sectionsJson",JSON.stringify([{id:"s1",title:"Section",layout:"grid",cardIds:["pair"]}]));
      form.set("albumsJson",JSON.stringify([{cardId:"pair",tone,front:side("front"),back:side("back")}]));
      const r=await fetch(base+route,{method:"POST",body:form,redirect:"manual"});
      await r.text();
      assert.equal(r.headers.get("location"),"/shares?success=updated");
    };
    const publish = async (mode, { change, includePrivate, blocked } = {}) => {
      const route = "/shares/gallery/export", form = new FormData();
      const page = await flow.fetchPage(base, route);
      flow.appendActionFields(form, page, "生成分享包");
      if (change) change();
      if (includePrivate) form.set("includePrivate", "yes");
      form.set("exportMode", mode);
      const r = await fetch(base + route, { method: "POST", body: form, redirect: "manual" });
      await r.text();
      const params = new URL(r.headers.get("location"), base).searchParams;
      if (blocked) {
        assert.ok(params.has("error") && !params.has("path"), "Expected safe export rejection");
        return;
      }
      assert.equal(params.get("success"), mode, params.get("error") || "Export did not finish");
      const folder = params.get("path");
      assert.ok(path.resolve(folder).startsWith(path.resolve(data) + path.sep));
      assert.ok(!path.resolve(params.get("diff")).startsWith(path.resolve(folder) + path.sep));
      return folder;
    };
    const modes = ["static", "drop"];
    for (const mode of modes) await publish(mode);
    await edit("ivory");
    db.exec("UPDATE Card SET visibility='private' WHERE id='old'");
    const removeShare = async (page, confirm = true) => {
      const form = new FormData();
      flow.appendActionFields(form, page, "btn btn-danger");
      if (confirm) form.set("confirmDelete", "yes");
      const r = await fetch(base + "/shares", { method: "POST", body: form, redirect: "manual" });
      await r.text();
      assert.equal(r.status, 303);
      return db.prepare("SELECT count(*) n FROM ShareCollection WHERE id='gallery'").get().n;
    };
    const previousList = await flow.fetchPage(base, "/shares");
    assert.equal(await removeShare(previousList, false), 1);
    const paths = {};
    for (const mode of modes) {
      const folder = paths[mode] = await publish(mode);
      assert.ok(!fs.existsSync(path.join(folder, "EXPORT-DIFF.md")));
      const zip = await JSZip.loadAsync(fs.readFileSync(folder + ".zip"), { checkCRC32: true });
      assert.ok(!zip.file("EXPORT-DIFF.md"));
      for (const entry of Object.values(zip.files)) {
        const content = await entry.async("nodebuffer");
        for (const marker of ["PreviousSubject", "PreviousTitle", "old.png", "front.png", "back.png"]) {
          assert.ok(!entry.name.includes(marker) && !content.includes(marker), "Found " + marker + " in " + entry.name);
        }
      }
    }
    await edit("slate");
    const updated = await publish("static");
    const bytes = folder => fs.readFileSync(path.join(folder, "assets/images/1-album.webp"));
    assert.ok(!bytes(paths.static).equals(bytes(updated)));
    const summary = JSON.parse(fs.readFileSync(path.join(updated, "publish-manifest.json"), "utf8")).diffSummary;
    assert.equal(summary.changedCards, 1);
    assert.equal(summary.sectionsChanged, false);
    // Replacing artwork at the same URL must invalidate an open export form.
    for (const [column, directory] of [["coverImagePath", "share-covers"], ["backgroundImagePath", "share-backgrounds"]]) {
      const target = path.join(data, directory, "review.png");
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(path.join(data, "uploads", "front.png"), target);
      db.prepare("UPDATE ShareCollection SET " + column + "=? WHERE id='gallery'").run("/" + directory + "/review.png");
      await publish("static", { change: () => fs.copyFileSync(path.join(data, "uploads", "back.png"), target), blocked: true });
      db.prepare("UPDATE ShareCollection SET " + column + "=NULL WHERE id='gallery'").run();
      fs.unlinkSync(target);
    }
    await publish("static", { change: () => db.exec("UPDATE Card SET visibility='private' WHERE id='pair'"), blocked: true });
    assert.ok((await flow.fetchPage(base, "/shares/gallery/export")).includes('name="includePrivate"'));
    await publish("static", { blocked: true });
    await publish("drop", { includePrivate: true });
    assert.equal(await removeShare(previousList), 1);
    assert.equal(await removeShare(await flow.fetchPage(base, "/shares")), 0);
    assert.equal(db.prepare("SELECT count(*) n FROM Card WHERE id='pair'").get().n, 1);
    db.close();
    db = null;
    const exit = once(server, "exit");
    flow.stopServer(server);
    await exit;
    server = null;
    const backup = storage.backupDataFolder().backupPath;
    assert.equal(verifyBackupManifest(backup).verified, true);
    assert.throws(() => storage.migrateTo(backup));
    assert.equal(storage.getDataDir(), data);
    assert.equal(verifyBackupManifest(backup).verified, true);
    console.log("Verified publication privacy, album changes, stale forms, explicit deletion and protected backup.");
  } finally {
    db?.close();
    await flow.stopServer(server);
    model.close();
    model.closeAllConnections();
    await flow.removeTempRoot(temp);
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
