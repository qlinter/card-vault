const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { DatabaseSync } = require("node:sqlite");
const ExcelJS = require("exceljs");
const sharp = require("sharp");
const { parseCsv } = require("../lib/tabular-data");
const { fetchTestServer: fetch, fileDatabaseUrl, findAvailablePort, initializeTestDatabase, removeTempRoot,
  startTestServer, stopServer, waitForServer } = require("./test-http-flow-utils");

async function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "card-vault-large-"));
  const data = path.join(root, "data"), database = path.join(data, "dev.db");
  const env = { ...process.env, CARD_VAULT_DATA_DIR: data, DATABASE_URL: fileDatabaseUrl(database), NODE_ENV: "production",
    CARD_VAULT_AI_CONFIG_PATH: path.join(root, "ai.json"), OPENAI_API_KEY: "", MINIMAX_API_KEY: "", DEEPSEEK_API_KEY: "" };
  const port = await findAvailablePort(3393), base = "http://127.0.0.1:" + port, output = [];
  let db, server;
  try {
    initializeTestDatabase(env);
    server = startTestServer(port,env,output);
    await waitForServer(base,output,server,"Large collection");
    db = new DatabaseSync(database);
    fs.mkdirSync(path.join(data,"uploads"), { recursive:true });
    await sharp({ create: { width: 24, height: 36, channels: 3, background: "green" } }).png().toFile(path.join(data,"uploads","front.png"));
    db.exec("INSERT INTO ShareCollection(id,title,slug) VALUES('large','Collection','large')");
    const add = db.prepare("INSERT INTO Card(id, playerName, cardTitle, sport, visibility) VALUES(?,?,?,'Soccer',?)");
    const front = db.prepare("INSERT INTO CardImage(id,cardId,path,sortOrder) VALUES(?,?,'/media/front.png',?)");
    const purchase = db.prepare("INSERT INTO CardTransaction(id,cardId,kind,amountMinor,currency,occurredAt,provenance) VALUES(?,?,'purchase',80,'CNY','2025-12-31T00:00:00.000Z','fixture')");
    const quote = db.prepare("INSERT INTO CardValuation(id,cardId,amountMinor,currency,valuedAt,source,provenance) VALUES(?,?,100,'CNY','2026-01-01T00:00:00.000Z','个人估计','fixture')");
    const addItem = db.prepare("INSERT INTO ShareCollectionItem(id,shareCollectionId,cardId,sortOrder,displayTitle) VALUES(?,'large',?,?,?)");
    const ids = [];
    async function load(route, opts) {
      const response = await fetch(base + route,opts);
      assert.equal(response.status, 200, route + " " + output.join("").slice(-500));
      return response;
    }
    const favicon = await load("/favicon.ico");
    assert.match(favicon.headers.get("content-type"), /image\/x-icon/);
    assert.deepEqual(Buffer.from(await favicon.arrayBuffer()), fs.readFileSync(path.join(__dirname,"..","build","icon.ico")));
    async function exported(format, selection, publicOnly = false) {
      const response = await load("/api/data-center", { method: "POST", headers: { Origin:base }, body: new URLSearchParams({
        action:"export", sport:"Soccer", format, publicOnly: String(publicOnly), ...(selection && { ids:JSON.stringify(selection) })
      }) });
      if (format === "csv") return parseCsv(await response.text()).rows.map(row => row[0]);
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(Buffer.from(await response.arrayBuffer()));
      const column = name => book.getWorksheet(name).getColumn(1).values.slice(2);
      if (publicOnly) assert.deepEqual(book.worksheets.map(sheet => sheet.name), ["Cards"]);
      else {
        const history = book.getWorksheet("Financial history");
        assert.deepEqual(column("Financial history"), column("Cards").flatMap(id => [id,id]));
        assert.deepEqual(history.getColumn(2).values.slice(2), column("Cards").flatMap(id => [id+"-buy",id+"-price"]));
      }
      return column("Cards");
    }
    for (const n of [999, 1000, 1001, 2250, 10000]) {
      db.exec("BEGIN");
      while (ids.length < n) {
        const i = ids.length, id = "large-" + String(i).padStart(5,"0");
        ids.push(id);
        add.run(id,"Player " + (i%11),"Fixture " + id, i%2 ? "private" : "public");
        front.run(id+"-back",id,1); front.run(id+"-front",id,0);
        purchase.run(id+"-buy",id);
        quote.run(id+"-price",id);
        if (i < 1001) addItem.run("item-"+id,id,i,"Public "+id);
      }
      db.exec("COMMIT");
      const reversed = ids.slice().reverse();
      assert.deepEqual(await exported("csv",reversed),ids);
      assert.deepEqual(await exported("xlsx",reversed),ids);
      if (n===1001 || n===2250) {
        db.exec("INSERT INTO Card(id,playerName,cardTitle,sport,visibility) VALUES('other','Outside','Omitted','Basketball','public')");
        const mixed = [...reversed,ids[0],"removed","other"];
        assert.deepEqual(await exported("xlsx",mixed,true),ids.filter((_,i)=>!(i%2)));
        assert.deepEqual(await exported("csv",mixed),ids);
        db.exec("DELETE FROM Card WHERE id='other'");
      }
      if (n === 1000) {
        assert.deepEqual(await exported("csv"), ids);
        assert.deepEqual(await exported("xlsx"), ids);
        const revision = String(db.prepare("SELECT revision FROM DataRevision WHERE id=1").get().revision);
        const readPhotos = (input, scope = { group: "Player 0" }, version = revision) => fetch(base + "/api/studio/group-cards", {
          method: "POST", headers: { Origin: base, "Content-Type": "application/json" },
          body: JSON.stringify({ input, scope, revision: version })
        });
        assert.equal((await readPhotos([ids[0]])).status, 200);
        assert.equal((await readPhotos([ids[1]])).status, 409, "out-of-scope card");
        assert.equal((await readPhotos([ids[0]], {}, "stale")).status, 409);
        assert.equal((await readPhotos([ids[0], ids[0]])).status, 400);
        assert.equal((await readPhotos([ids[0]], [])).status, 400);
        assert.equal((await readPhotos("x".repeat(65537))).status, 413);
      }
      if (n<=1001 || n===10000) {
        if (n===1001) {
          const page = await (await load("/shares/large/export")).text();
          assert.ok(page.includes("1001") && page.includes("500") && !page.includes("__next_error__"));
          const html = await (await load("/shares/large/preview")).text();
          assert.ok(!html.includes("__next_error__") && !html.includes("data-dgst=")
            && ids.every(id => html.includes("Public "+id)),"Saved gallery lost selected cards: " + output.join("").slice(-350));
        }
        const status = await (await load("/api/studio")).json();
        assert.deepEqual(status.pending, ids);
        const batch = await (await load("/api/studio?batch=1")).json();
        assert.deepEqual(batch.cards.map(card=>card.id), ids);
        assert.equal(batch.revision,status.revision);
        const revision = String(db.prepare("SELECT revision FROM DataRevision WHERE id=1").get().revision);
        const catalog = (input, version = revision) => fetch(base + "/api/share-catalog", {
          method: "POST", headers: { Origin: base, "Content-Type": "application/json" },
          body: JSON.stringify({ input, revision: version })
        });
        for (const route of ["/shares/new","/shares/large/edit"]) {
          const html = await (await load(route)).text();
          assert.ok(!html.includes("__next_error__") && !html.includes("data-dgst="), route);
          if (route === "/shares/new") {
            assert.ok(!html.includes("Fixture large-") && !html.includes(ids.at(-1)), "new shares must not embed the directory");
            assert.ok(Buffer.byteLength(html) < 180000, "the collapsed selector must stay bounded");
          } else {
            assert.ok(html.includes("Fixture " + ids[Math.min(n,1001) - 1]), "selected cards beyond 999 must load");
            if (n > 1001) assert.ok(!html.includes("Fixture " + ids.at(-1)), "unselected cards must stay off the edit page");
          }
        }
        const directory = await (await catalog("")).json();
        assert.equal(directory.length, 1);
        assert.equal(directory[0].sport, "Soccer");
        assert.deepEqual([...directory[0].ids].sort(), ids);
        const tail = ids.at(-1);
        assert.deepEqual(await (await catalog("Fixture " + tail)).json(), [{ sport: "Soccer", ids: [tail] }]);
        const ordered = reversed.slice(0, 48);
        const batchResponse = await catalog(ordered);
        assert.match(batchResponse.headers.get("cache-control"), /no-store/);
        const batchCards = await batchResponse.json();
        assert.deepEqual(batchCards.map(card => card.id), ordered);
        assert.equal(batchCards[0].cardTitle, "Fixture " + tail);
        assert.equal(batchCards[0].imagePath, "/media/front.png");
        for (const key of ["notes", "tags", "transactions", "valuations", "purchasePrice"]) assert.ok(!(key in batchCards[0]));
        if (n === 1000) {
          for (const invalid of [[], [tail, tail], ids.slice(0,49), [false], "x".repeat(501), { ids: [tail] }]) {
            assert.equal((await catalog(invalid)).status, 400);
          }
          assert.equal((await catalog([tail], "stale")).status, 409);
          assert.equal((await catalog("", "stale")).status, 409);
          assert.equal((await catalog(["missing"])).status, 409);
          assert.equal((await catalog("x".repeat(65537))).status, 413);
        }
      }
      console.log("Large collection checked", n);
    }

    // The end of a long subject or parallel may be the only difference between two cards.
    const prefix = "收藏系列".repeat(40);
    const longCard = db.prepare("INSERT INTO Card(id,playerName,cardTitle,sport,parallel) VALUES(?,?,?,'Soccer',?)");
    longCard.run("long-one", prefix + "甲", "First long group", prefix + "金");
    longCard.run("long-two", prefix, "Second long group", prefix + "银");
    for (const filter of [{ group: prefix + "甲" }, { q: prefix + "金" }]) {
      const query = "?" + new URLSearchParams(filter);
      const wall = await (await load("/showcase" + query)).text();
      assert.ok(wall.includes("First long group") && !wall.includes("Second long group"));
      assert.deepEqual((await (await load("/api/immersive" + query)).json()).ids, ["long-one"]);
    }
  } finally {
    db?.close();
    stopServer(server);
    await removeTempRoot(root);
  }
}
main().catch(error => {console.error(error); process.exitCode=1;});
