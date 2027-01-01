import { test, expect } from "@playwright/test";
import { withUiDatabase as fixture } from "./database-fixture.mjs";

test.afterEach(() => fixture(db => db.prepare(
  "DELETE FROM CardEntryDraft WHERE id LIKE 'draft-directory-%' OR valuesJson LIKE '%Directory switch fixture%'"
).run()));

test("older drafts are searchable and repairable beyond the first eight without exposing notes", async ({ page, request }) => {
  fixture(db => {
    const insert = db.prepare("INSERT INTO CardEntryDraft(id,valuesJson,updatedAt) VALUES(?,?,?)");
    for (let i = 0; i < 12; i++) {
      const date = new Date(Date.UTC(2025, 0, i + 1)).toISOString();
      insert.run("draft-directory-" + i, JSON.stringify({
        playerName: "Draft Directory", cardTitle: i === 0 ? "旧卡 · 100%_Archive" : "Other card " + i,
        notes: "Only visible in editor", queueItemId: i === 0 ? "draft-directory-missing" : undefined
      }), date);
    }
  });
  const result = await request.get("/api/card-entry/drafts?q=100%25_ArchiVE");
  expect(result.ok()).toBeTruthy();
  const { total, items } = await result.json();
  expect(total).toBe(1);
  expect(Object.keys(items[0]).sort()).toEqual(["id", "title", "updatedAt", "version"]);
  expect((await (await request.get("/api/card-entry/drafts?q=Only%20visible%20in%20editor")).json()).total).toBe(0);
  expect((await request.get("/api/card-entry/drafts?page=-2")).status()).toBe(400);
  await page.goto("/cards/new", { waitUntil: "networkidle" });
  const directory = page.locator(".entry-draft-panel");
  await directory.locator("summary").click();
  await expect(directory.locator(".entry-draft-item")).toHaveCount(8);
  await directory.getByRole("button", { name: "下一页" }).click();
  await expect(directory.getByRole("button", { name: "上一页" })).toBeEnabled();
  const search = directory.getByRole("searchbox", { name: "搜索全部草稿" });
  await search.fill("Other card");
  await search.fill("旧卡");
  await expect(directory.locator(".entry-draft-item")).toHaveCount(1);
  await directory.getByRole("link", { name: /100%_Archive/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("恢复草稿");
  await page.getByRole("button", { name: "恢复并继续编辑" }).click();
  await expect(page.locator('[name="cardTitle"]')).toHaveValue("旧卡 · 100%_Archive");
  await expect(page.locator('[name="notes"]')).toHaveValue("Only visible in editor");
});

test("leaving immediately flushes edits and a failed save keeps the current form open", async ({ page }) => {
  await page.goto("/cards/new", { waitUntil: "networkidle" });
  const subject = page.locator('[name="playerName"]');
  const back = page.locator(".entry-page .page-back");
  await page.route("**/api/card-entry/drafts", route => route.fulfill({ status: 503, json: { error: "Save temporarily unavailable" } }));
  await subject.fill("Directory switch fixture");
  await back.click();
  await expect(page.locator(".entry-draft-status")).toContainText("Save temporarily unavailable");
  await expect(subject).toHaveValue("Directory switch fixture");
  await expect(subject).toBeEditable();
  await page.unroute("**/api/card-entry/drafts");
  await page.locator('[name="cardTitle"]').fill("Last change before leaving");
  await back.click();
  await expect(page).toHaveURL(/\/$/);
  const rows = fixture(db => db.prepare("SELECT valuesJson FROM CardEntryDraft WHERE valuesJson LIKE '%Directory switch fixture%'").all());
  expect(rows).toHaveLength(1);
  expect(JSON.parse(rows[0].valuesJson).cardTitle).toBe("Last change before leaving");
});
