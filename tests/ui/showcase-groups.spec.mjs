import { expect, test } from "@playwright/test";
import { withUiDatabase as fixture } from "./database-fixture.mjs";

const brand = "ArcticBrandFixture";
const parallel = "SapphireVersionFixture";
test.beforeEach(() => fixture(db => {
  const insert = db.prepare("INSERT INTO Card(id,playerName,cardTitle,sport,brand,parallel) VALUES(?,?,?,'ShowcaseFixture',?,?)");
  db.exec("BEGIN");
  for (let i = 1; i <= 105; i++) {
    insert.run("wall-group-" + i, "Archive " + i, "Collectors edition " + i, brand, i >= 104 ? parallel : null);
  }
  insert.run("wall-group-extra", "Archive 104", "Other edition", "AnotherBrand", null);
  db.exec("COMMIT");
}));
test.afterEach(() => fixture(db => db.exec("DELETE FROM Card WHERE id LIKE 'wall-group-%'")));

test("brand and parallel filters agree across the wall, single cards, gallery and group photos", async ({ page }) => {
  await page.goto("/showcase?q=" + parallel);
  await expect(page.locator(".showcase-card")).toHaveCount(2);
  await expect(page.locator('.showcase-chip[title="Archive 104"] .showcase-chip-count')).toHaveText("1");
  expect(await page.request.get("/api/immersive?q=" + parallel).then(response => response.json()))
    .toMatchObject({ ids: ["wall-group-104", "wall-group-105"] });
  await page.locator(".showcase-card").first().click();
  await expect(page.locator(".showcase-position")).toHaveText("1 / 2");
  await page.locator('a[href*="wall-group-105"]').first().click();
  await expect(page.locator(".showcase-position")).toHaveText("2 / 2");
  await page.goto("/showcase/group-photo?q=" + parallel);
  await expect(page.locator(".group-card-thumb")).toHaveCount(2);
  await page.goto("/showcase?q=" + brand);
  await expect(page.locator(".showcase-summary")).toContainText("105");
  await expect(page.locator(".showcase-card")).toHaveCount(48);
});

for (const width of [1440, 320]) test("group paging and search keep the card filter at " + width + "px", async ({ page, context, baseURL }) => {
  const en = width === 320;
  if (en) await context.addCookies([{ name: "card_vault_ui_locale", value: "en", url: baseURL }]);
  await page.setViewportSize({ width, height: 920 });
  const html = await page.goto("/showcase?q=" + brand + "&page=2", { waitUntil: "networkidle" });
  expect(await html.text()).not.toContain('<option value="Archive ');
  await expect(page.locator(".showcase-search-input")).toHaveAccessibleName(
    en ? /subject.*brand.*parallel/ : /搜索卡牌主体.*品牌.*平行版本/
  );
  const groups = page.locator(".showcase-groups");
  const open = () => groups.getByRole("button", { name: en ? /Find groups/ : "查找分组" }).click();
  await open();
  const names = groups.locator(".showcase-chip[title]");
  await expect(names).toHaveCount(48);
  if (en) {
    const pager = await groups.locator(".showcase-group-pages").boundingBox();
    expect(pager.y + pager.height).toBeLessThanOrEqual(920);
  } else {
    await expect(groups.getByRole("searchbox")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(groups.locator(".showcase-group-toggle")).toBeFocused();
    await expect(groups.getByRole("searchbox")).toHaveCount(0);
    await page.keyboard.press("Enter");
    await expect(groups.getByRole("searchbox")).toBeFocused();
  }
  if (!en) await page.route("**/api/showcase/groups?**", route => route.fulfill({ status: 503, body: "" }), { times: 1 });
  await groups.getByRole("button", { name: en ? "Next" : "下一页" }).click();
  if (!en) await groups.getByRole("alert").getByRole("button", { name: "重试" }).click();
  await expect(names.first()).toHaveAttribute("title", "Archive 49");
  await groups.getByRole("searchbox").fill("Unmatched");
  await expect(groups).toContainText(en ? "No matching groups" : "没有匹配的分组");
  await groups.getByRole("searchbox").fill("ARCHIVE 10");
  await expect(names).toHaveCount(7);
  const card = groups.locator('[title="Archive 104"]');
  await expect(card.locator(".showcase-chip-count")).toHaveText("1");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await card.click();
  await expect(page.locator(".showcase-card")).toHaveCount(1);
  const params = new URL(page.url()).searchParams;
  expect(params.get("q")).toBe(brand);
  expect(params.get("group")).toBe("Archive 104");
  expect(params.has("page")).toBe(false);
  await open();
  await expect(groups.locator('.showcase-chip[aria-current="true"]')).toHaveAttribute("title", "Archive 104");
  await expect(groups.locator(".showcase-group-pages")).toContainText("3 / 3");
});
