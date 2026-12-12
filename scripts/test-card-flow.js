const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const sharp = require("sharp");
const { verifyCardWriteSafety } = require("./test-card-write-safety");
const {
  decodeHtmlAttribute,
  fetchPage,
  fileDatabaseUrl,
  findAvailablePort,
  initializeTestDatabase,
  removeTempRoot,
  startTestServer,
  stopServer,
  waitForServer
} = require("./test-http-flow-utils");

function cardFormHtml(html) {
  const fieldIndex = html.indexOf('name="playerName"');
  const formStart = html.lastIndexOf("<form", fieldIndex);
  const formEnd = html.indexOf("</form>", fieldIndex);
  if (fieldIndex < 0 || formStart < 0 || formEnd < 0) {
    throw new Error("Card page does not contain the expected card form.");
  }
  return html.slice(formStart, formEnd + 7);
}

function appendServerActionFields(formData, html) {
  const form = cardFormHtml(html);
  const fields = [...form.matchAll(/<input type="hidden" name="(\$ACTION_[^"]+)"(?: value="([^"]*)")?\/>/g)];
  if (fields.length === 0) {
    throw new Error("Card form does not contain a Server Action reference.");
  }
  for (const match of fields) {
    formData.append(match[1], decodeHtmlAttribute(match[2]));
  }
  const editVersion = form.match(/name="editVersion" value="([^"]*)"/);
  if (editVersion) formData.set("editVersion", decodeHtmlAttribute(editVersion[1]));
}

function appendActionFieldsForMarker(formData, html, marker) {
  const markerIndex = html.indexOf(marker);
  const formStart = html.lastIndexOf("<form", markerIndex);
  const formEnd = html.indexOf("</form>", markerIndex);
  if (markerIndex < 0 || formStart < 0 || formEnd < 0) {
    throw new Error(`Page does not contain the expected action form: ${marker}`);
  }
  const form = html.slice(formStart, formEnd + 7);
  const fields = [...form.matchAll(/<input type="hidden" name="(\$ACTION_[^"]+)"(?: value="([^"]*)")?\/>/g)];
  if (fields.length === 0) {
    throw new Error(`Action form does not contain a Server Action reference: ${marker}`);
  }
  for (const match of fields) {
    formData.append(match[1], decodeHtmlAttribute(match[2]));
  }
  const editVersion = form.match(/name="editVersion" value="([^"]*)"/);
  if (editVersion) formData.set("editVersion", decodeHtmlAttribute(editVersion[1]));
}

function appendCardFields(formData, values) {
  const fields = {
    playerName: values.playerName,
    cardTitle: values.cardTitle,
    sport: "Basketball",
    team: "Test Team",
    year: "2016-17",
    brand: "Test Brand",
    productLine: "Test Product",
    subsetName: "Test Subset",
    parallel: "Gold",
    cardNumber: "42",
    serialNumber: "01",
    serialRange: "/99",
    gradingCompany: "PSA",
    grade: values.grade,
    certNumber: "CERT-1",
    gradingLink: "https://example.test/cert-1",
    purchaseDate: "2026-08-09",
    initialQuantity: "2",
    purchasePrice: "100",
    gradingFee: "20",
    currentValue: "180",
    purchaseSource: "Test Source",
    historyCurrency: "CNY",
    valuationDate: "2026-08-10",
    valuationSource: "个人估计",
    visibility: "public",
    collectionStatus: "holding",
    tags: "rookie, test",
    publicDescription: values.description,
    notes: "Private test note",
    autoType: "on-card",
    patchType: "logo patch"
  };
  for (const [name, value] of Object.entries(fields)) {
    formData.append(name, value);
  }
  formData.append("isRookie", "on");
  formData.append("isAutograph", "on");
  formData.append("isPatch", "on");
}

async function main() {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "card-vault-card-e2e-"));
  const dataDir = path.join(tempRoot, "data");
  const dbPath = path.join(dataDir, "dev.db");
  const port = await findAvailablePort(3340);
  const baseUrl = `http://127.0.0.1:${port}`;
  const output = [];
  let serverProcess;

  try {
    const testEnv = {
      ...process.env,
      CARD_VAULT_DATA_DIR: dataDir,
      DATABASE_URL: fileDatabaseUrl(dbPath),
      NODE_ENV: "production"
    };
    initializeTestDatabase(testEnv);
    serverProcess = startTestServer(port, testEnv, output);
    await waitForServer(baseUrl, output, serverProcess, "Card flow");

    const newPage = await fetchPage(baseUrl, "/cards/new");
    for (const marker of ["新增卡牌", "批量录入", "导入并预处理", "保存并查看", "保存并继续", "录入工具", "模板"]) {
      if (!newPage.includes(marker)) {
        throw new Error(`Entry workbench is missing the expected marker: ${marker}`);
      }
    }
    if (
      newPage.includes("填写后将自动保存文字草稿。") ||
      newPage.includes("录入模板") ||
      !newPage.includes('title="展开模板"') ||
      newPage.split('class="entry-tool-summary"').length !== 3 ||
      !newPage.includes('class="entry-tool-count">0</span>')
    ) {
      throw new Error("Entry workbench helper copy or queue disclosure icon does not match the compact layout.");
    }

    const settingsPage = await fetchPage(baseUrl, "/settings");
    for (const removedCopy of [
      "管理本地存储、备份恢复、AI 服务和 Card Vault 应用信息。",
      "设置数据库、卡牌图片、分享封面和导出文件的本地保存位置，并检查当前存储数据是否完整。",
      "备份会生成 SQLite 一致性快照；恢复前会再次备份当前数据"
    ]) {
      if (settingsPage.includes(removedCopy)) {
        throw new Error(`Settings page still contains removed helper copy: ${removedCopy}`);
      }
    }
    if (!settingsPage.includes('aria-label="展开 AI"') || settingsPage.includes("已配置 Azure OpenAI")) {
      throw new Error("Settings disclosure control does not use the expected compact icon presentation.");
    }

    const showcasePage = await fetchPage(baseUrl, "/showcase");
    if (showcasePage.includes("按球员浏览")) {
      throw new Error("Showcase page still contains the removed browsing heading.");
    }

    for (const [resource, message] of [["drafts", "草稿编号无效。"], ["templates", "模板编号无效。"], ["queue", "待处理项编号无效。"]]) {
      const invalid = await fetch(`${baseUrl}/api/card-entry/${resource}/bad%20id`, { method: "DELETE" });
      if (invalid.status !== 400 || (await invalid.json()).error !== message) {
        throw new Error(`Unexpected invalid ID response for ${resource}.`);
      }
    }
    const templateResponse = await fetch(`${baseUrl}/api/card-entry/templates`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "E2E Template",
        values: {
          sport: "Basketball",
          team: "Template Team",
          year: "2026",
          productLine: "Template Product",
          cardNumber: "must-not-persist",
          visibility: "public",
          collectionStatus: "holding",
          tags: "template"
        }
      })
    });
    const templatePayload = await templateResponse.json();
    if (!templateResponse.ok || !templatePayload.template?.id || "cardNumber" in templatePayload.template.values) {
      throw new Error(`Entry template creation mismatch: ${JSON.stringify(templatePayload)}`);
    }
    const templateUseResponse = await fetch(
      `${baseUrl}/api/card-entry/templates/${templatePayload.template.id}/use`,
      { method: "POST" }
    );
    const templateUsePayload = await templateUseResponse.json();
    if (!templateUseResponse.ok || templateUsePayload.template?.useCount !== 1) {
      throw new Error(`Entry template usage mismatch: ${JSON.stringify(templateUsePayload)}`);
    }
    const templateUpdateResponse = await fetch(
      `${baseUrl}/api/card-entry/templates/${templatePayload.template.id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "E2E Template Updated",
          values: { sport: "Basketball", team: "Updated Template Team" }
        })
      }
    );
    const templateUpdatePayload = await templateUpdateResponse.json();
    if (
      !templateUpdateResponse.ok ||
      templateUpdatePayload.template?.name !== "E2E Template Updated" ||
      templateUpdatePayload.template?.values?.team !== "Updated Template Team"
    ) {
      throw new Error(`Entry template update mismatch: ${JSON.stringify(templateUpdatePayload)}`);
    }

    const invalidDraftResponse = await fetch(`${baseUrl}/api/card-entry/drafts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "../invalid", values: { playerName: "Invalid" } })
    });
    if (invalidDraftResponse.status !== 400) {
      throw new Error(`Invalid draft id was not rejected (${invalidDraftResponse.status}).`);
    }
    const oversizedDraftResponse = await fetch(`${baseUrl}/api/card-entry/drafts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ values: { notes: "x".repeat(100_001) } })
    });
    if (oversizedDraftResponse.status !== 413) {
      throw new Error(`Oversized draft was not rejected (${oversizedDraftResponse.status}).`);
    }

    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
    const batchForm = new FormData();
    batchForm.append("label", "E2E Queue Batch");
    batchForm.append("pairingMode", "pairs");
    batchForm.append("images", new Blob([png], { type: "image/png" }), "front.png");
    batchForm.append("images", new Blob([png], { type: "image/png" }), "back.png");
    batchForm.append("images", new Blob([Buffer.from("not-an-image")], { type: "image/png" }), "invalid.png");
    const batchResponse = await fetch(`${baseUrl}/api/card-entry/queue`, {
      method: "POST",
      body: batchForm
    });
    const batchPayload = await batchResponse.json();
    if (
      !batchResponse.ok || batchPayload.itemCount !== 2 ||
      batchPayload.readyCount !== 1 || batchPayload.failedCount !== 1
    ) {
      throw new Error(`Queue batch preprocessing mismatch: ${JSON.stringify(batchPayload)}`);
    }

    let db = new DatabaseSync(dbPath, { readOnly: true });
    const readyQueueItem = db.prepare("SELECT id FROM CardEntryQueueItem WHERE batchId = ? AND status = 'ready'").get(batchPayload.batchId);
    const failedQueueItem = db.prepare("SELECT id, errorMessage FROM CardEntryQueueItem WHERE batchId = ? AND status = 'failed'").get(batchPayload.batchId);
    const processedQueueImages = readyQueueItem
      ? db.prepare("SELECT id, originalName, processedPath, processedBytes, width, height, side, sortOrder FROM CardEntryQueueImage WHERE itemId = ? ORDER BY sortOrder").all(readyQueueItem.id)
      : [];
    db.close();
    if (
      !readyQueueItem?.id || !failedQueueItem?.id || processedQueueImages.length !== 2 ||
      processedQueueImages.some((image) => !image.processedPath?.endsWith(".webp") || image.processedBytes <= 0 || image.width !== 1 || image.height !== 1)
    ) {
      throw new Error("Queue batch did not isolate failures or persist WebP preprocessing metadata.");
    }
    for (const image of processedQueueImages) {
      if (!fs.existsSync(path.join(dataDir, "uploads", path.basename(image.processedPath)))) {
        throw new Error("Queue preprocessing did not persist an output image.");
      }
    }

    const retryResponse = await fetch(`${baseUrl}/api/card-entry/queue/${failedQueueItem.id}/retry`, { method: "POST" });
    const retryPayload = await retryResponse.json();
    if (!retryResponse.ok || retryPayload.status !== "failed") {
      throw new Error(`Failed queue retry did not remain isolated: ${JSON.stringify(retryPayload)}`);
    }
    const swapResponse = await fetch(`${baseUrl}/api/card-entry/queue/${readyQueueItem.id}/swap`, { method: "POST" });
    if (!swapResponse.ok) {
      throw new Error(`Queue image swap failed: ${(await swapResponse.text()).slice(0, 300)}`);
    }
    db = new DatabaseSync(dbPath, { readOnly: true });
    const swappedFront = db.prepare("SELECT originalName, side FROM CardEntryQueueImage WHERE itemId = ? ORDER BY sortOrder LIMIT 1").get(readyQueueItem.id);
    db.close();
    if (swappedFront?.originalName !== "back.png" || swappedFront?.side !== "front") {
      throw new Error("Queue image swap did not update front/back ordering.");
    }

    db = new DatabaseSync(dbPath);
    db.prepare(`
      INSERT INTO CardEntryRecognition (
        id, itemId, status, suggestionJson, confidenceJson, attemptCount
      ) VALUES (?, ?, 'review', ?, ?, 1)
    `).run(
      "e2e-recognition",
      readyQueueItem.id,
      JSON.stringify({
        playerName: "AI Candidate Player",
        cardTitle: "AI Candidate Card",
        sport: "Basketball",
        cardNumber: "AI-42"
      }),
      JSON.stringify({
        playerName: "high",
        cardTitle: "medium",
        sport: "high",
        cardNumber: "low"
      })
    );
    db.close();
    const recognitionPage = await fetchPage(baseUrl, `/cards/new?queue=${encodeURIComponent(readyQueueItem.id)}`);
    if (
      !recognitionPage.includes('value="AI Candidate Player"') ||
      !recognitionPage.includes('value="AI Candidate Card"') ||
      !recognitionPage.includes("低置信字段：卡号")
    ) {
      throw new Error("Persisted AI candidate was not loaded for explicit review.");
    }

    const draftResponse = await fetch(`${baseUrl}/api/card-entry/drafts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        values: {
          playerName: "E2E Draft Player",
          cardTitle: "E2E Draft Card",
          sport: "Basketball",
          isRookie: true
        }
      })
    });
    const draftPayload = await draftResponse.json();
    if (!draftResponse.ok || !draftPayload.id) {
      throw new Error(`Draft create returned HTTP ${draftResponse.status}: ${JSON.stringify(draftPayload)}`);
    }
    const imageDraft = new FormData();
    imageDraft.set("id", draftPayload.id);
    imageDraft.set("expectedVersion", draftPayload.version);
    imageDraft.set("values", JSON.stringify({ playerName: "E2E Draft Player", cardTitle: "E2E Draft Card", sport: "Basketball", isRookie: true }));
    imageDraft.set("imageRotations", "[90]");
    imageDraft.append("images", new Blob([png], { type: "image/png" }), "draft-card.png");
    const imageDraftResponse = await fetch(`${baseUrl}/api/card-entry/drafts`, { method: "POST", body: imageDraft });
    if (!imageDraftResponse.ok) throw new Error(`Draft image save failed: ${await imageDraftResponse.text()}`);
    db = new DatabaseSync(dbPath, { readOnly: true });
    const storedDraftImages = JSON.parse(db.prepare("SELECT valuesJson FROM CardEntryDraft WHERE id=?").get(draftPayload.id).valuesJson).draftImages;
    if (storedDraftImages.length !== 1 || storedDraftImages[0].rotation !== 90 || !fs.existsSync(path.join(dataDir, "uploads", path.basename(storedDraftImages[0].path)))) throw new Error("Draft image was not persisted with rotation.");
    const textDraftResponse = await fetch(`${baseUrl}/api/card-entry/drafts`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: draftPayload.id, expectedVersion: (await imageDraftResponse.json()).version, values: { playerName: "E2E Draft Player", cardTitle: "E2E Draft Card", sport: "Basketball", isRookie: true } }) });
    if (!textDraftResponse.ok || JSON.parse(db.prepare("SELECT valuesJson FROM CardEntryDraft WHERE id=?").get(draftPayload.id).valuesJson).draftImages[0].path !== storedDraftImages[0].path) throw new Error("Saving draft text lost its image.");
    db.close();
    const draftPage = await fetchPage(baseUrl, `/cards/new?draft=${encodeURIComponent(draftPayload.id)}&queue=${encodeURIComponent(readyQueueItem.id)}`);
    if (
      !draftPage.includes('value="E2E Draft Player"') ||
      !draftPage.includes('value="E2E Draft Card"') ||
      !draftPage.includes("队列预处理图片") ||
      !draftPage.includes('name="queuedImageRotations"') ||
      !draftPage.includes("向左旋转")
    ) {
      throw new Error("Entry workbench did not restore draft values and queue images together.");
    }

    const createForm = new FormData();
    appendServerActionFields(createForm, draftPage);
    createForm.append("draftId", draftPayload.id);
    createForm.set("draftVersion", (await textDraftResponse.json()).version);
    createForm.append("queueItemId", readyQueueItem.id);
    createForm.append("saveIntent", "view");
    appendCardFields(createForm, {
      playerName: "E2E Create Player",
      cardTitle: "E2E Create Card",
      grade: "Auto Auth",
      description: "创建流程回归测试。"
    });
    createForm.append("images", new Blob([png], { type: "image/png" }), "card.png");
    createForm.append("queuedImageRotations", JSON.stringify(Object.fromEntries(processedQueueImages.map((image, index) => [image.id, index === 0 ? 90 : 180]))));
    createForm.append("newImageRotations", JSON.stringify([270]));
    createForm.set("frontChoice", "new:0");

    const createResponse = await fetch(`${baseUrl}/cards/new`, { method: "POST", body: createForm, redirect: "manual" });
    const createLocation = createResponse.headers.get("location") || "";
    const cardId = createLocation.match(/^\/cards\/([^?]+)\?success=created$/)?.[1];
    if (createResponse.status !== 303 || !cardId) {
      throw new Error(`Card create returned HTTP ${createResponse.status} (${createLocation}).\n${(await createResponse.text()).slice(0, 500)}`);
    }
    const replay = await fetch(`${baseUrl}/cards/new`, { method: "POST", body: createForm, redirect: "manual" });
    if (replay.status !== 303 || replay.headers.get("location") !== createLocation) throw new Error("Replaying a consumed queue item must return the original card.");
    await replay.arrayBuffer();

    db = new DatabaseSync(dbPath, { readOnly: true });
    const created = db.prepare("SELECT playerName, cardTitle, year, grade, holdingQuantity, isSerialNumbered FROM Card WHERE id = ?").get(cardId);
    const createdImages = db.prepare("SELECT id, path, rotation FROM CardImage WHERE cardId = ? ORDER BY sortOrder, createdAt, id").all(cardId);
    const createdTransaction = db.prepare("SELECT kind, amountMinor, currency, quantity, provenance FROM CardTransaction WHERE cardId = ?").get(cardId);
    const createdExpense = db.prepare("SELECT kind, context, amountMinor, currency, provenance FROM CardExpense WHERE cardId = ?").get(cardId);
    const createdValuation = db.prepare("SELECT amountMinor, currency, source, provenance FROM CardValuation WHERE cardId = ?").get(cardId);
    const completedDraftCount = Number(db.prepare("SELECT COUNT(*) AS count FROM CardEntryDraft WHERE id = ?").get(draftPayload.id).count);
    const completedQueueCount = Number(db.prepare("SELECT COUNT(*) AS count FROM CardEntryQueueItem WHERE id = ?").get(readyQueueItem.id).count);
    const completedRecognitionCount = Number(db.prepare("SELECT COUNT(*) AS count FROM CardEntryRecognition WHERE itemId = ?").get(readyQueueItem.id).count);
    db.close();
    if (created?.playerName !== "E2E Create Player" || created?.year !== "2016-17" || created?.grade !== "Auto Auth" || created?.holdingQuantity !== 2 || created?.isSerialNumbered !== 1) {
      throw new Error(`Card create did not persist the expected fields: ${JSON.stringify(created)}.`);
    }
    if (
      createdImages.length !== 3 ||
      createdImages[0].rotation !== 270 ||
      JSON.stringify(createdImages.map((image) => image.rotation).sort((left, right) => left - right)) !== JSON.stringify([90, 180, 270]) ||
      createdImages.some((image) => !fs.existsSync(path.join(dataDir, "uploads", path.basename(image.path))))
    ) {
      throw new Error("Card create did not atomically adopt queue images and persist the appended upload.");
    }
    if (
      createdTransaction?.kind !== "purchase" || createdTransaction?.amountMinor !== 10000 || createdTransaction?.quantity !== 2 ||
      createdExpense?.kind !== "grading" || createdExpense?.context !== "grading" || createdExpense?.amountMinor !== 2000 ||
      createdValuation?.amountMinor !== 18000 || createdValuation?.source !== "个人估计" ||
      createdTransaction?.provenance !== "initial_card_entry"
    ) {
      throw new Error("Card create did not persist the expected initial financial history.");
    }
    if (completedDraftCount !== 0) {
      throw new Error("Card create did not atomically remove the completed entry draft.");
    }
    if (fs.existsSync(path.join(dataDir, "uploads", path.basename(storedDraftImages[0].path)))) throw new Error("Completed draft left its temporary image behind.");
    if (completedQueueCount !== 0) {
      throw new Error("Card create did not atomically consume the completed queue item.");
    }
    if (completedRecognitionCount !== 0) {
      throw new Error("Card create did not remove the consumed AI recognition candidate.");
    }

    const thumbnailHomePage = await fetchPage(baseUrl, "/");
    if (thumbnailHomePage.includes(">球星卡收藏<")) {
      throw new Error("Home page still renders the removed collection title row.");
    }
    if (
      !thumbnailHomePage.includes('data-testid="home-filter-actions"') ||
      !thumbnailHomePage.includes('href="/cards/new"') ||
      !thumbnailHomePage.includes("filter-add-card") ||
      thumbnailHomePage.includes("组合分析") || thumbnailHomePage.includes('data-testid="home-portfolio-link"')
    ) {
      throw new Error("Home page must retain card creation and move AI analysis into Data.");
    }
    const thumbnailPath = thumbnailHomePage.match(/\/thumbnails\/[^"']+\.home\.webp/)?.[0];
    if (!thumbnailPath || thumbnailHomePage.includes('src="/media/')) {
      throw new Error("Home page did not replace original card media with the derived thumbnail route.");
    }
    const thumbnailResponse = await fetch(`${baseUrl}${thumbnailPath}`);
    if (!thumbnailResponse.ok || thumbnailResponse.headers.get("content-type") !== "image/webp") {
      throw new Error(`Home thumbnail route returned HTTP ${thumbnailResponse.status} (${thumbnailResponse.headers.get("content-type")}).`);
    }
    const thumbnailMetadata = await sharp(Buffer.from(await thumbnailResponse.arrayBuffer())).metadata();
    if (Math.max(thumbnailMetadata.width || 0, thumbnailMetadata.height || 0) > 640) {
      throw new Error(`Home thumbnail exceeds the 640px boundary: ${thumbnailMetadata.width}x${thumbnailMetadata.height}.`);
    }

    const duplicateResponse = await fetch(`${baseUrl}/api/card-entry/duplicates`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        values: {
          playerName: "E2E Create Player",
          year: "2016-17",
          brand: "Test Brand",
          productLine: "Test Product",
          cardNumber: "42",
          parallel: "Gold"
        }
      })
    });
    const duplicatePayload = await duplicateResponse.json();
    if (
      !duplicateResponse.ok ||
      duplicatePayload.candidates?.[0]?.id !== cardId ||
      duplicatePayload.candidates[0].level !== "high"
    ) {
      throw new Error(`Duplicate candidate mismatch: ${JSON.stringify(duplicatePayload)}`);
    }
    const templateDeleteResponse = await fetch(
      `${baseUrl}/api/card-entry/templates/${templatePayload.template.id}`,
      { method: "DELETE" }
    );
    if (!templateDeleteResponse.ok) {
      throw new Error(`Entry template deletion failed: ${(await templateDeleteResponse.text()).slice(0, 300)}`);
    }

    const deleteFailedQueueResponse = await fetch(`${baseUrl}/api/card-entry/queue/${failedQueueItem.id}`, { method: "DELETE" });
    if (!deleteFailedQueueResponse.ok) {
      throw new Error(`Failed queue item could not be removed: ${(await deleteFailedQueueResponse.text()).slice(0, 300)}`);
    }
    db = new DatabaseSync(dbPath, { readOnly: true });
    const completedBatchCount = Number(db.prepare("SELECT COUNT(*) AS count FROM CardEntryBatch WHERE id = ?").get(batchPayload.batchId).count);
    db.close();
    if (completedBatchCount !== 0) {
      throw new Error("Empty queue batch was not cleaned up after its final item was removed.");
    }

    const editPage = await fetchPage(baseUrl, `/cards/${cardId}/edit`);
    if (!editPage.includes("卡牌主体") || !editPage.includes('name="existingImageRotations"')) {
      throw new Error("Card edit page is missing the card-subject label or image rotation state.");
    }
    const editForm = new FormData();
    appendServerActionFields(editForm, editPage);
    appendCardFields(editForm, {
      playerName: "E2E Updated Player",
      cardTitle: "E2E Updated Card",
      grade: "Authentic",
      description: "编辑流程回归测试。"
    });
    const expectedUpdatedImageRotations = createdImages.map((image, index) => index === 0 ? 0 : image.rotation);
    editForm.append("existingImageRotations", JSON.stringify(Object.fromEntries(createdImages.map((image, index) => [image.id, expectedUpdatedImageRotations[index]]))));
    const editResponse = await fetch(`${baseUrl}/cards/${cardId}/edit`, { method: "POST", body: editForm, redirect: "manual" });
    const editLocation = editResponse.headers.get("location") || "";
    if (editResponse.status !== 303 || editLocation !== `/cards/${cardId}?success=updated`) {
      throw new Error(`Card edit returned HTTP ${editResponse.status} (${editLocation}).\n${(await editResponse.text()).slice(0, 500)}`);
    }

    db = new DatabaseSync(dbPath, { readOnly: true });
    const updated = db.prepare("SELECT playerName, cardTitle, grade, publicDescription FROM Card WHERE id = ?").get(cardId);
    const imageCount = Number(db.prepare("SELECT COUNT(*) AS count FROM CardImage WHERE cardId = ?").get(cardId).count);
    const updatedImageRotations = db.prepare("SELECT rotation FROM CardImage WHERE cardId = ? ORDER BY sortOrder, createdAt, id").all(cardId).map((image) => image.rotation);
    const historyCount = Number(db.prepare("SELECT (SELECT COUNT(*) FROM CardTransaction WHERE cardId = ?) + (SELECT COUNT(*) FROM CardExpense WHERE cardId = ?) + (SELECT COUNT(*) FROM CardValuation WHERE cardId = ?) AS count").get(cardId, cardId, cardId).count);
    db.close();
    if (updated?.playerName !== "E2E Updated Player" || updated?.grade !== "Authentic" || updated?.publicDescription !== "编辑流程回归测试。") {
      throw new Error("Card edit did not persist the expected fields.");
    }
    if (imageCount !== 3) {
      throw new Error("Card edit unexpectedly changed the existing image count.");
    }
    if (JSON.stringify(updatedImageRotations) !== JSON.stringify(expectedUpdatedImageRotations)) {
      throw new Error(`Card edit did not persist image rotations: ${JSON.stringify(updatedImageRotations)}.`);
    }
    if (historyCount !== 3) {
      throw new Error("Ordinary card editing unexpectedly changed financial history.");
    }

    const detailPage = await fetchPage(baseUrl, `/cards/${cardId}`);
    const detailChecks = [
      detailPage.includes("E2E Updated Player"),
      detailPage.includes("E2E Updated Card"),
      detailPage.includes("Authentic"),
      detailPage.includes("返回上一页"),
      detailPage.includes("<h2>财务</h2>"),
      detailPage.includes("新增财务记录"),
      detailPage.includes("持仓成本与估值"),
      detailPage.includes("累计成本构成"),
      detailPage.includes("费用归属"),
      detailPage.includes("计入评级成本"),
      !detailPage.includes("库存费用"),
      detailPage.includes("个人估计"),
      detailPage.includes("Team")
    ];
    if (detailChecks.some((check) => !check)) {
      throw new Error(`Updated card detail page does not show the saved values: ${detailChecks.join(",")}`);
    }
    if (!/<button\b[^>]*class="[^"]*financial-edit-trigger[^"]*"[^>]*aria-expanded="false"[^>]*>编辑<\/button>/.test(detailPage) || detailPage.includes("纠错与删除") || detailPage.includes("保存纠错")) {
      throw new Error("Financial history does not use the expected edit wording.");
    }
    const entryReturnTo = "/cards/new?draft=e2e-return-draft&queue=e2e-return-queue";
    const duplicateDetailPage = await fetchPage(
      baseUrl,
      `/cards/${cardId}?returnTo=${encodeURIComponent(entryReturnTo)}`
    );
    if (!duplicateDetailPage.includes('href="/cards/new?draft=e2e-return-draft&amp;queue=e2e-return-queue"')) {
      throw new Error("Duplicate-card detail does not return to the active entry workbench context.");
    }
    for (const financialStatus of ["旧数据迁移", "已纠错", "手动录入", "初始录入", "旧币种待纠正"]) {
      if (detailPage.includes(financialStatus)) {
        throw new Error(`Financial timeline still exposes an internal edit status: ${financialStatus}`);
      }
    }

    const valuationForm = new FormData();
    appendActionFieldsForMarker(valuationForm, detailPage, "保存估值");
    valuationForm.append("amount", "210.50");
    valuationForm.append("currency", "CNY");
    valuationForm.append("valuedAt", "2026-08-11");
    valuationForm.append("source", "eBay");
    valuationForm.append("notes", "History action regression test.");
    const valuationResponse = await fetch(`${baseUrl}/cards/${cardId}`, { method: "POST", body: valuationForm, redirect: "manual" });
    const valuationLocation = valuationResponse.headers.get("location") || "";
    if (valuationResponse.status !== 303 || valuationLocation !== `/cards/${cardId}?success=history-added#financial-history`) {
      throw new Error(`Valuation action returned HTTP ${valuationResponse.status} (${valuationLocation}).\n${(await valuationResponse.text()).slice(0, 500)}`);
    }
    db = new DatabaseSync(dbPath, { readOnly: true });
    const latestValuation = db.prepare("SELECT id, amountMinor, source FROM CardValuation WHERE cardId = ? ORDER BY valuedAt DESC LIMIT 1").get(cardId);
    db.close();
    if (latestValuation?.amountMinor !== 21050 || latestValuation?.source !== "eBay") {
      throw new Error("Detail financial action did not persist the valuation.");
    }

    const historyDetailPage = await fetchPage(baseUrl, `/cards/${cardId}?success=history-added`);
    const correctionForm = new FormData();
    appendActionFieldsForMarker(correctionForm, historyDetailPage, 'name="notes">History action regression test.');
    correctionForm.append("amount", "220.75");
    correctionForm.append("currency", "CNY");
    correctionForm.append("valuedAt", "2026-08-11");
    correctionForm.append("source", "卡淘");
    correctionForm.append("notes", "Corrected history action regression test.");
    const correctionResponse = await fetch(`${baseUrl}/cards/${cardId}`, { method: "POST", body: correctionForm, redirect: "manual" });
    const correctionLocation = correctionResponse.headers.get("location") || "";
    if (correctionResponse.status !== 303 || correctionLocation !== `/cards/${cardId}?success=history-updated#financial-history`) {
      throw new Error(`Valuation correction returned HTTP ${correctionResponse.status} (${correctionLocation}).`);
    }
    db = new DatabaseSync(dbPath, { readOnly: true });
    const correctedValuation = db.prepare("SELECT amountMinor, source, provenance FROM CardValuation WHERE cardId = ? ORDER BY valuedAt DESC, updatedAt DESC LIMIT 1").get(cardId);
    db.close();
    if (correctedValuation?.amountMinor !== 22075 || correctedValuation?.source !== "卡淘" || correctedValuation?.provenance !== "manual_correction") {
      throw new Error("Valuation correction did not persist the expected values.");
    }

    const correctedDetailPage = await fetchPage(baseUrl, `/cards/${cardId}?success=history-updated`);
    const deleteForm = new FormData();
    appendActionFieldsForMarker(deleteForm, correctedDetailPage, "删除这条记录");
    const deleteResponse = await fetch(`${baseUrl}/cards/${cardId}`, { method: "POST", body: deleteForm, redirect: "manual" });
    const deleteLocation = deleteResponse.headers.get("location") || "";
    if (deleteResponse.status !== 303 || deleteLocation !== `/cards/${cardId}?success=history-deleted#financial-history`) {
      throw new Error(`Valuation deletion returned HTTP ${deleteResponse.status} (${deleteLocation}).`);
    }
    db = new DatabaseSync(dbPath, { readOnly: true });
    const remainingValuationCount = Number(db.prepare("SELECT COUNT(*) AS count FROM CardValuation WHERE cardId = ?").get(cardId).count);
    const remainingValuation = db.prepare("SELECT amountMinor FROM CardValuation WHERE cardId = ?").get(cardId);
    db.close();
    if (remainingValuationCount !== 1 || remainingValuation?.amountMinor !== 18000) {
      throw new Error("Valuation deletion did not preserve the previous valuation.");
    }
    const showcaseDetailPage = await fetchPage(baseUrl, `/showcase/cards/${cardId}?group=E2E%20Updated%20Player&q=Updated`);
    if (
      !showcaseDetailPage.includes("返回展墙") ||
      !showcaseDetailPage.includes("E2E Updated Card") ||
      !showcaseDetailPage.includes('aria-label="旋转当前图片"') ||
      !showcaseDetailPage.includes('href="/showcase?group=E2E+Updated+Player&amp;q=Updated"')
    ) {
      throw new Error("Showcase card detail page does not provide filtered-context navigation.");
    }

    db = new DatabaseSync(dbPath);
    db.prepare("UPDATE Card SET serialRange = ? WHERE id = ?").run("/1", cardId);
    db.close();
    const oneOfOnePage = await fetchPage(baseUrl, "/?isOneOfOne=true");
    if (
      !oneOfOnePage.includes(`href="/cards/${cardId}?returnTo=%2F%3FisOneOfOne%3Dtrue"`) ||
      !oneOfOnePage.includes('<select name="isOneOfOne"><option value="">1/1</option><option value="true" selected="">是</option>')
    ) {
      throw new Error("Home 1/1 filter did not preserve the selected state or matching card.");
    }

    const filteredHomePage = await fetchPage(baseUrl, "/?sport=Basketball&sort=valueDesc");
    const filteredHomeText = filteredHomePage
      .replace(/<!--.*?-->/g, "")
      .replace(/<[^>]+>/g, "")
      .replace(/&yen;/g, "¥");
    const filteredCardHref = `/cards/${cardId}?returnTo=%2F%3Fsport%3DBasketball%26sort%3DvalueDesc`;
    if (
      !filteredHomePage.includes(filteredCardHref) ||
      !filteredHomeText.includes("CNY 360.00") ||
      !filteredHomeText.includes("估值覆盖 1/1") ||
      filteredHomePage.includes("组合分析")
    ) {
      throw new Error(`Filtered home page mismatch: link=${filteredHomePage.includes(filteredCardHref)}, amount=${filteredHomeText.includes("CNY 360.00")}, coverage=${filteredHomeText.includes("估值覆盖 1/1")}\n${filteredHomeText.match(/估值.{0,180}/)?.[0] || "no valuation text"}`);
    }
    const filteredDetailPage = await fetchPage(baseUrl, filteredCardHref);
    if (!filteredDetailPage.includes('href="/?sport=Basketball&amp;sort=valueDesc"')) {
      throw new Error("Card detail page does not return to the preserved home filter query.");
    }
    const filteredEditPath = `/cards/${cardId}/edit?returnTo=${encodeURIComponent("/?sport=Basketball&sort=valueDesc")}`;
    if (!filteredDetailPage.includes(`href="${filteredEditPath}"`)) {
      throw new Error("Card detail page does not preserve the home filter query in the edit link.");
    }
    const filteredEditPage = await fetchPage(baseUrl, filteredEditPath);
    if (!filteredEditPage.includes('name="returnTo" value="/?sport=Basketball&amp;sort=valueDesc"')) {
      throw new Error("Card edit page does not carry the preserved home filter query.");
    }
    const filteredEditForm = new FormData();
    appendServerActionFields(filteredEditForm, filteredEditPage);
    appendCardFields(filteredEditForm, {
      playerName: "E2E Filtered Player",
      cardTitle: "E2E Filtered Card",
      grade: "Authentic",
      description: "筛选状态回归测试。"
    });
    filteredEditForm.append("returnTo", "/?sport=Basketball&sort=valueDesc");
    const filteredEditResponse = await fetch(`${baseUrl}${filteredEditPath}`, { method: "POST", body: filteredEditForm, redirect: "manual" });
    const filteredEditLocation = filteredEditResponse.headers.get("location") || "";
    const expectedFilteredEditLocation = `/cards/${cardId}?success=updated&returnTo=${encodeURIComponent("/?sport=Basketball&sort=valueDesc")}`;
    if (filteredEditResponse.status !== 303 || filteredEditLocation !== expectedFilteredEditLocation) {
      throw new Error(`Filtered card edit did not preserve the return query (${filteredEditLocation}).`);
    }
    const filteredEditedDetailPage = await fetchPage(baseUrl, filteredEditLocation);
    if (!filteredEditedDetailPage.includes('href="/?sport=Basketball&amp;sort=valueDesc"')) {
      throw new Error("Filtered card edit result does not return to the preserved home filter query.");
    }

    db = new DatabaseSync(dbPath, { readOnly: true });
    const filteredValuation = db.prepare("SELECT id FROM CardValuation WHERE cardId = ? ORDER BY valuedAt DESC, updatedAt DESC LIMIT 1").get(cardId);
    db.close();
    if (!filteredValuation?.id) {
      throw new Error("Filtered financial history test could not find a valuation record.");
    }
    const filteredHistoryEditForm = new FormData();
    appendActionFieldsForMarker(filteredHistoryEditForm, filteredEditedDetailPage, `value="valuation-${filteredValuation.id}"`);
    filteredHistoryEditForm.append("amount", "190.25");
    filteredHistoryEditForm.append("currency", "CNY");
    filteredHistoryEditForm.append("valuedAt", "2026-08-10");
    filteredHistoryEditForm.append("source", "卡淘");
    filteredHistoryEditForm.append("notes", "Filtered financial history regression test.");
    const filteredHistoryEditResponse = await fetch(`${baseUrl}${filteredEditLocation}`, {
      method: "POST",
      body: filteredHistoryEditForm,
      redirect: "manual"
    });
    const filteredHistoryEditLocation = filteredHistoryEditResponse.headers.get("location") || "";
    const expectedFilteredHistoryEditLocation = `/cards/${cardId}?success=history-updated&returnTo=${encodeURIComponent("/?sport=Basketball&sort=valueDesc")}#financial-history`;
    if (filteredHistoryEditResponse.status !== 303 || filteredHistoryEditLocation !== expectedFilteredHistoryEditLocation) {
      throw new Error(`Filtered financial history edit did not preserve the return query (${filteredHistoryEditLocation}).`);
    }
    const filteredHistoryEditedDetailPage = await fetchPage(baseUrl, filteredHistoryEditLocation);
    if (!filteredHistoryEditedDetailPage.includes('href="/?sport=Basketball&amp;sort=valueDesc"')) {
      throw new Error("Filtered financial history edit result does not return to the preserved home filter query.");
    }
    db = new DatabaseSync(dbPath, { readOnly: true });
    const filteredEditedValuation = db.prepare("SELECT amountMinor, source FROM CardValuation WHERE id = ?").get(filteredValuation.id);
    db.close();
    if (filteredEditedValuation?.amountMinor !== 19025 || filteredEditedValuation?.source !== "卡淘") {
      throw new Error("Filtered financial history edit did not persist the expected valuation changes.");
    }

    const saleForm = new FormData();
    appendActionFieldsForMarker(saleForm, filteredHistoryEditedDetailPage, "保存交易");
    saleForm.append("kind", "sale");
    saleForm.append("amount", "300");
    saleForm.append("currency", "CNY");
    saleForm.append("quantity", "2");
    saleForm.append("occurredAt", "2026-08-11");
    saleForm.append("source", "E2E Market");
    saleForm.append("notes", "Full sale regression test.");
    const saleResponse = await fetch(`${baseUrl}/cards/${cardId}`, { method: "POST", body: saleForm, redirect: "manual" });
    const saleLocation = saleResponse.headers.get("location") || "";
    if (saleResponse.status !== 303 || !saleLocation.includes("success=history-added")) {
      throw new Error(`Full sale action failed (${saleResponse.status}, ${saleLocation}).`);
    }
    db = new DatabaseSync(dbPath, { readOnly: true });
    const soldCard = db.prepare("SELECT holdingQuantity, collectionStatus FROM Card WHERE id = ?").get(cardId);
    const sale = db.prepare("SELECT id FROM CardTransaction WHERE cardId = ? AND kind = 'sale' ORDER BY occurredAt DESC LIMIT 1").get(cardId);
    db.close();
    if (soldCard?.holdingQuantity !== 0 || soldCard?.collectionStatus !== "sold" || !sale?.id) {
      throw new Error(`Full sale did not update the position and status: ${JSON.stringify(soldCard)}.`);
    }

    const soldDetailPage = await fetchPage(baseUrl, saleLocation);
    const saleExpenseForm = new FormData();
    appendActionFieldsForMarker(saleExpenseForm, soldDetailPage, "保存费用");
    saleExpenseForm.append("kind", "marketplace_fee");
    saleExpenseForm.append("context", "sale");
    saleExpenseForm.append("amount", "10");
    saleExpenseForm.append("currency", "CNY");
    saleExpenseForm.append("occurredAt", "2026-08-11");
    saleExpenseForm.append("vendor", "E2E Market");
    const expenseResponse = await fetch(`${baseUrl}/cards/${cardId}`, { method: "POST", body: saleExpenseForm, redirect: "manual" });
    const expenseLocation = expenseResponse.headers.get("location") || "";
    if (expenseResponse.status !== 303 || !expenseLocation.includes("success=history-added")) {
      throw new Error(`Sale expense action failed (${expenseResponse.status}, ${expenseLocation}).`);
    }
    db = new DatabaseSync(dbPath, { readOnly: true });
    const savedExpense = db.prepare("SELECT transactionId FROM CardExpense WHERE cardId = ? AND context = 'sale'").get(cardId);
    db.close();
    if (savedExpense?.transactionId !== null) throw new Error("Sale expense was not saved without a transaction link.");

    const expenseDetailPage = await fetchPage(baseUrl, expenseLocation);
    const repurchaseForm = new FormData();
    appendActionFieldsForMarker(repurchaseForm, expenseDetailPage, "保存交易");
    repurchaseForm.append("kind", "purchase");
    repurchaseForm.append("amount", "120");
    repurchaseForm.append("currency", "CNY");
    repurchaseForm.append("quantity", "1");
    repurchaseForm.append("occurredAt", "2026-08-12");
    repurchaseForm.append("source", "E2E Dealer");
    const repurchaseResponse = await fetch(`${baseUrl}/cards/${cardId}`, { method: "POST", body: repurchaseForm, redirect: "manual" });
    const repurchaseLocation = repurchaseResponse.headers.get("location") || "";
    if (repurchaseResponse.status !== 303 || !repurchaseLocation.includes("success=history-added")) {
      throw new Error(`Repurchase action failed (${repurchaseResponse.status}, ${repurchaseLocation}).`);
    }
    db = new DatabaseSync(dbPath, { readOnly: true });
    const repurchasedCard = db.prepare("SELECT holdingQuantity, collectionStatus FROM Card WHERE id = ?").get(cardId);
    db.close();
    const repurchasedDetailPage = await fetchPage(baseUrl, repurchaseLocation);
    if (repurchasedCard?.holdingQuantity !== 1 || repurchasedCard?.collectionStatus !== "holding") {
      throw new Error(`Repurchase did not restore the position status: ${JSON.stringify(repurchasedCard)}.`);
    }
    if (!repurchasedDetailPage.includes("总盈亏") || !repurchasedDetailPage.includes("销售扣点")) {
      throw new Error("Financial detail does not show total profit and the standalone sales commission.");
    }
    const portfolioPage = await fetchPage(baseUrl, "/portfolio");
    for (const marker of [
      "portfolio-page",
      "持仓估值",
      "估值来源",
      "总览",
      "趋势",
      "结构",
      "明细",
      "高价值持仓",
      "待完善数据",
      "E2E Filtered Player"
    ]) {
      if (!portfolioPage.includes(marker)) {
        throw new Error(`Portfolio center is missing the expected marker: ${marker}`);
      }
    }
    if (!portfolioPage.includes('href="/portfolio"') || !portfolioPage.includes("CNY")) {
      throw new Error("Portfolio center navigation or currency-separated summary is missing.");
    }
    const trendPage = await fetchPage(baseUrl, "/portfolio?tab=trends");
    const structurePage = await fetchPage(baseUrl, "/portfolio?tab=structure");
    const salesPage = await fetchPage(baseUrl, "/portfolio?tab=details&kind=sold");
    const qualityPage = await fetchPage(baseUrl, "/portfolio?tab=details&kind=quality");
    for (const marker of ['aria-label="财务趋势时间范围"', 'aria-label="活动趋势时间范围"', "近6个月", "近12个月", "近24个月", "所有", "持仓估值变化", "查看数据表"]) {
      if (!trendPage.includes(marker)) {
        throw new Error(`Portfolio center interactive controls or filter links are missing: ${marker}`);
      }
    }
    for (const marker of ['aria-label="收藏结构维度"', 'aria-label="收藏结构显示方式"', "档案数量", "实物数量", "估值占比", "卡牌属性"]) if (!structurePage.includes(marker)) throw new Error(`Structure measurement is missing: ${marker}`);
    if (structurePage.includes('aria-label="结构统计口径"')) throw new Error("Structure still exposes the retired measurement selector.");
    for (const marker of ["出售", "已实现盈亏", "净出售金额", "结转成本"]) if (!salesPage.includes(marker)) throw new Error(`Sales details are missing: ${marker}`);
    for (const marker of ["列表", "整理", "待完善数据", "data-details", "collection-follow-up"]) if (!qualityPage.includes(marker)) throw new Error(`Quality navigation is missing: ${marker}`);
    if (!portfolioPage.includes('href="/cards/') || !portfolioPage.includes("returnTo=")) throw new Error("Data rankings must link to exact archives with return context.");
    for (const removedCopy of [
      "CNY 与 USD 分开核算，不进行自动汇率换算。",
      "展示最近 12 个有记录月份的买入、出售、费用与估值录入金额。",
      "各折线表示当月新增记录金额，并非历史组合总市值。",
      "估值占比展示；缺少该币种估值时改用数量占比。",
      "CNY 估值占比",
      "拖拽调整栏目</span>",
      ">恢复默认</button>"
    ]) {
      if (portfolioPage.includes(removedCopy)) {
        throw new Error(`Portfolio center still contains removed helper copy: ${removedCopy}`);
      }
    }
    if (trendPage.includes("rotate(-38")) {
      throw new Error("Portfolio activity month labels are still rendered diagonally.");
    }
    if (!trendPage.includes('data-horizontal-scroll="disabled"')) {
      throw new Error("The default 12-month activity chart still requires horizontal scrolling.");
    }
    for (const marker of ["调整范围", "快照与比较", "保存当前快照", "比较对象", "比较基准"]) if (portfolioPage.includes(marker)) throw new Error(`Retired data control is still present: ${marker}`);
    const portfolioDetailPage = await fetchPage(baseUrl, `/cards/${cardId}?returnTo=${encodeURIComponent("/portfolio")}`);
    if (!portfolioDetailPage.includes('href="/portfolio"')) {
      throw new Error("Card detail opened from the portfolio center does not return to the portfolio center.");
    }
    const analysisResponse = await fetch(`${baseUrl}/api/ai/portfolio-analysis`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: { sport: "Basketball", sort: "valueDesc", unknown: "drop me" } })
    });
    const analysisPayload = await analysisResponse.json();
    if (
      analysisResponse.status !== 400 ||
      analysisPayload?.snapshot?.cardCount !== 1 ||
      analysisPayload?.snapshot?.scope?.criteria?.length !== 1 ||
      analysisPayload?.snapshot?.scope?.criteria?.[0]?.field !== "sport"
    ) {
      throw new Error(`Portfolio analysis did not build a trusted server-side snapshot before AI configuration validation.\n${JSON.stringify(analysisPayload).slice(0, 500)}`);
    }
    await verifyCardWriteSafety({ baseUrl, dbPath, dataDir }).catch(error => {
      console.error(output.join("").slice(-6000));
      throw error;
    });
  console.log("Card flow HTTP E2E passed: workbench quantity, home thumbnails, portfolio center, financial overview and charts, standalone sale expenses, status transitions, and core card routes.");
  } finally {
    stopServer(serverProcess);
    await removeTempRoot(tempRoot);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
