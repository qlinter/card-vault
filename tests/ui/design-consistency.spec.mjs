import { expect, test } from "@playwright/test";
import { withUiDatabase } from "./database-fixture.mjs";

const routes = ["/", "/cards/new", "/cards/ui-card-1", "/cards/ui-card-1/edit", "/portfolio", "/portfolio?tab=trends", "/portfolio?tab=structure", "/portfolio?tab=details", "/portfolio/recap", "/showcase", "/showcase/cards/ui-card-1", "/shares", "/shares/new", "/settings", "/settings/data", "/settings/guide", "/settings/finance-rules", "/collection"];
const family = '"Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", system-ui, sans-serif';

for (const locale of ["zh-CN", "en"]) test(`shared typography, buttons and fields agree across application pages (${locale})`, async ({ page, context }) => {
  test.setTimeout(120000);
  const findings = [];
  await context.addCookies([{ name: "card_vault_ui_locale", value: locale, url: "http://127.0.0.1:3360" }]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const route of routes) {
    await page.goto(route, { waitUntil: "networkidle" });
    await expect(page.locator("body")).toHaveCSS("font-family", family);
    await expect(page.locator("body")).toHaveCSS("font-size", "14px");
    const violations = await page.locator(".btn").evaluateAll(elements => elements.filter(element => element.getClientRects().length && !element.closest(".card-image-rotation-actions")).flatMap(element => {
      const s = getComputedStyle(element), min = parseFloat(s.minHeight);
      const expectedSize = min === 36 ? "13px" : "14px";
      return s.fontFamily !== '"Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", system-ui, sans-serif' || s.fontWeight !== "500" || s.borderRadius !== "8px" || ![36, 40].includes(min) || s.fontSize !== expectedSize ? [{ text: element.textContent.trim().slice(0, 50), font: s.font, radius: s.borderRadius, min }] : [];
    }));
    if (violations.length) findings.push({ route, buttons: violations });
    const fields = await page.locator('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=hidden]):not([type=file]):not([type=color]), select, textarea').evaluateAll(elements => elements.filter(element => element.getClientRects().length && !element.closest(".recap-title-label,.home-summary-grid")).flatMap(element => {
      const s = getComputedStyle(element);
      return s.fontFamily !== '"Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", system-ui, sans-serif' || s.fontSize !== "14px" || s.fontWeight !== "400" ? [{ name: element.getAttribute("name"), font: s.font }] : [];
    }));
    if (fields.length) findings.push({ route, fields });
    const checks = await page.locator('input[type=checkbox], input[type=radio]').evaluateAll(elements => elements.filter(element => element.getClientRects().length).flatMap(element => {
      const s = getComputedStyle(element); return s.width !== "18px" || s.height !== "18px" ? [{ width: s.width, height: s.height }] : [];
    }));
    if (checks.length) findings.push({ route, checks });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), route).toBe(true);
  }
  expect(findings).toEqual([]);
});

test("page and section headings retain their hierarchy in all application themes", async ({ page, context }) => {
  test.setTimeout(120000);
  for (const theme of ["classic", "gallery", "midnight", "archive"]) {
    await context.addCookies([{ name: "card_vault_app_theme", value: theme, url: "http://127.0.0.1:3360" }]);
    for (const route of ["/cards/new", "/shares/new", "/settings", "/settings/data", "/settings/guide", "/portfolio/recap"]) {
      await page.goto(route, { waitUntil: "networkidle" });
      const title = page.locator("h1").filter({ visible: true }).first();
      expect(await title.evaluate(element => parseFloat(getComputedStyle(element).fontSize)), route).toBeGreaterThanOrEqual(28);
      expect(await title.evaluate(element => parseFloat(getComputedStyle(element).fontSize)), route).toBeLessThanOrEqual(36);
      await expect(title).toHaveCSS("font-weight", "700");
      const headings = await page.locator(".settings-section h2,.management-section h2,.recap-panel h2").evaluateAll(elements => elements.filter(element => element.getClientRects().length).map(element => ({ size: getComputedStyle(element).fontSize, weight: getComputedStyle(element).fontWeight })));
      for (const heading of headings) expect(heading, route).toEqual({ size: "18px", weight: "600" });
    }
  }
});

test("collection count, valuation and coverage share a center line", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });
  const summary = page.locator(".collection-summary");
  const toggle = summary.locator(".valuation-visibility-toggle");
  for (const masked of [false, true]) {
    if (masked) await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", String(masked));
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 850 });
      const centers = await summary.locator("h1 span, .valuation-summary-label strong, .valuation-total-item, .valuation-coverage")
        .evaluateAll(nodes => nodes.map(node => {
          const box = node.getBoundingClientRect();
          return box.y + box.height / 2;
        }));
      expect(centers).toHaveLength(4);
      expect(Math.max(...centers) - Math.min(...centers)).toBeLessThan(1);
    }
  }
});

test("collection controls align and compact English pages keep actions inside the window", async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: "card_vault_ui_locale", value: "en", url: baseURL }]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/", { waitUntil: "networkidle" });
  const form = page.locator(".home-filter-form");
  const boxes = await form.locator(":scope > .filters > *, .filter-details > summary").evaluateAll(
    items => items.map(item => item.getBoundingClientRect().toJSON())
  );
  expect(boxes).toHaveLength(4);
  for (let i = 1; i < boxes.length; i++) {
    expect(Math.abs(boxes[i].top - boxes[0].top)).toBeLessThan(1);
    expect(boxes[i].left).toBeGreaterThanOrEqual(boxes[i - 1].right);
  }
  await expect(page.locator(".card-thumb img").first()).toHaveCSS("object-fit", "contain");
  await form.locator(".filter-details > summary").click();
  await expect(form.locator(".filter-details-grid")).toBeVisible();

  for (const route of ["/", "/portfolio/recap", "/shares/ui-share-1/preview", "/shares/ui-share-1/export"]) {
    if (route !== "/") await page.goto(route, { waitUntil: "networkidle" });
    for (const width of [320, 390, 641, 861]) {
      await page.setViewportSize({ width, height: 860 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth), { message: route }).toBeLessThanOrEqual(width);
      const outside = await page.locator(".nav-links a, .recap-representatives button, .title-actions > *, .filter-actions .btn")
        .evaluateAll(elements => elements.filter(el => {
          const rect = el.getBoundingClientRect();
          return rect.width && (rect.left < 0 || rect.right > innerWidth);
        }).map(el => el.textContent));
      expect(outside, route + " at " + width).toEqual([]);
    }
  }
});

for (const locale of ["zh-CN", "en"]) test(`batch fields and long guide text stay inside narrow panels (${locale})`, async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: "card_vault_ui_locale", value: locale, url: baseURL }]);
  await page.setViewportSize({ width: 320, height: 760 });
  await page.goto("/cards/new");
  await page.locator(".entry-tools > summary").click();
  await page.locator(".entry-queue-panel > summary").click();
  const form = page.locator(".entry-queue-import");
  await expect(form).toBeVisible();
  const box = await form.boundingBox();
  for (const field of await form.locator("input, select, button").all()) {
    const control = await field.boundingBox();
    expect(control.x).toBeCloseTo(box.x, 0);
    expect(control.width).toBeCloseTo(box.width, 0);
  }
  await page.goto("/settings/guide");
  const overflow = await page.locator(".user-guide-section p").evaluateAll(nodes =>
    nodes.filter(node => node.scrollWidth > node.clientWidth + 1).map(node => node.textContent.slice(0, 50)));
  expect(overflow).toEqual([]);
});

test("financial rules center the reading column and align the introduction with section text", async ({ page }) => {
  await page.goto("/settings/finance-rules");
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 850 });
    const column = await page.locator(".finance-rules-page").boundingBox();
    expect(column.x + column.width / 2).toBeCloseTo(width / 2, 0);
    const intro = await page.locator(".finance-rules-page > .muted").evaluate(element => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return range.getBoundingClientRect().left;
    });
    const heading = await page.locator(".finance-rules-page h2").first().boundingBox();
    expect(intro).toBeCloseTo(heading.x, 0);
  }
});

test("quarter-turn thumbnails fit both collection layouts without touching adjacent text", async ({ page }) => {
  const id = "thumb-rotation";
  withUiDatabase(db => {
    db.prepare("INSERT INTO Card(id,playerName,cardTitle,sport) VALUES(?,?,?,'Basketball')")
      .run(id, "RotationFixture", "Long title on several lines to exercise compact list rows");
    db.prepare("INSERT INTO CardImage(id,cardId,path,rotation) VALUES(?,?,?,90)").run(id, id, "/media/ui-card-1.webp");
  });
  try {
    await page.goto("/?q=RotationFixture", { waitUntil: "networkidle" });
    const image = page.locator(".card-thumb img").first();
    await expect(image).toHaveClass(/quarter-turn/);
    await expect(image).toHaveCSS("object-fit", "contain");
    for (const layout of ["卡牌视图", "列表视图"]) {
      await page.getByRole("button", { name: layout, exact: true }).click();
      for (const width of [320, 861, 1440]) {
        await page.setViewportSize({ width, height: 850 });
        const delta = await image.evaluate(img => {
          const frame = img.closest(".card-thumb").getBoundingClientRect();
          const photo = img.getBoundingClientRect();
          return Math.max(...["left", "right", "top", "bottom"].map(key => Math.abs(frame[key] - photo[key])));
        });
        expect(delta, layout + " at " + width).toBeLessThan(1);
      }
    }
  } finally {
    withUiDatabase(db => db.prepare("DELETE FROM Card WHERE id=?").run(id));
  }
});

test("matching view switches have matching icon geometry", async ({ page }) => {
  const snapshots = [];
  for (const route of ["/", "/showcase"]) {
    await page.goto(route);
    snapshots.push(await page.locator(".view-mode-toggle button").first().evaluate(element => { const s = getComputedStyle(element); return { width: s.width, height: s.height, radius: s.borderRadius }; }));
  }
  expect(snapshots[0]).toEqual(snapshots[1]);
  expect(snapshots[0]).toEqual({ width: "32px", height: "32px", radius: "8px" });
});

test("primary action text remains readable in every application theme", async ({ page, context }) => {
  function luminance(color) {
    const [r, g, b] = color.match(/[\d.]+/g).slice(0, 3).map(Number).map(value => { const v = value / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
    return .2126 * r + .7152 * g + .0722 * b;
  }
  for (const theme of ["classic", "gallery", "midnight", "archive"]) {
    await context.addCookies([{ name: "card_vault_app_theme", value: theme, url: "http://127.0.0.1:3360" }]);
    await page.goto("/cards/new", { waitUntil: "networkidle" });
    const palette = await page.locator(".btn-primary").first().evaluate(element => { const s = getComputedStyle(element); return [s.color, s.backgroundColor]; });
    const [a, b] = palette.map(luminance);
    expect((Math.max(a, b) + .05) / (Math.min(a, b) + .05), theme).toBeGreaterThanOrEqual(4.5);
  }
});

test("analysis dialog shares UI typography and the SVG close icon", async ({ page }) => {
  await page.route("**/api/ai/portfolio-analysis", route => route.fulfill({ status: 503, json: { error: "Synthetic unavailable response" } }));
  await page.goto("/portfolio", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "组合分析", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "组合分析", exact: true });
  const title = dialog.getByRole("heading", { name: "组合分析", exact: true });
  await expect(title).toHaveCSS("font-family", family); await expect(title).toHaveCSS("font-size", "24px");
  await expect(title).toHaveCSS("font-weight", "600"); await expect(title).toHaveCSS("line-height", "31.2px");
  await expect(dialog.getByRole("button", { name: "关闭组合分析", exact: true }).locator("svg.showcase-icon")).toBeVisible();
});
