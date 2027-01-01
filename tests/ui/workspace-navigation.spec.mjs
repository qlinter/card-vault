import { expect, test } from "@playwright/test";
import { withUiDatabase } from "./database-fixture.mjs";

for (const locale of ["zh-CN", "en"]) test(`main navigation stays on the right and in place across workspaces (${locale})`, async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: "card_vault_ui_locale", value: locale, url: baseURL }]);
  const extraRequests = [];
  page.on("request", request => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/showcase/cards/") || pathname === "/api/home-overview") extraRequests.push(pathname);
  });
  await page.goto("/", { waitUntil: "networkidle" });
  const nav = page.locator(".nav-links");
  await expect(nav.locator("a")).toHaveText(locale === "en" ? ["Collection", "Showcase", "Statistics"] : ["收藏", "展示", "统计"]);
  const positions = new Map();
  for (const [path, selector] of [["/", ".cards-grid"], ["/showcase", ".showcase-grid"], ["/portfolio", ".overview-digest"], ["/", ".cards-grid"]]) {
    if (positions.size) await nav.locator(`[href="${path}"]`).click();
    await expect(page.locator(selector)).toBeVisible();
    await expect(nav.locator('[aria-current="page"]')).toHaveAttribute("href", path);
    for (const width of [320, 390, 641, 768, 1100, 1440, 1920]) {
      await page.setViewportSize({ width, height: 800 });
      const boxes = await page.locator(".topbar-inner").evaluate(bar => {
        const rect = selector => bar.querySelector(selector).getBoundingClientRect().toJSON();
        return { brand: rect(".brand"), nav: rect("nav"), tools: rect(".header-utilities"), overflow: bar.scrollWidth - bar.clientWidth };
      });
      const { nav: links, tools, brand } = boxes;
      expect(boxes.overflow, path + " at " + width).toBeLessThanOrEqual(1);
      if (width > 640) {
        expect(links.left).toBeGreaterThan(brand.right);
        expect(tools.left - links.right).toBeGreaterThanOrEqual(8);
        expect(tools.left - links.right).toBeLessThanOrEqual(16);
        expect(links.y).toBeCloseTo(tools.y, 0);
        if (width >= 1100) expect(links.left).toBeGreaterThan(width / 2);
      } else {
        expect(links.top).toBeGreaterThanOrEqual(tools.bottom);
        expect(links.right).toBeCloseTo(tools.right, 0);
      }
      if (positions.has(width)) expect(links.x).toBeCloseTo(positions.get(width), 0);
      positions.set(width, links.x);
    }
  }
  expect(extraRequests).toEqual([]);
});

test("revisiting Collection refreshes filter options after a write", async ({ page }) => {
  const options = page.locator('.home-filter-form select[name="brand"] option');
  await page.goto("/");
  await expect(options).not.toHaveCount(0);
  const id = "navigation-option";
  try {
    await page.locator('.nav-links a[href="/showcase"]').click();
    await expect(page.locator(".showcase-grid")).toBeVisible();
    withUiDatabase(db => db.prepare("INSERT INTO Card(id,playerName,cardTitle,sport,brand) VALUES(?, 'Test', 'Test', 'Golf', 'NewNavigationBrand')").run(id));
    await page.locator('.nav-links a[href="/"]').click();
    await expect(options.filter({ hasText: "NewNavigationBrand" })).toHaveCount(1);
    withUiDatabase(db => db.prepare("UPDATE Card SET brand = 'UpdatedNavigationBrand' WHERE id=?").run(id));
    await page.reload();
    await expect(options.filter({ hasText: "UpdatedNavigationBrand" })).toHaveCount(1);
    await expect(options.filter({ hasText: "NewNavigationBrand" })).toHaveCount(0);
  } finally {
    withUiDatabase(db => db.prepare("DELETE FROM Card WHERE id=?").run(id));
  }
});

test("cached statistics match the scoped digest, refresh reminders and recover from period save errors", async ({ page, request, baseURL }) => {
  const query = "q=NavSummaryFixture";
  const state = async () => (await request.get("/api/home-overview?tasks=1&" + query)).json();
  const post = data => request.post("/api/collection-management", { headers: { Origin: baseURL }, data });
  const initial = (await state()).cadence;
  const period = page.getByRole("combobox", { name: "统计周期" });
  const overview = page.locator(".home-overview-grid");
  const check = async (cadence, counts) => {
    await expect(period).toHaveValue(cadence);
    await expect(overview).toHaveAttribute("aria-busy", "false");
    const { digest } = await state();
    expect([digest.newCards, digest.sales, digest.valuations]).toEqual(counts);
    await expect(overview.locator(".overview-metrics strong")).toHaveText(counts.map(String));
  };
  try {
    withUiDatabase(db => {
      const insert = db.prepare("INSERT INTO Card(id,playerName,cardTitle,sport,collectionStatus,createdAt,updatedAt) VALUES(?,'NavSummaryFixture','Card','Golf',?,?,?)");
      const past = "2025-01-01T00:00:00.000Z";
      insert.run("nav-digest-a", "listed", past, past);
      insert.run("nav-digest-b", "holding", Date.parse("2026-09-05T00:00Z"), past);
      insert.run("nav-digest-c", "holding", "2026-08-15T00:00:00.000Z", past);
      db.prepare("UPDATE CardTracking SET statusStartedAt=? WHERE cardId='nav-digest-a'").run(past);
      const transaction = db.prepare("INSERT INTO CardTransaction(id,cardId,kind,amountMinor,currency,quantity,occurredAt,provenance) VALUES(?,'nav-digest-c',?,100,'CNY',?,?,'ui-test')");
      transaction.run("nav-buy", "purchase", 2, "2026-08-15T00:00:00.000Z");
      transaction.run("nav-sale", "sale", 1, "2026-08-19T00:00:00.000Z");
      db.exec("INSERT INTO CardValuation(id,cardId,amountMinor,currency,valuedAt,source,provenance) VALUES('nav-price','nav-digest-b',200,'CNY','2026-09-06T00:00:00.000Z','个人估计','ui-test')");
    });
    expect((await post({ action: "settings", digestCadence: "weekly" })).ok()).toBe(true);
    await page.goto("/portfolio?" + query);
    await check("weekly", [1, 0, 1]);
    await expect(overview).toContainText("待跟进 1");
    await period.selectOption("monthly");
    await check("monthly", [2, 1, 1]);
    const { id, fingerprint } = (await state()).tasks.find(t => t.kind === "listed");
    expect((await post({ action: "task", id, fingerprint, status: "done" })).ok()).toBe(true);
    await page.reload();
    await check("monthly", [2, 1, 1]);
    await expect(overview).not.toContainText("待跟进");
    await page.route("**/api/collection-management", route => route.fulfill({ status: 503 }), { times: 1 });
    await period.selectOption("weekly");
    await expect(overview.getByRole("alert")).toBeVisible();
    await check("monthly", [2, 1, 1]);
  } finally {
    await post({ action: "settings", digestCadence: initial });
    withUiDatabase(db => db.exec("DELETE FROM CollectionTaskState WHERE id='nav-digest-a:listed'; DELETE FROM Card WHERE id IN ('nav-digest-a','nav-digest-b','nav-digest-c')"));
  }
});
