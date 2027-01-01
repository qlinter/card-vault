import { withUiDatabase as fixture } from "./database-fixture.mjs";
import { expect, test } from "@playwright/test";

test("opening, cancelling and choosing local analysis never initiate a provider request", async ({ page }) => {
  const modes = [];
  await page.route("**/api/ai/portfolio-analysis", async route => {
    const { mode } = route.request().postDataJSON();
    modes.push(mode);
    if (mode !== "local") await route.abort();
    else await route.continue();
  });
  await page.goto("/portfolio", { waitUntil: "networkidle" });
  const trigger = page.getByRole("button", { name: "组合分析", exact: true });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "组合分析" });
  await expect(dialog).toContainText("汇总包含私密卡");
  await expect(dialog).toContainText("证书号和筛选值均留在本机");
  await expect(dialog.getByRole("button", { name: "发送汇总并分析" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  expect(modes).toEqual([]);
  await trigger.click();
  await dialog.getByRole("button", { name: "本机分析", exact: true }).click();
  await expect(dialog).toContainText("本机分析，未发送数据");
  await expect(dialog).not.toContainText("未返回完整结果");
  await dialog.getByRole("button", { name: "重新分析" }).click();
  await expect(dialog.getByRole("button", { name: "发送汇总并分析" })).toBeVisible();
  expect(modes).toEqual(["local"]);
});

test("local analysis is readable in English at narrow widths with its evidence expanded", async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: "card_vault_ui_locale", value: "en", url: baseURL }]);
  await page.setViewportSize({ width: 320, height: 810 });
  await page.goto("/portfolio", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Portfolio Analysis", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Analyze locally" }).click();
  await expect(dialog).toContainText("Analyzed on this device. Nothing sent.");
  await expect(dialog.locator("article > details")).toHaveCount(5);
  for (const summary of await dialog.locator("details > summary").all()) await summary.click();
  expect(await dialog.innerText()).not.toMatch(/[\u3400-\u9fff]/u);
  expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("share preflight requires explicit consent for the named private card before submitting", async ({ page }) => {
  fixture(db => {
    db.prepare("INSERT INTO ShareCollection (id, title, slug, theme) VALUES ('privacy-ui','Private review','privacy-ui','classic')").run();
    db.prepare("INSERT INTO ShareCollectionItem (id,shareCollectionId,cardId,sortOrder) VALUES ('privacy-ui-item','privacy-ui','ui-card-3',0)").run();
  });
  try {
    await page.goto("/shares/privacy-ui/export", { waitUntil: "networkidle" });
    const review = page.locator(".share-private-review");
    await expect(review.locator("li")).toHaveText(["Racing Team 27 · 2022 Victory Lap"]);
    const consent = review.getByRole("checkbox");
    await expect(consent).not.toBeChecked();
    const form = page.locator(".share-export-card");
    expect(await form.evaluate(node => node.checkValidity())).toBe(false);
    await form.getByRole("button", { name: "生成分享包" }).click();
    await expect(consent).toBeFocused();
    await consent.check();
    expect(await form.evaluate(node => node.checkValidity())).toBe(true);
    await page.reload();
    await expect(consent).not.toBeChecked();
  } finally {
    fixture(db => db.prepare("DELETE FROM ShareCollection WHERE id='privacy-ui'").run());
  }
});

test("an unfinished independent import resumes through Settings and undoes as one batch", async ({ page, request, baseURL }) => {
  test.setTimeout(150_000);
  const send = async data => {
    const response = await request.post("/api/data-center", { data, headers: { Origin: baseURL } });
    expect(response.ok()).toBe(true);
    return response.json();
  };
  const count = () => fixture(db => db.prepare("SELECT COUNT(*) n FROM Card WHERE playerName='Resume UI'").get().n);
  const headers = ["playerName", "cardTitle", "sport"];
  const job = await send({ action: "preview", policy: "separate", headers,
    mapping: Object.fromEntries(headers.map(key => [key, key])),
    rows: Array.from({ length: 60 }, (_, i) => ["Resume UI", "Card " + i, "Racing"])
  });
  try {
    const partial = await send({ action: "apply", id: job.id });
    expect(partial.counts.applied).toBe(50);
    await page.goto("/settings#data-import", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "继续上次未完成的导入" }).click();
    const batch = page.locator(".import-review");
    await expect(batch.getByText("已完成 50", { exact: true })).toBeVisible();
    await expect(batch.getByRole("button", { name: /重新预演全部/ })).toHaveCount(0);
    await batch.getByRole("button", { name: "仅重新预演未完成行" }).click();
    await batch.getByRole("button", { name: "继续剩余 10 行" }).click();
    await expect(batch.getByText("已完成 60", { exact: true })).toBeVisible();
    expect(count()).toBe(60);
    await batch.getByRole("button", { name: "撤销本批次" }).click();
    await batch.getByRole("button", { name: "确认撤销" }).click();
    await expect(batch.getByRole("status")).toContainText("正在撤销");
    await batch.getByRole("button", { name: "完成当前批次后暂停" }).click();
    await expect(batch.getByRole("status")).toContainText("已暂停", { timeout: 60_000 });
    expect(count()).toBe(10);
    await page.reload({ waitUntil: "networkidle" });
    await page.getByRole("button", { name: "查看未完成的撤销" }).click();
    await expect(batch.getByRole("button", { name: /继续剩余|确认导入/ })).toHaveCount(0);
    await batch.getByRole("button", { name: "继续撤销" }).click();
    await batch.getByRole("button", { name: "确认撤销" }).click();
    await expect(batch.getByText("已撤销 60", { exact: true })).toBeVisible({ timeout: 30_000 });
    expect(count()).toBe(0);
  } finally {
    fixture(db => {
      db.prepare("DELETE FROM BulkJob WHERE id=?").run(job.id);
      db.prepare("DELETE FROM Card WHERE playerName='Resume UI'").run();
    });
  }
});
