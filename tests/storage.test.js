const storagePng = require("./fixtures/storage-png");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { DatabaseSync } = require("node:sqlite");
const { createStorageManager } = require("../electron/storage");
const { initializeDatabase, schemaVersion } = require("../scripts/database-schema");

function createTestManager(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "card-vault-storage-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const appDataRoot = path.join(root, "app-data");
  const projectRoot = path.join(root, "project");
  fs.mkdirSync(projectRoot, { recursive: true });
  return {
    root,
    appDataRoot,
    manager: createStorageManager({ appDataRoot, projectRoot, log: () => {} })
  };
}

test("backups cannot become writable libraries, including detached copies and aliases", async t => {
  const { manager, root, appDataRoot } = createTestManager(t);
  seedCardVaultData(manager, "Preserved");
  const working = manager.getDataDir();
  const { backupPath } = manager.backupDataFolder();
  const outside = path.join(root, "copied");
  fs.cpSync(backupPath, outside, { recursive: true });
  const alias = path.join(root, "alias");
  fs.symlinkSync(manager.getBackupDir(), alias, "junction");
  for (const target of [backupPath, outside, path.join(outside, "uploads"), manager.getBackupDir(), alias, path.join(alias, "pending")]) {
    assert.throws(() => manager.migrateTo(target), /备份/);
    assert.equal(manager.getDataDir(), working);
  }
  assert.throws(() => manager.chooseBackupDir(appDataRoot), /备份/);
  assert.throws(() => manager.chooseBackupDir(path.join(working,"inside")), /备份/);
  assert.throws(() => manager.chooseBackupDir(outside), /备份/);
  manager.chooseBackupDir(path.join(root,"external","backups"));
  assert.throws(() => manager.migrateTo(path.join(root,"external")), /备份/);
  assert.throws(() => manager.migrateTo(backupPath), /备份副本/);
  manager.restoreDataFolder(outside);
  const next = manager.backupDataFolder();
  const newCopy = path.join(root,"after-restore");
  fs.cpSync(next.backupPath, newCopy, { recursive: true });
  assert.throws(() => manager.migrateTo(newCopy), /备份副本/);
  manager.migrateTo(path.join(root,"moved"));
  manager.migrateTo(working);
  const db = new DatabaseSync(manager.getDbPath());
  try { db.exec("UPDATE Card SET cardTitle='New edition'"); } finally { db.close(); }
  for (const copy of [backupPath, outside, next.backupPath]) assert.equal((await manager.verifyBackup(copy)).verified, true);
  fs.writeFileSync(path.join(appDataRoot,"storage-config.json"), JSON.stringify({ dataDir: outside }));
  assert.throws(() => manager.getDataDir(), /备份副本/);
});

test("collection paths cannot contain the device account configuration", t => {
  const { root, appDataRoot, manager } = createTestManager(t);
  seedData(manager);
  fs.writeFileSync(path.join(appDataRoot, "account.json"), "protected account fixture");
  for (const selected of [appDataRoot, root]) assert.throws(() => manager.migrateTo(selected), /收藏目录不能包含应用配置目录/);
  assert.equal(fs.readFileSync(path.join(appDataRoot, "account.json"), "utf8"), "protected account fixture");
  assert.equal(manager.getDataDir(), path.join(appDataRoot, "data"));
  const backup = manager.backupDataFolder();
  fs.writeFileSync(path.join(appDataRoot, "storage-config.json"), JSON.stringify({ dataDir: appDataRoot }));
  assert.throws(() => manager.getDataDir(), /收藏目录不能包含应用配置目录/);
  assert.throws(() => manager.backupDataFolder(), /收藏目录不能包含应用配置目录/);
  assert.throws(() => manager.restoreDataFolder(backup.backupPath), /收藏目录不能包含应用配置目录/);
});

function seedData(manager) {
  manager.ensureDataLayout(manager.getDataDir());
  initializeDatabase(manager.getDbPath());
  fs.writeFileSync(path.join(manager.getUploadsDir(), "card.jpg"), "card");
  fs.writeFileSync(path.join(manager.getThumbnailsDir(), "card.jpg.home.webp"), "thumbnail-cache");
  fs.writeFileSync(path.join(manager.getShareCoversDir(), "cover.jpg"), "cover");
  fs.writeFileSync(path.join(manager.getShareBackgroundsDir(), "background.jpg"), "background");

  const db = new DatabaseSync(manager.getDbPath());
  db.exec("CREATE TABLE Sample (id INTEGER PRIMARY KEY, name TEXT NOT NULL);");
  db.prepare("INSERT INTO Sample (name) VALUES (?)").run("Card Vault");
  db.close();
}

test("unsupported media layouts are rejected without moving or deleting files", t => {
  const { manager } = createTestManager(t);
  const uploads = manager.getUploadsDir();
  fs.mkdirSync(path.join(uploads, "uploads"), { recursive: true });
  fs.writeFileSync(path.join(uploads, "dev.db"), "keep database");
  fs.writeFileSync(path.join(uploads, "uploads", "card.jpg"), "keep image");
  assert.throws(() => manager.ensureDataLayout(manager.getDataDir()), /不是当前布局/);
  assert.equal(fs.readFileSync(path.join(uploads, "dev.db"), "utf8"), "keep database");
  assert.equal(fs.readFileSync(path.join(uploads, "uploads", "card.jpg"), "utf8"), "keep image");
  assert.equal(fs.existsSync(manager.getDbPath()), false);
});

function seedCardVaultData(manager, playerName = "Card Vault Player") {
  manager.ensureDataLayout(manager.getDataDir());
  initializeDatabase(manager.getDbPath());
  fs.writeFileSync(path.join(manager.getUploadsDir(), "card.jpg"), storagePng);
  fs.writeFileSync(path.join(manager.getShareCoversDir(), "cover.jpg"), storagePng);
  fs.writeFileSync(path.join(manager.getShareBackgroundsDir(), "background.jpg"), storagePng);

  const db = new DatabaseSync(manager.getDbPath());
  db.prepare("INSERT INTO Card (id, playerName, cardTitle, sport) VALUES (?, ?, ?, ?)")
    .run("card-1", playerName, "Test Card", "Basketball");
  db.prepare("INSERT INTO CardImage (id, cardId, path) VALUES (?, ?, ?)")
    .run("image-1", "card-1", "/media/card.jpg");
  db.prepare(`
    INSERT INTO ShareCollection (id, title, slug, coverImagePath, backgroundImagePath)
    VALUES (?, ?, ?, ?, ?)
  `).run("share-1", "Test Share", "test-share", "/share-covers/cover.jpg", "/share-backgrounds/background.jpg");
  db.close();
}

test("cleanup preserves newly committed references and retains removed media", (t) => {
  const { manager } = createTestManager(t);
  seedCardVaultData(manager);
  fs.writeFileSync(path.join(manager.getUploadsDir(), "new.png"), storagePng);
  fs.writeFileSync(path.join(manager.getUploadsDir(), "unused.png"), "retained image");
  let inserted = false;
  const result = manager.cleanOrphanFiles((progress) => {
    if (inserted || progress.percent !== 30) return;
    const writer = new DatabaseSync(manager.getDbPath());
    writer.prepare("INSERT INTO CardImage (id, cardId, path) VALUES ('late', 'card-1', '/media/new.png')").run();
    writer.close();
    inserted = true;
  });
  assert.equal(inserted, true);
  assert.equal(result.health.ok, true);
  assert.equal(fs.existsSync(path.join(manager.getUploadsDir(), "new.png")), true);
  assert.deepEqual(result.deletedFiles.map((file) => path.basename(file.path)), ["unused.png"]);
  assert.equal(fs.readFileSync(path.join(result.recoveryPath, "uploads", "unused.png"), "utf8"), "retained image");
});

test("backup refuses a database/media race and removes the incomplete backup", (t) => {
  const { root, manager } = createTestManager(t);
  seedCardVaultData(manager);
  const backupRoot = path.join(root, "race-backups");
  manager.chooseBackupDir(backupRoot);
  let injected = false;
  assert.throws(() => manager.backupDataFolder((progress) => {
    if (injected || progress.percent < 62) return;
    injected = true;
    fs.writeFileSync(path.join(manager.getUploadsDir(), "late.jpg"), "late image");
    const db = new DatabaseSync(manager.getDbPath());
    try { db.prepare("INSERT INTO CardImage (id, cardId, path) VALUES (?, ?, ?)").run("late", "card-1", "/media/late.jpg"); }
    finally { db.close(); }
  }), /备份验证失败/);
  assert.equal(injected, true);
  const backupFiles = fs.readdirSync(backupRoot, { recursive: true });
  assert.equal(backupFiles.some((name) => name.endsWith("dev.db")), false);
});

test("restored studio jobs wait for confirmation without changing the source backup", t=>{
  const {root,manager}=createTestManager(t);
  seedCardVaultData(manager);
  manager.chooseBackupDir(path.join(root,"queue-backups"));
  const queue=path.join(path.dirname(manager.getDbPath()),"studio-queue.json");
  fs.writeFileSync(queue,JSON.stringify({paused:false,jobs:[{state:"waiting"}]}));
  const backup=manager.backupDataFolder();
  manager.restoreDataFolder(backup.backupPath);
  assert.equal(JSON.parse(fs.readFileSync(queue,"utf8")).paused,true);
  assert.equal(JSON.parse(fs.readFileSync(path.join(backup.backupPath,"studio-queue.json"),"utf8")).paused,false);
});

test("backup and restore preserve mixed payments and manual rate revisions", (t) => {
  const { root, manager } = createTestManager(t);
  seedCardVaultData(manager);
  manager.chooseBackupDir(path.join(root, "finance-backups"));
  const db = new DatabaseSync(manager.getDbPath());
  db.prepare("INSERT INTO FinancialSettings (id, reportingCurrency) VALUES ('default', 'USD')").run();
  db.prepare("INSERT INTO ExchangeRate (id, effectiveDate, rateMicros, source, revision) VALUES ('fx', '2026-01-01', 7123456, 'Manual', 2)").run();
  db.prepare("INSERT INTO CardTransaction (id, cardId, kind, amountMinor, currency, quantity, occurredAt, provenance, paymentsJson, amountKnown) VALUES ('mixed', 'card-1', 'purchase', 10000, 'USD', 2, '2026-01-01', 'manual', ?, 0)").run('[{"currency":"CNY","amountMinor":"5000"}]');
  db.close();
  const backup = manager.backupDataFolder();
  manager.restoreDataFolder(backup.backupPath);
  const restored = new DatabaseSync(manager.getDbPath(), { readOnly: true });
  try {
    assert.equal(restored.prepare("SELECT reportingCurrency FROM FinancialSettings").get().reportingCurrency, "USD");
    assert.equal(restored.prepare("SELECT rateMicros FROM ExchangeRate").get().rateMicros, 7123456);
    assert.equal(restored.prepare("SELECT amountKnown FROM CardTransaction WHERE id='mixed'").get().amountKnown, 0);
    assert.equal(JSON.parse(restored.prepare("SELECT paymentsJson FROM CardTransaction WHERE id='mixed'").get().paymentsJson)[0].amountMinor, "5000");
  } finally { restored.close(); }
});

test("storage migration includes share backgrounds", (t) => {
  const { root, manager } = createTestManager(t);
  seedData(manager);
  const schemaBackupsDir = path.join(manager.getDataDir(), "schema-backups");
  fs.mkdirSync(schemaBackupsDir, { recursive: true });
  fs.writeFileSync(path.join(schemaBackupsDir, "before-migration.db"), "snapshot");

  const sourceUploadsDir = manager.getUploadsDir();
  const targetDir = path.join(root, "migrated-data");
  manager.migrateTo(targetDir);

  assert.equal(fs.readFileSync(path.join(targetDir, "uploads", "card.jpg"), "utf8"), "card");
  assert.equal(fs.existsSync(path.join(targetDir, "thumbnails")), false);
  assert.equal(fs.readFileSync(path.join(targetDir, "share-covers", "cover.jpg"), "utf8"), "cover");
  assert.equal(fs.readFileSync(path.join(targetDir, "share-backgrounds", "background.jpg"), "utf8"), "background");
  assert.equal(fs.readFileSync(path.join(targetDir, "schema-backups", "before-migration.db"), "utf8"), "snapshot");
  assert.equal(fs.existsSync(path.join(targetDir, "dev.db")), true);
  assert.equal(fs.existsSync(path.join(sourceUploadsDir, "card.jpg")), true);
});

test("storage migration snapshots committed WAL data while the source database is open", (t) => {
  const { root, manager } = createTestManager(t);
  seedCardVaultData(manager, "Original Player");
  const sourceDbPath = manager.getDbPath();
  const sourceDb = new DatabaseSync(sourceDbPath);
  sourceDb.exec("PRAGMA journal_mode = WAL;");
  sourceDb.exec("PRAGMA wal_autocheckpoint = 0;");
  sourceDb.prepare("INSERT INTO Card (id, playerName, cardTitle, sport) VALUES (?, ?, ?, ?)")
    .run("card-wal", "WAL Player", "Committed in WAL", "Basketball");
  assert.equal(fs.existsSync(`${sourceDbPath}-wal`), true);

  const targetDir = path.join(root, "wal-migrated-data");
  let result;
  try {
    result = manager.migrateTo(targetDir);
  } finally {
    sourceDb.close();
  }
  const migratedDb = new DatabaseSync(path.join(targetDir, "dev.db"), { readOnly: true });
  const migrated = migratedDb.prepare("SELECT playerName FROM Card WHERE id = ?").get("card-wal");
  migratedDb.close();

  assert.equal(result.health.integrity, "ok");
  assert.equal(migrated.playerName, "WAL Player");
  assert.equal(fs.existsSync(sourceDbPath), true);
});

test("storage migration rejects a non-empty unrelated destination", (t) => {
  const { root, manager } = createTestManager(t);
  seedData(manager);
  const originalPath = manager.getDataDir();
  const targetDir = path.join(root, "unrelated-files");
  fs.mkdirSync(targetDir, { recursive: true });
  fs.writeFileSync(path.join(targetDir, "keep.txt"), "keep");

  assert.throws(() => manager.migrateTo(targetDir), /不是空文件夹/);
  assert.equal(manager.getDataDir(), originalPath);
  assert.equal(fs.readFileSync(path.join(targetDir, "keep.txt"), "utf8"), "keep");
});

test("switching to existing storage preserves its database and media", (t) => {
  const { root, manager } = createTestManager(t);
  seedData(manager);

  const sourceUploadsDir = manager.getUploadsDir();
  const targetDir = path.join(root, "existing-data");
  const targetUploadsDir = path.join(targetDir, "uploads");
  fs.mkdirSync(targetUploadsDir, { recursive: true });
  fs.writeFileSync(path.join(targetUploadsDir, "existing.jpg"), "existing");

  initializeDatabase(path.join(targetDir, "dev.db"));
  const targetDb = new DatabaseSync(path.join(targetDir, "dev.db"));
  targetDb.exec("CREATE TABLE Sample (id INTEGER PRIMARY KEY, name TEXT NOT NULL);");
  targetDb.prepare("INSERT INTO Sample (name) VALUES (?)").run("Existing collection");
  targetDb.close();

  const result = manager.migrateTo(targetDir);
  const reopenedTargetDb = new DatabaseSync(path.join(targetDir, "dev.db"), { readOnly: true });
  const row = reopenedTargetDb.prepare("SELECT name FROM Sample").get();
  reopenedTargetDb.close();

  assert.equal(result.usedExistingData, true);
  assert.equal(row.name, "Existing collection");
  assert.equal(fs.readFileSync(path.join(targetUploadsDir, "existing.jpg"), "utf8"), "existing");
  assert.equal(fs.existsSync(path.join(targetUploadsDir, "card.jpg")), false);
  assert.equal(fs.existsSync(path.join(sourceUploadsDir, "card.jpg")), true);
});


test("backup creates an integrity-checked SQLite snapshot and copies media", (t) => {
  const { root, manager } = createTestManager(t);
  seedData(manager);

  manager.chooseBackupDir(path.join(root, "backups"));
  const result = manager.backupDataFolder();
  const backupDb = new DatabaseSync(path.join(result.backupPath, "dev.db"), { readOnly: true });
  const row = backupDb.prepare("SELECT name FROM Sample").get();
  backupDb.close();

  assert.equal(row.name, "Card Vault");
  assert.equal(
    fs.readFileSync(path.join(result.backupPath, "share-backgrounds", "background.jpg"), "utf8"),
    "background"
  );
  assert.equal(fs.existsSync(path.join(result.backupPath, "thumbnails")), false);
});

test("data health reports missing references and unreferenced media", (t) => {
  const { manager } = createTestManager(t);
  seedCardVaultData(manager);
  fs.writeFileSync(path.join(manager.getUploadsDir(), "orphan.jpg"), "orphan");

  const healthy = manager.inspectDataFolder();
  assert.equal(healthy.integrity, "ok");
  assert.equal(healthy.counts.cards, 1);
  assert.equal(healthy.missingFiles.length, 0);
  assert.equal(healthy.orphanFiles.some((file) => file.path === path.join("uploads", "orphan.jpg")), true);

  fs.rmSync(path.join(manager.getUploadsDir(), "card.jpg"));
  const unhealthy = manager.inspectDataFolder();
  assert.equal(unhealthy.ok, false);
  assert.equal(unhealthy.missingFiles.length, 1);
});

test("health checks distinguish drafts from card uploads and share assets with identical filenames", t => {
  const { manager } = createTestManager(t);
  seedCardVaultData(manager);
  const db = new DatabaseSync(manager.getDbPath());
  try {
    db.prepare("INSERT INTO CardEntryDraft(id, valuesJson) VALUES('draft', ?)").run(JSON.stringify({
      draftImages: [{ path: "/media/draft-only.png" }, { path: "/media/draft-missing.jpg" }]
    }));
    db.prepare("UPDATE ShareCollection SET backgroundImagePath = '/share-backgrounds/cover.jpg'").run();
  } finally { db.close(); }
  fs.writeFileSync(path.join(manager.getUploadsDir(), "draft-only.png"), storagePng);
  fs.writeFileSync(path.join(manager.getUploadsDir(), "cover.jpg"), "unrelated");
  const health = manager.inspectDataFolder();
  assert.deepEqual(health.missingFiles, [
    { type: "shareBackground", path: "/share-backgrounds/cover.jpg" },
    { type: "draftImage", path: "/media/draft-missing.jpg" }
  ]);
  assert.deepEqual(health.orphanFiles, [
    { type: "cardImage", path: path.join("uploads", "cover.jpg") },
    { type: "shareBackground", path: path.join("share-backgrounds", "background.jpg") }
  ]);
  assert.equal(health.counts.shareCovers, 1);
  assert.equal(health.counts.shareBackgrounds, 1);
});

test("unsupported media paths fail health checks and block cleanup without deleting files", (t) => {
  const { manager } = createTestManager(t);
  seedCardVaultData(manager);

  for (const imagePath of ["/uploads/card.jpg", "/media/../card.jpg", "/media/..\\card.jpg"]) {
    const db = new DatabaseSync(manager.getDbPath());
    try { db.prepare("UPDATE CardImage SET path = ? WHERE id = ?").run(imagePath, "image-1"); }
    finally { db.close(); }

    const health = manager.inspectDataFolder();
    assert.equal(health.ok, false);
    assert.equal(health.missingFiles.length, 0);
    assert.match(health.issues.join(" "), /图片路径格式无效/);

    assert.throws(() => manager.cleanOrphanFiles(), /数据健康检查未通过/);
    assert.equal(fs.existsSync(path.join(manager.getUploadsDir(), "card.jpg")), true);
  }
});

test("entry queue sources and processed images remain referenced during health checks", (t) => {
  const { manager } = createTestManager(t);
  seedCardVaultData(manager);
  const queueDir = path.join(manager.getDataDir(), "entry-queue");
  const processedPath = path.join(manager.getUploadsDir(), "queue-image.webp");
  const sourcePath = path.join(queueDir, "queue-source.png");
  fs.mkdirSync(queueDir, { recursive: true });
  fs.writeFileSync(processedPath, storagePng);
  fs.writeFileSync(sourcePath, storagePng);

  const db = new DatabaseSync(manager.getDbPath());
  db.prepare("INSERT INTO CardEntryBatch (id, label, pairingMode) VALUES (?, ?, ?)")
    .run("queue-batch", "Queue Batch", "pairs");
  db.prepare("INSERT INTO CardEntryQueueItem (id, batchId, status, sortOrder, attemptCount) VALUES (?, ?, ?, ?, ?)")
    .run("queue-item", "queue-batch", "failed", 0, 1);
  db.prepare(`
    INSERT INTO CardEntryQueueImage (
      id, itemId, originalName, sourcePath, processedPath, side, sortOrder, mimeType, originalBytes, processedBytes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run("queue-image", "queue-item", "source.png", "queue-source.png", "/media/queue-image.webp", "front", 0, "image/png", 100, 80);
  db.close();

  const health = manager.inspectDataFolder();
  assert.equal(health.ok, true);
  assert.equal(health.counts.queueItems, 1);
  assert.equal(health.missingFiles.length, 0);
  assert.equal(health.orphanFiles.some((file) => file.path === path.join("uploads", "queue-image.webp")), false);
  assert.equal(health.orphanFiles.some((file) => file.path === path.join("entry-queue", "queue-source.png")), false);

  fs.rmSync(sourcePath);
  const missingSource = manager.inspectDataFolder();
  assert.equal(missingSource.ok, false);
  assert.equal(missingSource.missingFiles.some((file) => file.type === "queueSource"), true);
});

test("orphan cleanup removes only media that is not referenced by the database", (t) => {
  const { manager } = createTestManager(t);
  seedCardVaultData(manager);
  const orphanPaths = [
    path.join(manager.getUploadsDir(), "orphan-card.jpg"),
    path.join(manager.getShareCoversDir(), "orphan-cover.jpg"),
    path.join(manager.getShareBackgroundsDir(), "orphan-background.jpg"),
    path.join(manager.getDataDir(), "entry-queue", "orphan-source.png")
  ];
  for (const orphanPath of orphanPaths) {
    fs.writeFileSync(orphanPath, "orphan");
  }

  const result = manager.cleanOrphanFiles();

  assert.equal(result.deletedFiles.length, 4);
  assert.equal(result.failedFiles.length, 0);
  assert.equal(result.health.orphanFiles.length, 0);
  assert.equal(fs.existsSync(path.join(manager.getUploadsDir(), "card.jpg")), true);
  assert.equal(fs.existsSync(path.join(manager.getShareCoversDir(), "cover.jpg")), true);
  assert.equal(fs.existsSync(path.join(manager.getShareBackgroundsDir(), "background.jpg")), true);
  for (const orphanPath of orphanPaths) {
    assert.equal(fs.existsSync(orphanPath), false);
  }
});

test("orphan file reveal resolves only current files in managed media directories", (t) => {
  const { manager } = createTestManager(t);
  seedCardVaultData(manager);
  const orphanPath = path.join(manager.getUploadsDir(), "orphan.jpg");
  const relativeOrphanPath = path.join("uploads", "orphan.jpg");
  fs.writeFileSync(orphanPath, "orphan");

  assert.equal(
    manager.resolveOrphanFilePath({ type: "cardImage", path: relativeOrphanPath }),
    orphanPath
  );
  assert.equal(
    manager.resolveOrphanFilePath({ type: "cardImage", path: path.join("uploads", "card.jpg") }),
    null
  );
  assert.equal(
    manager.resolveOrphanFilePath({ type: "shareCover", path: relativeOrphanPath }),
    null
  );
  assert.equal(
    manager.resolveOrphanFilePath({ type: "cardImage", path: path.join("..", "outside.jpg") }),
    null
  );
});

test("orphan cleanup is refused when the data health check does not pass", (t) => {
  const { manager } = createTestManager(t);
  seedCardVaultData(manager);
  const orphanPath = path.join(manager.getUploadsDir(), "orphan.jpg");
  fs.writeFileSync(orphanPath, "orphan");
  fs.rmSync(path.join(manager.getUploadsDir(), "card.jpg"));

  assert.throws(() => manager.cleanOrphanFiles(), /数据健康检查未通过/);
  assert.equal(fs.existsSync(orphanPath), true);
});

test("current-version backup restores after creating a safety backup", (t) => {
  const { root, manager } = createTestManager(t);
  seedCardVaultData(manager, "Before Backup");
  const sourceDb = new DatabaseSync(manager.getDbPath());
  sourceDb.prepare(`
    INSERT INTO CardValuation (id, cardId, amountMinor, currency, valuedAt, source, provenance)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run("v1015-valuation", "card-1", 12345, "CNY", "2026-08-12", "个人估计", "manual");
  sourceDb.close();
  manager.chooseBackupDir(path.join(root, "backups"));
  const sourceBackup = manager.backupDataFolder();

  const currentDb = new DatabaseSync(manager.getDbPath());
  currentDb.prepare("UPDATE Card SET playerName = ? WHERE id = ?").run("Changed After Backup", "card-1");
  currentDb.close();

  const restored = manager.restoreDataFolder(sourceBackup.backupPath);
  const restoredDb = new DatabaseSync(manager.getDbPath(), { readOnly: true });
  const card = restoredDb.prepare("SELECT playerName FROM Card WHERE id = ?").get("card-1");
  const valuation = restoredDb.prepare("SELECT amountMinor, source FROM CardValuation WHERE id = ?").get("v1015-valuation");
  restoredDb.close();

  assert.equal(card.playerName, "Before Backup");
  assert.equal(valuation.amountMinor, 12345);
  assert.equal(valuation.source, "个人估计");
  assert.equal(restored.schemaVersion, schemaVersion);
  assert.ok(restored.safetyBackupPath);
  assert.equal(fs.existsSync(path.join(restored.safetyBackupPath, "dev.db")), true);
  assert.equal(restored.health.integrity, "ok");
});

test("backup restores management jobs, wishlist and reminder decisions with a verified restore report", (t) => {
  const { root, manager } = createTestManager(t);
  seedCardVaultData(manager, "Managed card");
  const db = new DatabaseSync(manager.getDbPath());
  db.exec(`INSERT INTO BulkJob(id,token,kind,optionsJson) VALUES('batch','token','import','{}');
    INSERT INTO BulkJobRow(id,jobId,rowNumber,inputJson,status) VALUES('row','batch',2,'{}','failed');
    INSERT INTO CollectionPlan(id,title,budgetMinor,currency) VALUES('wish','Wish',12345,'CNY');
    INSERT INTO CollectionTaskState(id,status,fingerprint) VALUES('card-1:images','dismissed','original');`);
  db.close();
  manager.chooseBackupDir(path.join(root, "backups"));
  const backup = manager.backupDataFolder();
  const changed = new DatabaseSync(manager.getDbPath()); changed.exec("DELETE FROM BulkJobRow; DELETE FROM BulkJob; DELETE FROM CollectionPlan; DELETE FROM CollectionTaskState;"); changed.close();
  manager.restoreDataFolder(backup.backupPath);
  const restored = new DatabaseSync(manager.getDbPath());
  assert.equal(restored.prepare("SELECT status FROM BulkJobRow WHERE id='row'").get().status, "failed");
  assert.equal(restored.prepare("SELECT budgetMinor FROM CollectionPlan WHERE id='wish'").get().budgetMinor, 12345);
  assert.equal(restored.prepare("SELECT status FROM CollectionTaskState").get().status, "dismissed");
  restored.close();
  const report = JSON.parse(fs.readFileSync(path.join(manager.getDataDir(), "restore-report.json"), "utf8"));
  assert.equal(report.verification.verified, true);
  assert.equal(report.afterCounts.CollectionPlan, 1);
});

test("backup and restore preserve saved portfolio views and point-in-time snapshots", (t) => {
  const { root, manager } = createTestManager(t);
  seedCardVaultData(manager, "Portfolio Backup Player");
  const sourceDb = new DatabaseSync(manager.getDbPath());
  const queryJson = JSON.stringify({ sport: "Basketball" });
  const snapshotJson = JSON.stringify({ cardCount: 1, marker: "portfolio-snapshot" });
  sourceDb.prepare("INSERT INTO PortfolioSavedView (id, name, queryJson) VALUES (?, ?, ?)")
    .run("backup-view", "篮球收藏", queryJson);
  sourceDb.prepare(`INSERT INTO PortfolioSnapshotRecord
    (id, savedViewId, name, queryJson, snapshotJson, capturedAt)
    VALUES (?, ?, ?, ?, ?, ?)`)
    .run("backup-snapshot", "backup-view", "八月快照", queryJson, snapshotJson, "2026-08-25T08:00:00.000Z");
  sourceDb.close();

  manager.chooseBackupDir(path.join(root, "backups"));
  const sourceBackup = manager.backupDataFolder();
  const changedDb = new DatabaseSync(manager.getDbPath());
  changedDb.prepare("DELETE FROM PortfolioSnapshotRecord WHERE id = ?").run("backup-snapshot");
  changedDb.prepare("DELETE FROM PortfolioSavedView WHERE id = ?").run("backup-view");
  changedDb.close();

  const restored = manager.restoreDataFolder(sourceBackup.backupPath);
  const restoredDb = new DatabaseSync(manager.getDbPath(), { readOnly: true });
  const view = restoredDb.prepare("SELECT name, queryJson FROM PortfolioSavedView WHERE id = ?").get("backup-view");
  const snapshot = restoredDb.prepare("SELECT savedViewId, name, queryJson, snapshotJson FROM PortfolioSnapshotRecord WHERE id = ?").get("backup-snapshot");
  restoredDb.close();

  assert.deepEqual({ ...view }, { name: "篮球收藏", queryJson });
  assert.deepEqual({ ...snapshot }, {
    savedViewId: "backup-view",
    name: "八月快照",
    queryJson,
    snapshotJson
  });
  assert.equal(restored.health.integrity, "ok");
});



test("date folders sort by manifest time and require an explicit choice for multiple copies", (t) => {
  const { root, manager } = createTestManager(t);
  seedCardVaultData(manager, "First Backup");
  manager.chooseBackupDir(path.join(root, "backups"));
  const firstBackup = manager.backupDataFolder();

  const currentDb = new DatabaseSync(manager.getDbPath());
  currentDb.prepare("UPDATE Card SET playerName = ? WHERE id = ?").run("Latest Backup", "card-1");
  currentDb.close();
  const latestBackup = manager.backupDataFolder();
  const now = new Date();
  fs.utimesSync(firstBackup.backupPath, new Date(now.getTime() + 10_000), new Date(now.getTime() + 10_000));
  fs.utimesSync(latestBackup.backupPath, now, now);

  const changedDb = new DatabaseSync(manager.getDbPath());
  changedDb.prepare("UPDATE Card SET playerName = ? WHERE id = ?").run("Changed After Backup", "card-1");
  changedDb.close();

  const choices = require("../electron/storage/restore").backupChoices(latestBackup.datePath);
  assert.deepEqual(choices.map(item => item.path), [latestBackup.backupPath, firstBackup.backupPath]);
  assert.equal(choices[0].cards, 1);
  assert.throws(() => manager.restoreDataFolder(latestBackup.datePath), /多份备份/);
  const restored = manager.restoreDataFolder(choices[0].path);
  const restoredDb = new DatabaseSync(manager.getDbPath(), { readOnly: true });
  const card = restoredDb.prepare("SELECT playerName FROM Card WHERE id = ?").get("card-1");
  restoredDb.close();

  assert.equal(restored.restoredFrom, latestBackup.backupPath);
  assert.equal(card.playerName, "Latest Backup");
});

test("restore rejects a backup that does not match the current database baseline", (t) => {
  const { root, manager } = createTestManager(t);
  seedCardVaultData(manager, "Current Player");
  manager.chooseBackupDir(path.join(root, "backups"));
  const oldBackup = manager.backupDataFolder();

  const backupDb = new DatabaseSync(path.join(oldBackup.backupPath, "dev.db"));
  backupDb.exec("DROP TABLE CardEntryRecognition");
  backupDb.close();
  require("../electron/storage/backup-manifest").writeBackupManifest(oldBackup.backupPath);

  assert.throws(
    () => manager.restoreDataFolder(oldBackup.backupPath),
    /仅支持当前完整格式/
  );
  const restoredDb = new DatabaseSync(manager.getDbPath(), { readOnly: true });
  const card = restoredDb.prepare("SELECT playerName FROM Card WHERE id = ?").get("card-1");
  restoredDb.close();

  assert.equal(card.playerName, "Current Player");
});

test("restore rejects folders that do not contain a generated backup", (t) => {
  const { root, manager } = createTestManager(t);
  seedCardVaultData(manager);
  const emptyFolder = path.join(root, "empty-backup");
  fs.mkdirSync(emptyFolder, { recursive: true });

  assert.throws(() => manager.restoreDataFolder(emptyFolder), /未找到可恢复的 dev\.db/);
});

test("restore rejects missing manifests without modifying either database", t => {
  const { root, manager } = createTestManager(t);
  seedCardVaultData(manager);
  manager.chooseBackupDir(path.join(root, "backups"));
  const source = manager.backupDataFolder().backupPath;
  fs.rmSync(path.join(source, "backup-manifest.json"));
  const before = fs.readFileSync(manager.getDbPath());
  const incoming = fs.readFileSync(path.join(source, "dev.db"));
  assert.throws(() => manager.restoreDataFolder(source), /仅支持当前格式的完整备份/);
  assert.deepEqual(fs.readFileSync(manager.getDbPath()), before);
  assert.deepEqual(fs.readFileSync(path.join(source, "dev.db")), incoming);
});

test("restore preserves a raw safety copy when the current database is corrupted", (t) => {
  const { root, manager } = createTestManager(t);
  seedCardVaultData(manager, "Healthy Backup");
  manager.chooseBackupDir(path.join(root, "backups"));
  const sourceBackup = manager.backupDataFolder();

  fs.writeFileSync(manager.getDbPath(), "not-a-sqlite-database");
  const restored = manager.restoreDataFolder(sourceBackup.backupPath);

  assert.ok(restored.safetyBackupPath);
  assert.equal(fs.readFileSync(path.join(restored.safetyBackupPath, "dev.db"), "utf8"), "not-a-sqlite-database");
  assert.equal(restored.health.integrity, "ok");
});

test("a full check decodes referenced files, does not touch snapshots, and fails on same-size tampering", async t => {
  const { manager } = createTestManager(t);
  seedCardVaultData(manager);
  const { backupPath } = manager.backupDataFolder();
  const file = path.join(backupPath, "uploads", "card.jpg");
  const filesBefore = fs.readdirSync(backupPath, {recursive: true});
  const checked = await manager.verifyBackup();
  assert.equal(checked.verified, true, checked.problem);
  assert.equal(checked.health.decoded, 3);
  assert.equal(manager.getBackupSettings().lastBackup.checkedAt, checked.checkedAt);
  assert.deepEqual(fs.readdirSync(backupPath, {recursive: true}), filesBefore);

  const changed = Buffer.from(storagePng);
  changed[changed.indexOf("IDAT") + 6] ^= 255;
  fs.writeFileSync(file, changed);
  const failure = await manager.verifyBackup(backupPath);
  assert.match(failure.problem, /校验失败/);
  assert.equal(manager.getBackupSettings().lastBackup.verified, false);
  assert.throws(() => manager.restoreDataFolder(backupPath), /校验失败/);
  assert.deepEqual(fs.readFileSync(path.join(manager.getUploadsDir(), "card.jpg")), storagePng);
  // A matching file digest alone cannot prove that the image is decodable.
  const copy = path.join(path.dirname(backupPath), "data-125000");
  fs.cpSync(backupPath, copy, {recursive: true});
  require("../electron/storage/backup-manifest").writeBackupManifest(copy);
  const content = await manager.verifyBackup(copy);
  assert.equal(content.verified, false);
  assert.deepEqual(content.health.damagedFiles, [{type:"cardImage",path:"/media/card.jpg",cardId:"card-1"}]);
  assert.equal(manager.getBackupSettings().lastBackup.checkedAt, failure.checkedAt, "checking another copy must not change the last backup");
  fs.unlinkSync(file);
  assert.equal(manager.getBackupSettings().lastBackup.available, false);
  fs.writeFileSync(file, storagePng);
  assert.equal((await manager.verifyBackup()).verified, true);
});

test("truncated files, invalid paths and missing files prevent misleading backup or migration success", t => {
  const { root, manager } = createTestManager(t);
  seedCardVaultData(manager);
  const source = manager.getDataDir();
  const image = path.join(manager.getUploadsDir(), "card.jpg");
  fs.writeFileSync(image, storagePng.subarray(0,7));
  const health = manager.inspectDataFolder();
  assert.equal(health.ok, false);
  assert.equal(health.damagedFiles[0].cardId, "card-1");
  assert.throws(() => manager.backupDataFolder(), /备份验证失败/);
  fs.unlinkSync(image);
  const target = path.join(root, "new-storage");
  assert.throws(() => manager.migrateTo(target), /缺失/);
  assert.equal(manager.getDataDir(), source);
  assert.equal(fs.existsSync(target), false);
  const db = new DatabaseSync(manager.getDbPath());
  try { db.exec("UPDATE CardImage SET path='/uploads/card.jpg'"); } finally { db.close(); }
  assert.throws(() => manager.backupDataFolder(), /路径格式无效/);
  assert.equal(manager.getBackupSettings().lastBackup, null);
  const destination = path.join(root, "incomplete-existing-storage");
  fs.cpSync(source, destination, { recursive:true });
  assert.throws(() => manager.migrateTo(destination), /路径格式无效/);
  assert.equal(manager.getDataDir(), source);
  assert.ok(fs.existsSync(path.join(destination, "dev.db")));
});

test("an unreadable or removed configuration never opens another library after a move", t => {
  const {root, appDataRoot, manager} = createTestManager(t);
  seedCardVaultData(manager);
  const target = path.join(root, "moved-library");
  manager.migrateTo(target);
  const config = path.join(appDataRoot, "storage-config.json");
  const movedAside = path.join(root, "unplugged-library");
  fs.renameSync(target, movedAside);
  assert.throws(() => manager.ensureDataLayout(manager.getDataDir()), /未找到已选收藏库/);
  assert.equal(fs.existsSync(target), false);
  fs.renameSync(movedAside, target);
  for (const contents of ["{", "null", "[]", "{}", '{"dataDir":"relative"}']) {
    fs.writeFileSync(config, contents);
    assert.throws(() => manager.getDataDir(), /moved-library/);
    assert.equal(fs.readFileSync(config, "utf8"), contents);
  }
  fs.unlinkSync(config);
  assert.throws(() => manager.getDataDir(), /moved-library/);
});

test("cancelled full media checks preserve the previous verification", async t => {
  const { manager } = createTestManager(t);
  seedCardVaultData(manager);
  manager.backupDataFolder();
  const before = manager.getBackupSettings();
  const hashing = new AbortController();
  const progress = [];
  await assert.rejects(manager.verifyBackup(undefined, step => {
    progress.push(step.percent);
    if (step.percent > 0) hashing.abort();
  }, hashing.signal), { name: "AbortError" });
  assert.ok(progress.length && progress.at(-1) <= 40);
  assert.deepEqual(manager.getBackupSettings(), before);
  const controller = new AbortController();
  await assert.rejects(manager.verifyBackup(undefined, progress => {
    if (progress.percent >= 50) controller.abort();
  }, controller.signal), { name: "AbortError" });
  assert.deepEqual(manager.getBackupSettings(), before);
});
