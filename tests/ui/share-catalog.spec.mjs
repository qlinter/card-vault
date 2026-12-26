import { expect, test } from "@playwright/test";
import { withUiDatabase as fixture } from "./database-fixture.mjs";

test.beforeEach(() => fixture(db => {
  const insert = db.prepare("INSERT INTO Card(id,playerName,cardTitle,sport,brand,parallel,certNumber,tags,notes) VALUES(?,?,?,?,?,?,?,?,?)");
  db.exec("BEGIN");
  for (let i = 0; i < 106; i++) {
    const id = "ondemand-" + String(i).padStart(3, "0");
    insert.run(id, "Selection " + String(i).padStart(3, "0"), "Edition " + i, i === 105 ? "Trial B" : "Trial A",
      "StudioControl", "Silver " + i, "Code" + i, "LocalTag" + i, "NeverExpose" + i);
  }
  db.exec("COMMIT");
}));
test.afterEach(() => fixture(db => {
  db.exec("DELETE FROM ShareCollection WHERE title='Catalog recovery fixture'; DELETE FROM Card WHERE id LIKE 'ondemand-%'");
}));

const sport = (page, name) => page.locator(".share-sport-group").filter({ has: page.locator("summary > span", { hasText: name }) });
const cards = page => page.locator(".share-card-option");
const query = page => page.locator(".share-card-search input");
const draft = page => page.evaluate(() => {
  const key = Object.keys(localStorage).find(key => key.startsWith("card-vault:share-editor:") && key.endsWith(":new"));
  return key ? JSON.parse(localStorage.getItem(key))?.snapshot : null;
});

test("share details arrive only on demand and cross-sport draft recovery keeps order and edits", async ({ page }) => {
  const requests = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname === "/api/share-catalog") requests.push(request.postDataJSON().input);
  });
  const initial = await page.goto("/shares/new", { waitUntil: "networkidle" });
  expect(await initial.text()).not.toMatch(/ondemand-105|StudioControl|NeverExpose|LocalTag/);
  expect(requests).toEqual([]);
  const summary = page.locator(".share-section-head [role=status]").first();
  await expect(summary).toHaveText(/共 \d+ 张可选 \/ 已选 0 张/);
  const a = sport(page, "Trial A");
  await a.locator(":scope > summary").click();
  await expect(a.locator(".share-card-option")).toHaveCount(48);
  expect(requests.filter(Array.isArray)).toEqual([Array.from({ length: 48 }, (_, i) => "ondemand-" + String(i).padStart(3, "0"))]);
  const first = cards(page).first();
  await first.getByRole("checkbox").check();
  await first.locator(".share-card-overrides summary").click();
  await first.getByLabel("展示标题", { exact: true }).fill("Across groups");
  await first.locator(".share-sort-field input").fill("9");
  await a.locator(":scope > summary").click();
  await query(page).fill("LocalTag105");
  await expect(cards(page)).toHaveCount(1);
  await expect(first).toContainText("Edition 105");
  await first.getByRole("checkbox").check();
  await expect(first.locator(".share-sort-field input")).toHaveValue("10");
  await expect(summary).toHaveText(/匹配 1 \/ \d+ 张，已选 2 张/);
  await first.locator(".share-sort-field input").fill("1");
  await query(page).fill("Code0");
  await expect(first).toContainText("Edition 0");
  await expect(first.getByRole("checkbox")).toBeChecked();
  await expect(first.locator(".share-sort-field input")).toHaveValue("9");
  await page.getByRole("button", { name: "录入原图", exact: true }).click();
  await expect(page.getByRole("button", { name: "录入原图", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(first.getByLabel("展示标题", { exact: true })).toHaveValue("Across groups");
  await expect.poll(async () => (await draft(page))?.drafts["ondemand-000"]?.sortOrder).toBe("9");
  expect(Object.keys((await draft(page)).drafts)).toHaveLength(2);
  expect(requests.filter(Array.isArray).flat()).not.toContain("ondemand-104");

  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: "恢复草稿", exact: true }).click();
  await expect(page.locator('[name="cardIds"]')).toHaveCount(2);
  await page.getByRole("button", { name: "下一步", exact: true }).click();
  const ordered = page.locator(".share-item-card-heading strong");
  await expect(ordered).toHaveText(["Selection 105", "Selection 000"]);
  await page.locator(".share-custom-tools > summary").click();
  await page.getByRole("button", { name: "单卡展示", exact: true }).click();
  await page.locator(".share-item-edit-card").first().getByTitle("下移卡牌", { exact: true }).click();
  await expect(ordered).toHaveText(["Selection 000", "Selection 105"]);
  await page.getByRole("button", { name: "撤销", exact: true }).click();
  await expect(ordered).toHaveText(["Selection 105", "Selection 000"]);
  await page.getByRole("button", { name: "基础内容", exact: true }).click();
  await page.locator('input[name="title"]').fill("Catalog recovery fixture");
  await page.getByRole("button", { name: "确认保存", exact: true }).click();
  await expect(page).toHaveURL(/\/shares\?success=/);
  const saved = fixture(db => db.prepare("SELECT cardId, displayTitle, shareCollectionId FROM ShareCollectionItem WHERE shareCollectionId=(SELECT id FROM ShareCollection WHERE title='Catalog recovery fixture') ORDER BY sortOrder").all());
  expect(saved.map(row => row.cardId)).toEqual(["ondemand-105", "ondemand-000"]);
  expect(saved[1].displayTitle).toBe("Across groups");
  const edit = await page.goto("/shares/" + saved[0].shareCollectionId + "/edit", { waitUntil: "networkidle" });
  const text = await edit.text();
  expect(text).toContain("Edition 105");
  expect(text).not.toMatch(/Edition 104|NeverExpose|LocalTag/);
  await page.getByRole("button", { name: "下一步", exact: true }).click();
  await expect(page.locator(".share-item-card-heading strong")).toHaveText(["Selection 105", "Selection 000"]);
  const preview = await page.request.get("/shares/" + saved[0].shareCollectionId + "/preview");
  expect(await preview.text()).toContain("Across groups");
});

test("refreshing during the autosave delay keeps the latest sort order", async ({ page }) => {
  await page.goto("/shares/new", { waitUntil:"networkidle" });
  await sport(page,"Trial B").locator(":scope > summary").click();
  const item=cards(page).first();
  await item.getByRole("checkbox").check();
  await expect.poll(async () => (await draft(page))?.selectedIds).toEqual(["ondemand-105"]);
  // Stop autosave timers. A real reload must flush the latest input itself.
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now()+1000));
  await item.locator(".share-sort-field input").fill("7");
  expect((await draft(page)).drafts["ondemand-105"].sortOrder).not.toBe("7");
  await page.reload({waitUntil:"domcontentloaded"});
  expect((await draft(page)).drafts["ondemand-105"].sortOrder).toBe("7");
});

test("an interrupted detail or draft read can be retried without losing the stored selection", async ({ page }) => {
  await page.goto("/shares/new", { waitUntil: "networkidle" });
  let failDetail = true;
  await page.route("**/api/share-catalog", route => {
    if (failDetail && Array.isArray(route.request().postDataJSON().input)) {
      failDetail = false;
      return route.fulfill({ status: 503, body: "" });
    }
    return route.continue();
  });
  await sport(page, "Trial B").locator(":scope > summary").click();
  await page.locator(".share-form").getByRole("alert").getByRole("button", { name: "重试" }).click();
  await cards(page).first().getByRole("checkbox").check();
  await expect.poll(async () => (await draft(page))?.selectedIds).toEqual(["ondemand-105"]);
  failDetail = true;
  await page.reload({ waitUntil: "networkidle" });
  await expect(page.locator(".share-form").getByRole("alert")).toContainText("原草稿已保留");
  expect((await draft(page)).selectedIds).toEqual(["ondemand-105"]);
  await page.locator(".share-form").getByRole("alert").getByRole("button", { name: "重试" }).click();
  await page.getByRole("button", { name: "恢复草稿" }).click();
  await expect(page.locator('[name="cardIds"]')).toHaveValue("ondemand-105");
});

test("a changed collection cannot mix pages from different versions", async ({ page }) => {
  await page.goto("/shares/new", { waitUntil: "networkidle" });
  const group = sport(page, "Trial A");
  await group.locator(":scope > summary").click();
  await expect(cards(page)).toHaveCount(48);
  await cards(page).first().getByRole("checkbox").check();
  fixture(db => db.exec("UPDATE Card SET cardTitle='Changed' WHERE id='ondemand-052'"));
  await group.locator(".share-picker-more").click();
  await expect(page.locator(".share-form").getByRole("alert")).toContainText("收藏数据已变化");
  await expect(cards(page)).toHaveCount(48);
  await expect(cards(page).first().getByRole("checkbox")).toBeChecked();
});
