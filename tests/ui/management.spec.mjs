import { withUiDatabase as fixture } from './database-fixture.mjs';
import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
const productVersion = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).version;
test.beforeEach(() => fixture(db => {
  db.prepare("INSERT INTO Card(id,playerName,cardTitle,sport,tags,notes) VALUES('management-ui','卡牌数量','备注','Basketball','公开,标签','保存')").run();
  db.prepare("INSERT INTO CardImage(id,cardId,path) VALUES('management-ui-image','management-ui','/media/ui-card-1.webp')").run();
}));
test.afterEach(() => fixture(db => { db.exec("DELETE FROM Card WHERE id='management-ui' OR playerName='Import UI'; DELETE FROM ShareCollection WHERE id='more-actions-ui'; DELETE FROM BulkJob; DELETE FROM CollectionPlan WHERE title='UI wishlist'; DELETE FROM CollectionTaskState WHERE id LIKE 'management-ui:%';"); }));
for (const locale of ["zh", "en"]) {
  test(`home portfolio navigation preserves applied scope and sorting (${locale})`, async ({ page, context }, testInfo) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    if (locale === "en") await context.addCookies([{ name: "card_vault_ui_locale", value: "en", url: "http://127.0.0.1:3360" }]);
    fixture(db => {
      const insert = db.prepare("INSERT INTO Card(id,playerName,cardTitle,sport,team) VALUES(?,'Import UI',?,'Basketball','A&B / 队')");
      for (let i = 0; i < 25; i++) insert.run(`portfolio-scope-${i}`, `Scoped ${i}`);
    });
    const labels = locale === "en"
      ? { all: "View portfolio statistics", filtered: "View filtered portfolio statistics", badge: "Filtered", back: "Back to results", count: "All Cards" }
      : { all: "查看组合统计", filtered: "查看筛选组合统计", badge: "已筛选", back: "返回筛选结果", count: "全部卡牌" };
    await page.goto("/?sort=yearAsc", { waitUntil: "networkidle" });
    const advanced = page.locator(".filter-details");
    const disclosure = advanced.locator("summary");
    await expect(disclosure).toHaveAccessibleName(locale === "en" ? "More Filters" : "更多筛选");
    await expect(disclosure).toHaveText(locale === "en" ? "More Filters" : "更多筛选");
    await expect(advanced).not.toHaveAttribute("open", "");
    await expect(page.getByRole("link", { name: labels.all, exact: true })).toHaveAttribute("href", "/portfolio?sort=yearAsc");
    await expect(page.locator(".nav-links a")).toHaveText(locale === "en"
      ? ["Collection", "Showcase", "Statistics"]
      : ["收藏", "展示", "统计"]);
    const query = new URLSearchParams({ q: "Import UI", team: "A&B / 队", isAutograph: "false", sort: "yearAsc" });
    await page.goto(`/?${query}`, { waitUntil: "networkidle" });
    await expect(advanced).toHaveAttribute("open", "");
    await disclosure.click();
    await expect(advanced.locator('[name="isAutograph"]')).toBeHidden();
    await expect(advanced.locator('[name="isAutograph"]')).toHaveValue("false");
    await disclosure.press("Enter");
    await expect(advanced.locator('[name="isAutograph"]')).toBeVisible();
    await expect(page.getByTestId("home-card-grid").locator(".card-item")).toHaveCount(24);
    const link = page.getByRole("link", { name: labels.filtered, exact: true });
    // Statistics follows applied results even through an automatic keyword change.
    const homeSearch = page.locator('input[name="q"]');
    await homeSearch.fill("No match");
    await expect(link).toHaveAttribute("href", /q=No\+match/);
    await homeSearch.fill("Import UI");
    await homeSearch.press("Enter");
    await expect(link).toHaveAttribute("href", `/portfolio?${query}`);
    for (const width of [1440, 1100]) {
      await page.setViewportSize({ width, height: 1000 });
      const primaryTops = await page.locator(".home-filter-form > .filters > *").evaluateAll(items => items.map(item => item.getBoundingClientRect().top));
      expect(primaryTops).toHaveLength(3);
      expect(Math.max(...primaryTops) - Math.min(...primaryTops)).toBeLessThan(2);
      await expect(page.locator(".collection-summary")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      const actions = page.getByTestId("home-filter-actions");
      const rectangles = await actions.locator(".filter-main-actions > *, .filter-display-actions > *").evaluateAll(elements => elements.map(element => {
        const rect = element.getBoundingClientRect();
        return { center: rect.y + rect.height / 2, right: rect.right };
      }));
      expect(Math.max(...rectangles.map(item => item.center)) - Math.min(...rectangles.map(item => item.center))).toBeLessThan(2);
      expect(Math.max(...rectangles.map(item => item.right))).toBeLessThanOrEqual(width);
    }
    await page.screenshot({ path: testInfo.outputPath(`filtered-home-${locale}.png`), animations: "disabled" });
    await link.click();
    await expect(page.getByText(labels.badge, { exact: true })).toBeVisible();
    await expect(page.getByTestId("data-counts")).toContainText(locale === "en" ? /All Cards\s*25/ : /全部卡牌\s*25/);
    if (locale === "en") {
      await expect(page.getByText("No financial records.", { exact: true })).toBeVisible();
      await expect(page.getByRole("link", { name: "View reasons", exact: true })).toHaveCount(4);
    }
    await page.screenshot({ path: testInfo.outputPath(`filtered-portfolio-${locale}.png`), animations: "disabled" });
    await page.getByRole("link", { name: labels.back, exact: true }).click();
    expect(new URL(page.url()).searchParams.toString()).toBe(query.toString());
    await expect(page.locator(".home-page")).toBeVisible();
    await expect(page.locator('.home-page input[name="q"]')).toHaveValue("Import UI");
    await expect(page.locator('.home-page select[name="sort"]')).toHaveValue("yearAsc");
    await page.goto("/?q=no-matching-scope", { waitUntil: "networkidle" });
    await page.getByRole("link", { name: labels.filtered, exact: true }).click();
    await expect(page.getByText(labels.badge, { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: labels.back, exact: true })).toHaveAttribute("href", "/?q=no-matching-scope");
    await page.goto("/portfolio", { waitUntil: "networkidle" });
    await expect(page.getByText(labels.badge, { exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: labels.back, exact: true })).toHaveCount(0);
  });
}
test("language switches leave dictionary-like user content unchanged", async ({ page }) => {
  await page.goto("/?q=卡牌数量", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "选择语言" }).click(); await page.getByRole("menuitemradio", { name: "English" }).click();
  const card = page.getByTestId("home-card-grid"); await expect(card.getByRole("heading", { name: "卡牌数量" })).toBeVisible(); await expect(card.getByText("备注", { exact: true })).toBeVisible(); await expect(card.getByText("公开", { exact: true })).toBeVisible();
  await card.locator("a").click(); await expect(page.getByRole("heading", { level: 1 })).toContainText("卡牌数量");
  await page.goto("/cards/management-ui/edit", { waitUntil: "networkidle" });
  await expect(page.locator('[name="playerName"]')).toHaveValue("卡牌数量"); await expect(page.locator('[name="cardTitle"]')).toHaveValue("备注");
  await page.getByRole("button", { name: "Choose language" }).click(); await page.getByRole("menuitemradio", { name: "简体中文" }).click(); await expect(page.locator('.entry-page > form [name="notes"]')).toHaveValue("保存");
});

test("CSV download respects selection across pages and the public filter", async ({ page }) => {
  fixture(db => {
    const insert = db.prepare("INSERT INTO Card(id,playerName,cardTitle,sport,visibility) VALUES(?,'Import UI',?,'Basketball',?)");
    for (let i = 0; i < 26; i++) insert.run(`selected-${String(i).padStart(2, '0')}`, `Selected ${i}`, i === 0 ? "private" : "public");
  });
  await page.goto("/?q=Import+UI&export=1", { waitUntil: "networkidle" });
  const rows = page.getByTestId("home-card-grid").locator(".card-item");
  await expect(rows).toHaveCount(24);
  await rows.first().getByRole("checkbox").check();
  await page.getByTestId("home-load-more").click();
  await expect(rows).toHaveCount(26);
  await rows.last().getByRole("checkbox").check();
  const ids = JSON.parse(await page.locator('input[name="ids"]').inputValue());
  expect(ids).toHaveLength(2);
  const downloadedText = async () => {
    const ready = page.waitForEvent("download");
    await page.getByRole("combobox", { name: "文件格式" }).selectOption("csv");
    await page.getByRole("button", { name: /^导出(当前结果|选中卡牌)$/ }).click();
    const download = await ready;
    const stream = await download.createReadStream();
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    return Buffer.concat(chunks).toString("utf8");
  };
  const csv = await downloadedText();
  expect(csv.trim().split(/\r?\n/)).toHaveLength(3);
  for (const id of ids) expect(csv).toContain(`"${id}"`);
  await page.getByLabel("仅导出公开档案").check();
  const publicCsv = await downloadedText();
  expect(publicCsv).not.toContain('"selected-00"');
  expect(publicCsv).not.toContain('"notes"');
  await page.getByRole("button", { name: "清空选择", exact: true }).click();
  expect((await downloadedText()).trim().split(/\r?\n/)).toHaveLength(26); // 25 public cards + header
});
test("failed edit retains fields, choices and newly selected images", async ({ page }) => {
  await page.goto("/cards/management-ui/edit", { waitUntil: "networkidle" });
  await page.locator(".card-optional-fields").filter({ has: page.locator('[name="gradingLink"]') }).locator("summary").click();
  await page.locator(".card-optional-fields").filter({ has: page.locator('[name="isRookie"]') }).locator("summary").click();
  await page.locator('[name="playerName"]').fill("输入保留测试"); await page.locator('[name="gradingLink"]').fill("ftp://example.test/cert"); await page.locator('[name="isRookie"]').check();
  await page.locator('[name="images"]').setInputFiles({ name: "selected.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64") });
  await page.getByRole("button", { name: "保存修改", exact: true }).click();
  await expect(page.locator(".note-error")).toContainText("http 或 https"); await expect(page.locator('[name="playerName"]')).toHaveValue("输入保留测试"); await expect(page.locator('[name="isRookie"]')).toBeChecked(); expect(await page.locator('[name="images"]').evaluate(input => input.files.length)).toBe(1);
  expect(fixture(db => db.prepare("SELECT playerName FROM Card WHERE id='management-ui'").get().playerName)).toBe("卡牌数量");
});

test("returning to filtered cards skips an edit even when it was missing from session storage", async ({ page }) => {
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "card-vault-navigation-v1" && location.pathname.endsWith("/edit")) return;
      return original.call(this, key, value);
    };
  });
  await page.goto("/?q=卡牌数量&sort=yearAsc", { waitUntil: "networkidle" });
  await page.getByTestId("home-card-grid").locator(".card-item a").first().click();
  await page.locator(".page-heading").getByRole("link", { name: "编辑", exact: true }).click();
  await page.getByRole("button", { name: "保存修改", exact: true }).click();
  await expect(page).toHaveURL(/success=updated/);
  await page.getByRole("link", { name: "返回上一页", exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === "/" && url.searchParams.get("q") === "卡牌数量" && url.searchParams.get("sort") === "yearAsc");
  await expect(page.locator('input[name="q"]')).toHaveValue("卡牌数量");
});

test("a direct card link with a return target never restores an unrelated filter", async ({ page }) => {
  await page.goto("/?q=Racing", { waitUntil: "networkidle" });
  const returnTo = "/?q=卡牌数量&sort=yearDesc";
  await page.goto("/cards/management-ui?returnTo=" + encodeURIComponent(returnTo), { waitUntil: "networkidle" });
  await page.getByRole("link", { name: "返回上一页", exact: true }).click();
  await expect(page).toHaveURL(url => decodeURIComponent(url.pathname + url.search) === returnTo);
});

for (const blockedStorage of [false, true]) {
  test(`Back after editing returns to filtered cards, including reload and unavailable storage (${blockedStorage})`, async ({ page }) => {
    if (blockedStorage) await page.addInitScript(() => { Storage.prototype.getItem = () => { throw new Error("storage disabled"); }; Storage.prototype.setItem = () => { throw new Error("storage disabled"); }; });
    const query = new URLSearchParams({ q: "卡牌数量", sort: "yearAsc", collectionStatus: "holding" });
    await page.goto(`/?${query}`, { waitUntil: "networkidle" });
    await page.getByTestId("home-card-grid").locator(".card-item a").first().click();
    await page.locator(".title-row").getByRole("link", { name: "编辑", exact: true }).click();
    await page.locator('.entry-page > form [name="notes"]').fill("完成编辑后应回到筛选结果");
    await page.getByRole("button", { name: "保存修改", exact: true }).click();
    await expect(page).toHaveURL(/success=updated/);
    await page.reload({ waitUntil: "networkidle" });
    await page.getByRole("link", { name: "返回上一页", exact: true }).click();
    await expect(page).toHaveURL(url => url.pathname === "/" && [...query].every(([key, value]) => url.searchParams.get(key) === value) && url.searchParams.size === query.size);
    await expect(page.locator('[name="q"]')).toHaveValue("卡牌数量");
    await expect(page.getByTestId("home-card-grid").locator(".card-item")).toHaveCount(1);
    expect(fixture(db => db.prepare("SELECT notes FROM Card WHERE id='management-ui'").get().notes)).toBe("完成编辑后应回到筛选结果");
  });
}

for (const blockedStorage of [false, true]) test(`cancelled repeated edits are skipped while ordinary detail navigation returns one step (${blockedStorage})`, async ({ page, baseURL }) => {
  if (blockedStorage) await page.addInitScript(() => { Storage.prototype.getItem = () => { throw new Error("storage disabled"); }; Storage.prototype.setItem = () => { throw new Error("storage disabled"); }; });
  await page.goto("/?q=卡牌数量", { waitUntil: "networkidle" });
  await page.getByTestId("home-card-grid").locator(".card-item a").first().click();
  for (let attempt = 0; attempt < 2; attempt++) {
    await page.locator(".title-row").getByRole("link", { name: "编辑", exact: true }).click();
    await page.getByRole("link", { name: "取消", exact: true }).click();
  }
  await page.getByRole("link", { name: "返回上一页", exact: true }).click();
  await expect(page).toHaveURL(new URL("/?q=卡牌数量", baseURL).href);
  await page.getByTestId("home-card-grid").locator(".card-item a").first().click();
  await page.getByRole("link", { name: "返回上一页", exact: true }).click();
  await expect(page).toHaveURL(new URL("/?q=卡牌数量", baseURL).href);
});
test("failed financial record preserves entered values and leaves history unchanged", async ({ page }) => {
  await page.goto("/cards/management-ui", { waitUntil: "networkidle" });
  await page.getByRole('button', { name: '新增财务记录', exact: true }).click();
  await page.getByRole('combobox', { name: '录入类型', exact: true }).selectOption('sale');
  const form = page.locator("#financial-add-record form:visible");
  await form.locator('[name="amount"]').fill("12.34");
  await form.locator('[name="quantity"]').fill("50");
  await form.locator('[name="occurredAt"]').fill("2026-09-01");
  await form.locator('[name="notes"]').fill("保留这笔未提交记录");
  await form.getByRole("button", { name: "保存交易" }).click();
  await expect(form.getByRole("alert")).toBeVisible();
  await expect(form.locator('[name="kind"]')).toHaveValue("sale");
  await expect(form.locator('[name="amount"]')).toHaveValue("12.34");
  await expect(form.locator('[name="quantity"]')).toHaveValue("50");
  await expect(form.locator('[name="notes"]')).toHaveValue("保留这笔未提交记录");
  expect(fixture(db => db.prepare("SELECT COUNT(*) n FROM CardTransaction WHERE cardId='management-ui'").get().n)).toBe(0);
});
test("import preview applies a card and a confirmed undo removes it", async ({ page }) => {
  await page.goto("/settings/data", { waitUntil: "networkidle" });
  await page.locator("#data-import > summary").click();
  await page.getByLabel("选择文件").setInputFiles({ name: "cards.csv", mimeType: "text/csv", buffer: Buffer.from("playerName,cardTitle,sport\nImport UI,00123,Basketball") });
  await page.getByRole("button", { name: "建立导入预演" }).click(); await expect(page.getByRole("heading", { name: "批次预演与结果" })).toBeVisible();
  const preview = page.getByRole("button", { name: "建立导入预演" });
  const apply = page.getByRole("button", { name: "确认导入", exact: true });
  await page.getByLabel("重复卡牌").selectOption("update");
  await expect(apply).toHaveCount(0);
  await preview.click();
  await expect(apply).toBeEnabled();
  const mapping = page.locator(".import-mapping-grid select").first();
  await mapping.selectOption("");
  await expect(apply).toHaveCount(0);
  await mapping.selectOption("playerName");
  await preview.click();
  await apply.click(); await expect(page.locator("tbody tr").first()).toContainText("已完成");
  await page.getByLabel("重复卡牌").selectOption("skip");
  await expect(apply).toHaveCount(0);
  expect(fixture(db => db.prepare("SELECT cardTitle FROM Card WHERE playerName='Import UI'").get().cardTitle)).toBe("00123");
  await page.getByRole("button", { name: "撤销本批次" }).click(); await page.getByRole("button", { name: "确认撤销" }).click(); await expect(page.locator("tbody tr").first()).toContainText("已撤销");
  expect(fixture(db => db.prepare("SELECT COUNT(*) n FROM Card WHERE playerName='Import UI'").get().n)).toBe(0);
});
test("wishlist budget persists and reminders can be snoozed", async ({ page }, testInfo) => {
  await page.goto("/collection", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "新增心愿", exact: true }).click();
  await page.getByLabel("心愿名称 *", { exact: true }).fill("UI wishlist"); await page.getByLabel("预算（可选）", { exact: true }).fill("88.25"); await page.getByRole("button", { name: "添加心愿" }).click(); await expect(page.getByText("UI wishlist", { exact: true })).toBeVisible();
  await expect(page.locator(".scout-wish .record-status")).toHaveCount(0);
  fixture(db => db.exec("UPDATE Card SET collectionStatus='listed',updatedAt='2025-01-01T00:00:00.000Z' WHERE id='management-ui'; UPDATE CardTracking SET statusStartedAt='2025-01-01T00:00:00.000Z' WHERE cardId='management-ui'"));
  await page.goto("/portfolio?tab=details&kind=quality&q=卡牌数量", { waitUntil: "networkidle" });
  await page.locator(".collection-follow-up-toggle").click();
  const task = page.locator(".management-task").filter({ hasText: "卡牌数量" }).first(); await task.getByRole("button", { name: "延后 7 天" }).click();
  await page.reload({ waitUntil: "networkidle" });
  await page.locator(".collection-follow-up-toggle").click();
  expect(fixture(db => db.prepare("SELECT budgetMinor FROM CollectionPlan WHERE title='UI wishlist'").get().budgetMinor)).toBe(8825);
  expect(fixture(db => db.prepare("SELECT status FROM CollectionTaskState WHERE id LIKE 'management-ui:%'").get().status)).toBe("snoozed");
  await page.getByLabel("显示已处理").check();
  await expect(page.locator(".management-task small").filter({ hasText: "已延后" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("plans-with-data.png"), fullPage: true });
  await page.getByRole("button", { name: "选择语言" }).click();
  await page.getByRole("menuitemradio", { name: "English" }).click();
  await page.goto("/collection", { waitUntil: "networkidle" });
  await expect(page.locator(".scout-wish .record-status")).toHaveCount(0);
  await page.goto("/portfolio?tab=details&kind=quality&q=卡牌数量", { waitUntil: "networkidle" });
  await page.locator(".collection-follow-up-toggle").click();
  await page.getByLabel("Show handled reminders").check();
  await expect(page.locator(".management-task small").filter({ hasText: "Snoozed" })).toBeVisible();
});

test("management titles follow the locale and Settings owns the shared user guide", async ({ page }) => {
  await page.goto("/settings/data", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("备份与数据");
  await expect(page.getByLabel("修改字段")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "预演批量修改" })).toHaveCount(0);
  await page.getByRole("button", { name: "选择语言" }).click();
  await page.getByRole("menuitemradio", { name: "English" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Backup & data");
  await page.goto("/collection", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Goals & search");
  await expect(page.locator('.scout-page > .panel h2')).toHaveText(["Wishlist", "Cross-site search"]);
  await expect(page.getByLabel("Enable local digest notifications")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Help", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Choose language" }).click();
  await page.getByRole("menuitemradio", { name: "简体中文" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("目标 & 寻卡");
  await expect(page.locator('.scout-page > .panel h2')).toHaveText(["心愿单", "跨站查询"]);
  await expect(page.getByText("当前没有待整理项目。", { exact: true })).toHaveCount(0);
  await page.goto("/settings", { waitUntil: "networkidle" });
  await page.locator('.settings-help-toggle').click();
  await page.getByRole('link', { name: '使用说明', exact: true }).click();
  await expect(page).toHaveURL(/settings\/guide$/);
  await expect(page.locator("#plans")).toContainText("不与心愿或卡牌建立关联");
  await expect(page.locator(".user-guide-index a")).toHaveCount(10);
  await page.getByRole("button", { name: "选择语言" }).click();
  await page.getByRole("menuitemradio", { name: "English" }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('User guide');
  expect(await page.locator(".user-guide-page").innerText()).not.toMatch(/[\u3400-\u9fff]/u);
  await page.getByRole("link", { name: "Detailed financial calculation rules" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Financial calculation rules");
});

test("incomplete portfolio data links to the affected card and preserves the filter", async ({ page }) => {
  await page.goto("/portfolio?q=卡牌数量", { waitUntil: "networkidle" });
  await page.getByRole("link", { name: /待完善数据/ }).click();
  const note = page.getByTestId("data-details");
  const link = note.locator('a[href^="/cards/management-ui?"]');
  await expect(link).toBeVisible();
  await expect(note).toContainText("缺成本记录");
  await expect(note).toContainText("缺少估值");
  await link.click();
  await page.waitForURL(/\/cards\/management-ui\?/);
  const url = new URL(page.url());
  expect(url.pathname).toBe("/cards/management-ui");
  const back = new URL(url.searchParams.get("returnTo"), "http://localhost");
  expect(back.searchParams.get("q")).toBe("卡牌数量");
  expect(back.searchParams.get("tab")).toBe("details");
  expect(back.searchParams.get("kind")).toBe("quality");
});

test("Settings groups data management and fits the minimum Windows window", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 760 });
  await page.goto("/settings", { waitUntil: "networkidle" });
  await expect(page.locator(".nav-links").getByRole("link", { name: "统计", exact: true })).toHaveAttribute("href", "/portfolio");
  await expect(page.locator(".settings-groups > .settings-section")).toHaveText(["账户与安全", "主题", "备份与数据", "AI", "财务"]);
  await expect(page.locator('.settings-help-toggle')).toHaveText(`帮助与版本v${productVersion}`);
  await page.getByRole("button", { name: "展开备份与数据", exact: true }).click();
  await expect(page).toHaveURL(/settings$/);
  await expect(page.getByRole("heading", { name: "备份与恢复", exact: true })).toBeVisible();
  await expect(page.locator('.data-subsections > section h3').first()).toBeVisible();
  await expect(page.locator('.data-tool > summary strong')).toHaveText(['导入表格', '导出表格', '存储与检查']);
  await expect(page.locator(".data-tool[open]")).toHaveCount(0);
  await page.locator("#data-export > summary").click();
  await expect(page.locator('.header-settings[aria-current="page"]')).toHaveAccessibleName("设置");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(page.getByRole("heading", { name: "最近批次", exact: true })).toHaveCount(0);
  await expect(page.locator(".selection-actions button")).toHaveCount(0);
  await page.getByLabel("仅导出公开档案").check();
  await page.getByRole("button", { name: "收起备份与数据", exact: true }).click();
  await expect(page.getByLabel("仅导出公开档案")).toBeHidden();
  await page.getByRole("button", { name: "展开备份与数据", exact: true }).click();
  await expect(page.getByLabel("仅导出公开档案")).toBeChecked();
  await page.goto("/data-center", { waitUntil: "networkidle" });
  await expect(page).toHaveURL(/settings\/data$/);
});

test("home and showcase view choices preserve cards, filters and page reloads", async ({ page }) => {
  for (const [url, container] of [["/?q=卡牌数量", '[data-testid="home-card-grid"]'], ["/showcase?q=Jordan", ".showcase-views"]]) {
    await page.goto(url, { waitUntil: "networkidle" });
    const cards = page.locator(container);
    const links = await cards.locator("a").evaluateAll(items => items.map(item => item.getAttribute("href")));
    await page.getByRole("button", { name: "列表视图", exact: true }).click();
    await expect(cards).toHaveClass(/is-list/);
    expect(await cards.locator("a").evaluateAll(items => items.map(item => item.getAttribute("href")))).toEqual(links);
    await page.reload({ waitUntil: "networkidle" });
    await expect(cards).toHaveClass(/is-list/);
    expect(new URL(page.url()).searchParams.get("q")).toBeTruthy();
    if (url.startsWith("/?")) {
      const href = await cards.locator(".card-link").first().getAttribute("href");
      await cards.locator(".card-body").first().click();
      await expect(page).toHaveURL(new URL(href, page.url()).href);
      await page.getByRole("link", { name: "返回上一页", exact: true }).click();
      await expect(page.locator(container)).toHaveClass(/is-list/);
    }
    await page.getByRole("button", { name: "卡牌视图", exact: true }).click();
    await expect(cards).not.toHaveClass(/is-list/);
  }
});

test("view switching works when preference storage is blocked", async ({ page }) => {
  await page.addInitScript(() => { Storage.prototype.getItem = () => { throw new Error("blocked"); }; Storage.prototype.setItem = () => { throw new Error("blocked"); }; });
  await page.goto("/?q=卡牌数量", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "列表视图", exact: true }).click();
  await expect(page.getByTestId("home-card-grid")).toHaveClass(/is-list/);
  await page.getByRole("button", { name: "卡牌视图", exact: true }).click();
  await expect(page.getByTestId("home-card-grid")).not.toHaveClass(/is-list/);
});

for (const mode of ["list", "grid"]) {
  test(`export ${mode} card info restores collection filters, loaded cards and selection`, async ({ page }) => {
    fixture(db => { const insert = db.prepare("INSERT INTO Card(id,playerName,cardTitle,sport,tags) VALUES(?,?,?,'Basketball','')"); for (let i=0;i<26;i++) insert.run("export-return-"+i, "Import UI", "Return card "+i); });
    await page.goto("/?q=Import+UI&export=1", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: mode === "list" ? "列表视图" : "卡牌视图", exact: true }).click();
    const rows = page.getByTestId("home-card-grid").locator(".card-item");
    await expect(rows).toHaveCount(24);
    await page.getByTestId("home-load-more").click();
    await expect(rows).toHaveCount(26);
    await page.getByLabel("仅导出公开档案").check();
    await rows.last().getByRole("checkbox").check();
    await expect(page.locator(".collection-export-heading p")).toHaveText("已选 1 张");
    const info = rows.last().locator("a");
    const destination = await info.getAttribute("href");
    await info.click();
    await expect(page).toHaveURL(/\/cards\/export-return-/);
    const returnTo = new URL(page.url()).searchParams.get("returnTo");
    expect(returnTo).toContain("q=Import+UI");
    expect(returnTo).toContain("export=1");
    const back = page.getByRole("link", { name: "返回上一页", exact: true });
    await expect(back).toHaveAttribute("href", returnTo);
    await back.click();
    await expect(page).toHaveURL("http://127.0.0.1:3360" + returnTo);
    await expect(rows).toHaveCount(26);
    await expect(page.getByLabel("仅导出公开档案")).toBeChecked();
    await expect(page.getByRole("button", { name: mode === "list" ? "列表视图" : "卡牌视图", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(rows.last().getByRole("checkbox")).toBeChecked();
    await expect(rows.last().locator("a")).toHaveAttribute("href", destination);
    await page.reload({ waitUntil: "networkidle" });
    await expect(rows).toHaveCount(26);
    await expect(rows.last().getByRole("checkbox")).toBeChecked();
    await expect(page.locator('input[name="q"]').first()).toHaveValue("Import UI");
  });
}

test("wishlist list opens its editor on demand and retains drafts and failed deletions", async ({ page }) => {
  await page.goto("/collection", { waitUntil: "networkidle" });
  const editor = page.locator(".wish-editor");
  const displaySection = page.locator(".wish-list");
  const newButton = page.getByRole("button", { name: "新增心愿", exact: true });
  await expect(editor).toHaveCount(0);
  await expect(page.locator(".wish-list-toggle")).toHaveCount(0);
  const header = page.locator(".wish-header");
  expect((await newButton.boundingBox()).y).toBeLessThan((await displaySection.boundingBox()).y);
  await expect(header.getByRole("heading")).toHaveText("心愿单");
  await newButton.click();
  await page.getByLabel("心愿名称 *", { exact: true }).fill("UI wishlist");
  await page.getByRole("button", { name: "关闭录入", exact: true }).click();
  await expect(editor).toHaveCount(0);
  await newButton.click();
  await expect(page.getByLabel("心愿名称 *", { exact: true })).toHaveValue("UI wishlist");
  await page.getByRole("button", { name: "添加心愿", exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(displaySection.getByText("UI wishlist", { exact: true })).toBeVisible();
  await displaySection.getByRole("button", { name: "编辑", exact: true }).click();
  await expect(page.getByLabel("心愿名称 *", { exact: true })).toHaveValue("UI wishlist");
  await expect(editor.getByRole("heading")).toHaveText("编辑心愿");
  const deleteWish = displaySection.locator('.scout-wish').filter({ hasText: 'UI wishlist' }).getByRole("button", { name: "删除", exact: true });
  page.once("dialog", dialog => dialog.dismiss());
  await deleteWish.click();
  await expect(displaySection.getByText("UI wishlist", { exact: true })).toBeVisible();
  await page.route("**/api/scout", async route => {
    if (route.request().method() === "POST" && route.request().postDataJSON().action === "wish-delete") {
      await route.fulfill({ status: 400, json: { error: "删除失败，请重试。" } });
    } else await route.continue();
  });
  page.once("dialog", dialog => dialog.accept());
  await deleteWish.click();
  await expect(page.locator(".scout-page").getByRole("alert")).toContainText("删除失败，请重试。");
  await expect(page.getByLabel("心愿名称 *", { exact: true })).toHaveValue("UI wishlist");
  await expect(displaySection.getByText("UI wishlist", { exact: true })).toBeVisible();
  await page.unroute("**/api/scout");
  page.once("dialog", dialog => dialog.accept());
  await deleteWish.click();
  await expect(displaySection.getByText("UI wishlist", { exact: true })).toHaveCount(0);
  await expect(editor).toHaveCount(0);
  expect(fixture(db => db.prepare("SELECT COUNT(*) n FROM CollectionPlan WHERE title='UI wishlist'").get().n)).toBe(0);
  await newButton.click();
  await expect(page.getByLabel("心愿名称 *", { exact: true })).toHaveValue("");
  await page.getByRole("button", { name: "关闭录入", exact: true }).click();
  await page.reload({ waitUntil: "networkidle" });
  await expect(displaySection.getByText("UI wishlist", { exact: true })).toHaveCount(0);
});

test("share inline actions keep equal fonts, alignment and targeted deletion", async ({ page }, testInfo) => {
  fixture(db => db.prepare("INSERT INTO ShareCollection(id,title,slug,theme) VALUES('more-actions-ui','Inline actions UI','more-actions-ui','classic')").run());
  await page.setViewportSize({ width: 1100, height: 760 });
  await page.goto("/shares", { waitUntil: "networkidle" });
  const share = page.locator(".share-list-item").filter({ hasText: "Inline actions UI" });
  const actions = share.locator(".share-list-actions > .btn, .share-list-actions > form > .btn");
  await expect(actions).toHaveText(["预览", "编辑", "导出", "删除"]);
  await expect(share.getByRole("button", { name: "删除", exact: true })).toBeVisible();
  await expect(share.locator("details")).toHaveCount(0);
  const fonts = await actions.evaluateAll(elements => elements.map(element => { const style = getComputedStyle(element); return [style.fontFamily, style.fontSize, style.fontWeight, style.lineHeight].join("|"); }));
  expect(new Set(fonts).size).toBe(1);
  const bounds = await actions.evaluateAll(elements => elements.map(element => { const rect = element.getBoundingClientRect(); return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }; }));
  for (const [index, rect] of bounds.entries()) {
    expect(rect.y).toBe(bounds[0].y);
    expect(rect.height).toBe(bounds[0].height);
    expect(rect.x).toBeGreaterThanOrEqual(index ? bounds[index - 1].x + bounds[index - 1].width : 0);
    expect(rect.x + rect.width).toBeLessThanOrEqual(1100);
  }
  await page.screenshot({ path: testInfo.outputPath("share-inline-actions.png"), fullPage: true });
  await page.getByRole("button", { name: "选择语言" }).click();
  await page.getByRole("menuitemradio", { name: "English" }).click();
  await expect(actions).toHaveText(["Preview", "Edit", "Export", "Delete"]);
  expect(await share.innerText()).not.toMatch(/[\u3400-\u9fff]/u);
  const deleteButton = share.getByRole("button", { name: "Delete", exact: true });
  await deleteButton.focus();
  await page.keyboard.press("Enter");
  const confirm = share.getByRole("dialog");
  await expect(confirm).toContainText("Inline actions UI");
  await expect(confirm).toContainText("0 cards");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(confirm).not.toBeVisible();
  await expect(share).toHaveCount(1);
  await deleteButton.click();
  await confirm.getByRole("button", { name: "Delete collection" }).click();
  await expect(share).toHaveCount(0);
  expect(fixture(db => db.prepare("SELECT COUNT(*) n FROM ShareCollection WHERE id='more-actions-ui'").get().n)).toBe(0);
  expect(fixture(db => db.prepare("SELECT COUNT(*) n FROM ShareCollection WHERE id='ui-share-1'").get().n)).toBe(1);
});
