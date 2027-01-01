const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { _electron: electron } = require("@playwright/test");
const { signInTestPage } = require("./test-account-helpers");

async function checkStudioReviewDialogs(window) {
  await window.goto(new URL("/settings?section=ai#ai-settings", window.url()).href, { waitUntil: "networkidle" });
  const pending = window.getByRole("button", { name: "待确认 1" });
  await pending.click();
  const jobs = window.getByRole("dialog", { name: "展馆图生成任务" });
  await jobs.getByRole("button", { name: "核对", exact: true }).click();
  const review = window.getByRole("dialog", { name: "核对展馆图" });
  await review.getByRole("button", { name: "待采用的展馆图" }).click();
  const zoom = window.locator("dialog.showcase-lightbox");
  await zoom.waitFor();
  for (const [current, previous] of [[zoom, review], [review, jobs], [jobs, pending]]) {
    await window.keyboard.press("Escape");
    await current.waitFor({ state: "hidden" });
    await previous.waitFor();
  }
}

async function checkHistoricalImages(window, userData) {
  const data = path.join(userData, "data");
  const folder = path.join(data, "studio-images");
  fs.mkdirSync(folder, { recursive: true });
  const names = ["history-1.png", "history-2 #.png"];
  const preview = require("../lib/studio-file").studioFilename({
    id: "native-fixture", cardTitle: "Packaged desktop fixture",
    images: [{ id: "native-image", path: "/media/native-fixture.png", rotation: 0 }]
  }) + ".preview";
  const created = [];
  try {
    const oldPreview = "history-3.png.preview";
    for (const name of [...names, preview, oldPreview]) {
      const file = path.join(folder, name);
      fs.copyFileSync(path.join(data, "uploads", "native-fixture.png"), file, fs.constants.COPYFILE_EXCL);
      created.push(file);
    }
    const url = new URL("/settings/data#data-maintenance", window.url()).href;
    await window.goto(url, { waitUntil: "networkidle" });
    await window.getByRole("button", { name: "检查数据健康" }).click();
    await window.getByRole("button", { name: "完整检查图片" }).click();
    await window.getByText(/已检查图片解码/).waitFor();
    await window.locator(".health-result summary").filter({ hasText: "展馆图" }).click();
    await window.getByRole("link", { name: oldPreview, exact: true }).click();
    await window.getByRole("dialog").getByRole("img", { name: oldPreview }).evaluate(img => img.decode());
    await window.keyboard.press("Escape");
    const link = window.getByRole("link", { name: names[1], exact: true });
    await link.click();
    const dialog = window.getByRole("dialog");
    for (const name of [names[1], names[0]]) {
      const image = dialog.getByRole("img", { name, exact: true });
      await image.evaluate(img => img.decode());
      assert.equal(await image.getAttribute("src"), "/api/studio?image=" + encodeURIComponent(name));
      if (name === names[1]) await window.keyboard.press("ArrowLeft");
    }
    await window.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.equal(window.url(), url);
    assert.ok(await link.isVisible());
    const review = window.locator(".health-result p").filter({ hasText: "待确认" }).getByRole("link", { name: "Packaged desktop fixture" });
    await review.click();
    await window.waitForURL("**/cards/native-fixture/edit#studio-image");
    await window.locator("#studio-image").getByRole("button", { name: "采用新图" }).waitFor();
    await checkStudioReviewDialogs(window);
    assert.ok(fs.existsSync(path.join(folder, preview)), "Closing review must keep the pending image.");
  } finally {
    for (const file of created) fs.rmSync(file, { force: true });
  }
}

async function checkPackagedDesktop(executable, version, { env, userData, playerName, query, args = [], electronVersion, dataWorkspace = false }) {
  const logPath = path.join(userData, "logs", "desktop.log");
  const offset = fs.existsSync(logPath) ? fs.readFileSync(logPath, "utf8").length : 0;
  const desktop = await electron.launch({ executablePath: executable, args, env, timeout: 60000 });
  try {
    assert.equal(await desktop.evaluate(({ app }) => app.getVersion()), version);
    const runtimeVersion = await desktop.evaluate(() => process.versions.electron);
    if (electronVersion) assert.equal(runtimeVersion, electronVersion, "Unexpected Electron runtime version.");
    // firstWindow can arrive before the main-process loadURL promise completes.
    // Navigating at that point aborts startup rather than exercising normal use.
    const deadline = Date.now() + 60000;
    let ready = false;
    while (Date.now() < deadline) {
      const log = fs.existsSync(logPath) ? fs.readFileSync(logPath, "utf8").slice(offset) : "";
      assert.ok(!log.includes("Startup failed:"), log);
      if (log.includes("Desktop app boot completed.")) { ready = true; break; }
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    assert.ok(ready, "Packaged desktop did not complete startup.");
    const window = await desktop.firstWindow();
    await window.waitForLoadState("networkidle");
    await signInTestPage(window);
    await window.goto(new URL(window.url()).origin, { waitUntil: "networkidle" });
    await window.getByText(playerName, { exact: true }).first().waitFor({ timeout: 60000 });
    assert.equal(await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible()), false);
    const preferences = await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences());
    if (dataWorkspace) {
      const settings = await window.evaluate(() => window.cardVaultDesktop.getBackupSettings());
      assert.equal(settings.automatic, undefined, "Automatic backup options must not be exposed.");
      assert.equal(await window.evaluate(() => typeof window.cardVaultDesktop.saveAutomaticBackupSettings), "undefined");
    }
    assert.equal(preferences.sandbox, true); assert.equal(preferences.nodeIntegration, false);
    const origin = new URL(window.url()).origin;
    await window.goto(`${origin}/?q=${encodeURIComponent(query)}&sort=yearAsc`, { waitUntil: "networkidle" });
    await window.getByTestId("home-card-grid").locator(".card-item a").first().click();
    await window.locator(".title-row").getByRole("link", { name: "编辑", exact: true }).click();
    await window.getByRole("button", { name: "保存修改", exact: true }).click();
    await window.waitForURL(/success=updated/);
    await window.getByRole("link", { name: "返回上一页", exact: true }).click();
    const isFiltered = url => url.pathname === "/" && url.searchParams.get("q") === query && url.searchParams.get("sort") === "yearAsc";
    await window.waitForURL(isFiltered);
    await window.getByTestId("home-card-grid").locator(".card-item a").first().click();
    for (let attempt = 0; attempt < 2; attempt++) {
      await window.locator(".title-row").getByRole("link", { name: "编辑", exact: true }).click();
      await window.getByRole("link", { name: "取消", exact: true }).click();
    }
    await window.getByRole("link", { name: "返回上一页", exact: true }).click();
    await window.waitForURL(isFiltered);
    if (dataWorkspace) {
      await window.locator('.nav-links a[href="/portfolio"]').click();
      await window.getByTestId("data-counts").waitFor();
      for (const [label, testId] of [["趋势", "data-trends"], ["结构", "data-structure"], ["明细", "data-details"], ["总览", "data-counts"]]) {
        await window.getByRole("link", { name: label, exact: true }).click();
        await window.getByTestId(testId).waitFor();
      }
      await checkHistoricalImages(window, userData);
    }
    return runtimeVersion;
  } finally { await desktop.close(); }
}

module.exports = { checkPackagedDesktop };
