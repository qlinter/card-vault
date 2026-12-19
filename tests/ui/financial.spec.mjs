import { withUiDatabase as fixtureDb } from './database-fixture.mjs';
import { expect, test } from "@playwright/test";

test.beforeEach(() => fixtureDb((db) => {
  db.exec("DELETE FROM ExchangeRate; DELETE FROM FinancialSettings;");
  db.prepare("INSERT INTO Card (id, playerName, cardTitle, sport, holdingQuantity) VALUES ('finance-ui', 'Finance Player', 'Single-currency transactions', 'Basketball', 0)").run();
}));
test.afterEach(() => fixtureDb((db) => {
  db.prepare("DELETE FROM Card WHERE id='finance-ui'").run();
  db.exec("DELETE FROM ExchangeRate; DELETE FROM FinancialSettings;");
}));

test("holding comparison shows end-of-day cost and quoted value on one scale", async ({ page }) => {
  fixtureDb(db => db.exec(`
    INSERT INTO CardTransaction(id,cardId,kind,amountMinor,currency,quantity,occurredAt,provenance)
    VALUES ('cmp-buy','finance-ui','purchase',20000,'CNY',2,'2026-01-01T00:00:00.000Z','manual'),
           ('cmp-sale','finance-ui','sale',17000,'CNY',1,'2026-03-01T00:00:00.000Z','manual');
    INSERT INTO CardValuation(id,cardId,amountMinor,currency,valuedAt,source,provenance)
    VALUES ('cmp-quote','finance-ui',10000,'CNY','2026-02-01T00:00:00.000Z','个人估计','manual'),
           ('cmp-update','finance-ui',15000,'CNY','2026-02-15T00:00:00.000Z','个人估计','manual');
    UPDATE Card SET holdingQuantity=1 WHERE id='finance-ui';
  `));
  await page.goto("/cards/finance-ui", { waitUntil: "networkidle" });
  await page.locator(".financial-chart-details > summary").click();
  const chart = page.locator(".holding-comparison");
  await expect(chart.getByRole("img")).toHaveCount(1);
  await expect(chart.getByRole("combobox")).toHaveCount(0);
  await expect(chart.locator("time")).toHaveAttribute("datetime", "2026-03-01");
  await expect(chart.locator(".holding-readout dd")).toHaveText(["CNY 100.00", "CNY 150.00"]);
  await expect(chart.locator(".holding-cost path")).toHaveAttribute("d", /^M.+ H.+ V.+ H.+ V/);
  await expect(chart.locator(".holding-value path")).toHaveAttribute("d", /^ M.+ L.+ H.+ V/);
  await page.locator(".financial-charts-grid").screenshot({ path: "logs/holding-comparison-desktop.png" });
  await expect(chart.locator(".holding-value circle")).toHaveCount(3);
  const tooltip = chart.getByRole("tooltip");
  await chart.locator(".holding-value circle").first().hover();
  await expect(tooltip.locator("strong")).toHaveText("2026-02-01");
  await expect(tooltip.locator("dd")).toHaveText(["CNY 200.00", "CNY 200.00", "2"]);
  await chart.locator(".holding-value circle").last().hover();
  await expect(tooltip.locator("dd")).toHaveText(["CNY 100.00", "CNY 150.00", "1"]);
  await chart.screenshot({ path: "logs/holding-point-tooltip.png" });
  await chart.getByRole("heading").hover();
  await expect(tooltip).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 760 });
  await expect(chart.locator(".holding-lines text").filter({ hasText: "2026-03-01" })).toBeVisible();
  expect(await chart.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await chart.screenshot({ path: "logs/holding-comparison-mobile.png" });
  await chart.getByRole("img").focus();
  await page.keyboard.press("ArrowLeft");
  await expect(tooltip.locator("strong")).toHaveText("2026-02-15");
  expect(await tooltip.evaluate(el => {
    const rect = el.getBoundingClientRect(), plot = el.parentElement.getBoundingClientRect();
    return rect.left >= plot.left - 1 && rect.right <= plot.right + 1;
  })).toBe(true);
  await page.keyboard.press("Escape");
  await expect(tooltip).toHaveCount(0);
  await page.getByRole("button", { name: "选择语言" }).click();
  await page.getByRole("menuitemradio", { name: "English" }).click();
  await expect(chart.getByRole("heading")).toHaveText("Holding Cost and Value");
  await expect(chart.locator("time")).toHaveText("As of 2026-03-01");
});

test("a full sale connects the previous holding directly to zero on both lines", async ({ page }) => {
  fixtureDb(db => db.exec(`
    INSERT INTO CardTransaction(id,cardId,kind,amountMinor,currency,quantity,occurredAt,provenance)
    VALUES ('buy','finance-ui','purchase',20000,'CNY',2,'2026-01-01T00:00:00.000Z','manual'),
           ('partial','finance-ui','sale',17000,'CNY',1,'2026-02-01T00:00:00.000Z','manual'),
           ('last-sale','finance-ui','sale',18000,'CNY',1,'2026-03-01T00:00:00.000Z','manual');
    INSERT INTO CardValuation(id,cardId,amountMinor,currency,valuedAt,source,provenance)
    VALUES ('quote','finance-ui',15000,'CNY','2026-01-01T00:00:00.000Z','个人估计','manual');
    UPDATE Card SET collectionStatus='sold', holdingQuantity=0 WHERE id='finance-ui';
  `));
  await page.goto("/cards/finance-ui", { waitUntil: "networkidle" });
  await page.locator(".financial-chart-details > summary").click();
  const chart = page.locator(".holding-comparison");
  for (const line of [".holding-cost", ".holding-value"]) {
    await expect(chart.locator(`${line} path`)).toHaveAttribute("d", /^M[^ ]+ H[^ ]+ V[^ ]+ L[^ ]+$/);
  }
  await expect(chart.locator(".holding-readout dd")).toHaveText(["CNY 0.00", "CNY 0.00"]);
  await chart.screenshot({ path: "logs/holding-sold-line.png" });
  await chart.locator(".holding-value circle").last().hover();
  await expect(chart.getByRole("tooltip").locator("dd")).toHaveText(["CNY 0.00", "CNY 0.00", "0"]);
});

test("a single record date shows one cost marker without inventing a valuation", async ({ page }) => {
  fixtureDb(db => db.exec(`
    INSERT INTO CardTransaction(id,cardId,kind,amountMinor,currency,quantity,occurredAt,provenance)
    VALUES ('first-buy','finance-ui','purchase',9000,'CNY',1,'2026-01-01T00:00:00.000Z','manual');
    UPDATE Card SET holdingQuantity=1 WHERE id='finance-ui';
  `));
  await page.goto("/cards/finance-ui", { waitUntil: "networkidle" });
  await page.locator(".financial-chart-details > summary").click();
  const chart = page.locator(".holding-comparison");
  await expect(chart.locator(".holding-lines text").filter({ hasText: "2026-01-01" })).toHaveCount(1);
  await expect(chart.locator(".holding-cost circle")).toBeVisible();
  await expect(chart.locator(".holding-value circle")).toHaveCount(0);
  await expect(chart.locator(".holding-readout dd")).toHaveText(["CNY 90.00", "暂无估值"]);
  await chart.locator(".holding-cost circle").hover();
  await expect(chart.getByRole("tooltip").locator("dd")).toHaveText(["CNY 90.00", "暂无估值", "1"]);
});

async function revealHistory(page) {
  const history = page.locator(".financial-history-details");
  await expect(history).toBeVisible();
  if (await history.getAttribute("open") === null) await history.locator(":scope > summary").click();
}

async function openComposer(page, type, navigate = true) {
  if (navigate) await page.goto("/cards/finance-ui", { waitUntil: "networkidle" });
  await page.getByRole('button', { name: '新增财务记录', exact: true }).click();
  await page.getByRole('combobox', { name: '录入类型', exact: true }).selectOption(({ "交易": "purchase", "售出": "sale", "费用": "expense", "估值": "valuation" })[type]);
  return page.locator("#financial-add-record form:visible");
}

test("valuation sources use four equal options with clear labels in both languages", async ({ page }) => {
  for (const [index, source] of ["个人估计", "卡淘", "eBay", "Others"].entries()) {
    const form = await openComposer(page, "估值");
    const select = form.locator('[name="source"]');
    await expect(select.locator(":scope > option")).toHaveText(["个人估值", "卡淘成交", "eBay成交", "Others"]);
    await expect(select.locator("optgroup")).toHaveCount(0);
    await select.selectOption(source);
    await form.locator('[name="amount"]').fill(String(100 + index));
    await form.locator('[name="valuedAt"]').fill(`2026-09-0${index + 1}`);
    await form.getByRole("button", { name: "保存估值" }).click();
    await expect.poll(() => fixtureDb(db => db.prepare("SELECT COUNT(*) n FROM CardValuation WHERE cardId='finance-ui' AND source=?").get(source).n)).toBe(1);
    const saved = page.locator(".financial-timeline-valuation").first();
    await revealHistory(page);
  await saved.getByRole("button", { name: "编辑", exact: true }).click();
    await expect(saved.locator(".financial-record-context")).toContainText(["个人估值", "卡淘成交", "eBay成交", "Others"][index]);
  }
  expect(fixtureDb(db => db.prepare("SELECT source FROM CardValuation WHERE cardId='finance-ui' ORDER BY valuedAt").all().map(row => row.source))).toEqual(["个人估计", "卡淘", "eBay", "Others"]);
  await page.getByRole("button", { name: "选择语言" }).click();
  await page.getByRole("menuitemradio", { name: "English" }).click();
  await page.getByRole('button', { name: 'Add Financial Record', exact: true }).click();
  await page.getByRole('combobox', { name: 'Record type', exact: true }).selectOption('valuation');
  await expect(page.locator('#financial-add-record form:visible [name="source"] > option')).toHaveText(["Personal Valuation", "KaTao Sale", "eBay Sale", "Others"]);
});

for (const locale of ["zh", "en"]) {
  test(`card details retain Finance editing without duplicate toolbar links (${locale})`, async ({ page, context }) => {
    if (locale === "en") await context.addCookies([{ name: "card_vault_ui_locale", value: "en", url: "http://127.0.0.1:3360" }]);
    const label = locale === "en" ? "Finance" : "财务";
    const returnTo = "/?q=Finance&collectionStatus=holding&sort=newest";
    const detailHref = `/cards/finance-ui?returnTo=${encodeURIComponent(returnTo)}`;
    await page.goto(detailHref, { waitUntil: "networkidle" });
    await expect(page.locator("#financial-history").getByRole("heading", { name: label, exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: locale === "en" ? "Financial History" : "财务历史", exact: true })).toHaveCount(0);
    await expect(page.locator(".title-row").getByRole("link", { name: label, exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: locale === "en" ? "Back" : "返回上一页", exact: true })).toHaveAttribute("href", returnTo);
    await page.locator(".title-row").getByRole("link", { name: locale === "en" ? "Edit" : "编辑", exact: true }).click();
    await expect(page.locator(".title-row").getByRole("link", { name: label, exact: true })).toHaveCount(0);
    await expect(page.getByText(locale === "en" ? "Financial records are managed separately from card details" : "财务记录已从卡牌资料中分离", { exact: true })).toHaveCount(0);
    const cancel = page.getByRole("link", { name: locale === "en" ? "Cancel" : "取消", exact: true });
    await expect(cancel).toHaveAttribute("href", detailHref);
    await cancel.click();
    await page.locator(".financial-history-actions").getByRole("button", { name: locale === "en" ? "Add Financial Record" : "新增财务记录", exact: true }).click();
    await page.getByRole('combobox', { name: locale === 'en' ? 'Record type' : '录入类型', exact: true }).selectOption('purchase');
    await expect(page.locator("#financial-add-record")).toBeVisible();
  });
}

test("consecutive transactions without a page reload receive different submission identifiers", async ({ page }) => {
  for (const count of [1, 2]) {
    const form = await openComposer(page, "交易", count === 1);
    await form.locator('[name="amount"]').fill("10");
    await form.locator('[name="occurredAt"]').fill("2026-01-01");
    await form.getByRole("button", { name: "保存交易" }).click();
    await expect(page.locator(".financial-key-metrics > div").first()).toContainText(`${count} 张`);
  }
  const rows = fixtureDb((db) => db.prepare("SELECT externalKey FROM CardTransaction WHERE cardId='finance-ui'").all());
  expect(rows).toHaveLength(2);
  expect(rows[0].externalKey).toBeTruthy();
  expect(rows[0].externalKey).not.toBe(rows[1].externalKey);
});

test("transaction amounts are complete without a checkbox and historical unknowns resolve when edited", async ({ page }, testInfo) => {
  fixtureDb(db => {
    db.exec("INSERT INTO CardTransaction(id,cardId,kind,amountMinor,currency,quantity,occurredAt,provenance,amountKnown) VALUES('unknown-purchase','finance-ui','purchase',10000,'CNY',1,'2026-01-01T00:00:00.000Z','manual',0); UPDATE Card SET holdingQuantity=1 WHERE id='finance-ui';");
    db.exec("INSERT INTO CardValuation(id,cardId,amountMinor,currency,valuedAt,source,provenance) VALUES('known-quote','finance-ui',15000,'CNY','2026-02-01T00:00:00.000Z','个人估计','manual');");
  });
  const form = await openComposer(page, "交易");
  await expect(form.locator('[name="amountUnknown"]')).toHaveCount(0);
  await form.locator('[name="amount"]').fill("0");
  await form.locator('[name="occurredAt"]').fill("2026-01-02");
  // An older form or draft must not reintroduce the retired flag.
  await form.evaluate(element => {
    const input = document.createElement("input");
    input.type = "hidden"; input.name = "amountUnknown"; input.value = "on";
    element.append(input);
  });
  await form.getByRole("button", { name: "保存交易" }).click();
  await expect.poll(() => fixtureDb(db => db.prepare("SELECT holdingQuantity FROM Card WHERE id='finance-ui'").get().holdingQuantity)).toBe(2);
  expect(fixtureDb(db => db.prepare("SELECT amountMinor,amountKnown FROM CardTransaction WHERE cardId='finance-ui' AND id<>'unknown-purchase'").get())).toEqual({ amountMinor: 0, amountKnown: 1 });
  expect(fixtureDb(db => db.prepare("SELECT amountKnown FROM CardTransaction WHERE id='unknown-purchase'").get().amountKnown)).toBe(0);
  const record = page.locator(".financial-timeline-transaction").filter({ has: page.locator('time[datetime="2026-01-01"]') });
  await revealHistory(page);
  await record.getByRole("button", { name: "编辑", exact: true }).click();
  const editor = record.locator("form.financial-form");
  await expect(editor.locator('[name="amountUnknown"]')).toHaveCount(0);
  await expect(editor.locator('[name="amount"]')).toHaveValue("");
  await editor.locator('[name="notes"]').fill("Only the note changed");
  await editor.getByRole("button", { name: "保存修改", exact: true }).click();
  await expect.poll(() => fixtureDb(db => db.prepare("SELECT notes,amountMinor,amountKnown FROM CardTransaction WHERE id='unknown-purchase'").get())).toEqual({notes:"Only the note changed",amountMinor:10000,amountKnown:0});
  await page.goto("/cards/finance-ui");
  await revealHistory(page);
  await record.getByRole("button", { name: "编辑", exact: true }).click();
  await editor.locator('[name="amount"]').fill("120");
  await editor.getByRole("button", { name: "保存修改", exact: true }).click();
  await expect.poll(() => fixtureDb(db => db.prepare("SELECT amountKnown FROM CardTransaction WHERE id='unknown-purchase'").get().amountKnown)).toBe(1);
  await expect(page.locator(".financial-key-metrics")).toContainText("CNY 120.00");
  await expect(page.locator(".financial-key-metrics")).toContainText("+CNY 180.00");
  await testInfo.attach("transaction-without-incomplete-option", { body: await page.locator("#financial-history").screenshot(), contentType: "image/png" });
});

test("editing an unknown purchase keeps a closed card's profit pending until an explicit zero", async ({page}) => {
  fixtureDb(db => db.exec(`
    UPDATE Card SET collectionStatus='sold' WHERE id='finance-ui';
    INSERT INTO CardTransaction(id,cardId,kind,amountMinor,currency,quantity,occurredAt,provenance,amountKnown)
    VALUES('pending-buy','finance-ui','purchase',0,'CNY',1,'2026-01-01T00:00:00Z','manual',0),
          ('pending-sale','finance-ui','sale',30000,'CNY',1,'2026-02-01T00:00:00Z','manual',1);`));
  const record = page.locator(".financial-timeline-transaction").filter({has:page.locator('time[datetime="2026-01-01"]')});
  const editor = record.locator("form.financial-form");
  async function edit() {
    await page.goto("/cards/finance-ui");
    await revealHistory(page);
    await record.getByRole("button",{name:"编辑",exact:true}).click();
  }
  await edit();
  await expect(editor.locator('[name="amount"]')).toHaveValue("");
  await editor.locator('[name="source"]').fill("Archive");
  await editor.getByRole("button",{name:"保存修改",exact:true}).click();
  await expect.poll(() => fixtureDb(db => db.prepare("SELECT amountKnown,source FROM CardTransaction WHERE id='pending-buy'").get())).toEqual({amountKnown:0, source:"Archive"});
  await expect(page.locator(".financial-key-metrics").filter({hasText:"+CNY 300.00"})).toHaveCount(0);
  await edit();
  await editor.locator('[name="amount"]').fill("0");
  await editor.getByRole("button",{name:"保存修改",exact:true}).click();
  await expect.poll(() => fixtureDb(db => db.prepare("SELECT amountKnown FROM CardTransaction WHERE id='pending-buy'").get().amountKnown)).toBe(1);
  await expect(page.locator(".financial-key-metrics")).toContainText("+CNY 300.00");
});

async function saveRate(page, rate = "7") {
  await page.goto("/settings", { waitUntil: "networkidle" });
  const settings = page.locator("#financial-settings");
  await settings.getByRole("button", { name: "展开财务" }).click();
  await settings.locator('[name="rate"]').fill(rate);
  await settings.locator('[name="effectiveDate"]').fill("2026-01-01");
  await settings.locator('[name="source"]').fill("UI manual reference");
  await settings.getByRole("button", { name: "保存汇率" }).click();
  await expect(settings.getByRole("status")).toHaveText("已保存。");
  return settings;
}

test("editing a historical transaction keeps amounts omitted from the simplified form", async ({ page }) => {
  const paymentsJson = '[{"currency":"USD","amountMinor":"10000"}]';
  fixtureDb(db => {
    db.prepare("INSERT INTO CardTransaction(id,cardId,kind,amountMinor,currency,quantity,occurredAt,provenance,paymentsJson) VALUES('historical-payment','finance-ui','purchase',10000,'CNY',1,'2026-01-01T00:00:00.000Z','manual',?)").run(paymentsJson);
    db.exec("UPDATE Card SET holdingQuantity=1 WHERE id='finance-ui'");
  });
  await page.goto("/cards/finance-ui", { waitUntil: "networkidle" });
  const record = page.locator(".financial-timeline-transaction").first();
  await revealHistory(page);
  await record.getByRole("button", { name: "编辑", exact: true }).click();
  const editor = record.locator("form.financial-form");
  await expect(editor.locator('[name="secondaryAmount"]')).toHaveCount(0);
  await editor.locator('[name="currency"]').selectOption("USD");
  // Delay a frame until after the correction, making stale failure restoration observable.
  await page.evaluate(() => {
    const original = window.requestAnimationFrame.bind(window), cancel = window.cancelAnimationFrame.bind(window);
    const held = new Map();
    let next = -1000;
    window.requestAnimationFrame = callback => { held.set(--next, callback); return next; };
    window.cancelAnimationFrame = id => { if (!held.delete(id)) cancel(id); };
    window.releaseFinancialFrames = () => {
      window.requestAnimationFrame = original;
      window.cancelAnimationFrame = cancel;
      for (const callback of held.values()) original(callback);
      held.clear();
      delete window.releaseFinancialFrames;
    };
  });
  await editor.getByRole("button", { name: "保存修改", exact: true }).click();
  await expect(editor.getByRole("alert")).toContainText("不能直接更改币种");
  await editor.locator('[name="currency"]').selectOption("CNY");
  await editor.locator('[name="notes"]').fill("Keep historical amounts");
  await page.evaluate(async () => {
    window.releaseFinancialFrames();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await expect(editor.locator('[name="currency"]')).toHaveValue("CNY");
  await editor.getByRole("button", { name: "保存修改", exact: true }).click();
  await expect.poll(() => fixtureDb(db => db.prepare("SELECT notes FROM CardTransaction WHERE id='historical-payment'").get().notes)).toBe("Keep historical amounts");
  const saved = fixtureDb(db => db.prepare("SELECT amountMinor,currency,paymentsJson FROM CardTransaction WHERE id='historical-payment'").get());
  expect(saved).toEqual({ amountMinor: 10000, currency: "CNY", paymentsJson });
});

test("financial settings separate primary currency and support optional notes, editing and deleting rates", async ({ page }, testInfo) => {
  await page.goto("/settings");
  const settings = page.locator("#financial-settings");
  await expect(settings.locator("form")).toHaveCount(0);
  await settings.getByRole("button", { name: "展开财务" }).click();
  const create = settings.locator(".financial-settings-body > .exchange-rate-form");
  await create.locator('[name="rate"]').fill("0");
  await create.locator('[name="effectiveDate"]').fill("2026-01-01");
  await create.getByRole("button", { name: "保存汇率" }).click();
  await expect(create.getByRole("alert")).toContainText("汇率必须大于零");
  await create.locator('[name="rate"]').fill("7");
  await create.getByRole("button", { name: "保存汇率" }).click();
  await expect(create.getByRole("status")).toHaveText("已保存。");
  expect(fixtureDb(db => db.prepare("SELECT source FROM ExchangeRate").get().source)).toBe("");
  const primary = settings.locator(".primary-currency-form");
  await primary.locator('[name="reportingCurrency"]').selectOption("USD");
  await primary.getByRole("button", { name: "保存主币种" }).click();
  await expect(primary.getByRole("status")).toHaveText("已保存。");
  expect(fixtureDb(db => db.prepare("SELECT COUNT(*) AS count FROM ExchangeRate").get().count)).toBe(1);
  await page.reload({ waitUntil: "networkidle" });
  await settings.getByRole("button", { name: "展开财务" }).click();
  await expect(primary.locator('[name="reportingCurrency"]')).toHaveValue("USD");
  await settings.locator("summary").click();
  const row = settings.locator(".exchange-rate-row");
  await row.getByRole("button", { name: "编辑", exact: true }).click();
  const editor = row.locator(".exchange-rate-form");
  await editor.locator('[name="rate"]').fill("7.1");
  await editor.locator('[name="effectiveDate"]').fill("2025-12-01");
  await editor.getByRole("button", { name: "保存修改" }).click();
  await expect(editor.getByRole("status")).toHaveText("已保存。");
  await expect(row.locator(".exchange-rate-summary")).toContainText("2025-12-01");
  await expect(row.locator(".exchange-rate-summary")).toContainText("7.1 CNY");
  await expect(settings).not.toContainText("使用中");
  await testInfo.attach("financial-settings-expanded", { body: await settings.screenshot(), contentType: "image/png" });
  expect(fixtureDb(db => db.prepare("SELECT effectiveDate, rateMicros, source FROM ExchangeRate").all())).toEqual([{ effectiveDate: "2025-12-01", rateMicros: 7100000, source: "" }]);
  await row.getByRole("button", { name: "删除", exact: true }).click();
  await row.getByRole("button", { name: "确认删除", exact: true }).click();
  await expect(row).toHaveCount(0);
  expect(fixtureDb(db => db.prepare("SELECT COUNT(*) AS count FROM ExchangeRate").get().count)).toBe(0);
  expect(fixtureDb(db => db.prepare("SELECT reportingCurrency FROM FinancialSettings WHERE id='default'").get().reportingCurrency)).toBe("USD");
});

test("rate removal counts actual conversions and rechecks the confirmation after another write", async ({page}) => {
  fixtureDb(db => db.exec(`
    INSERT INTO ExchangeRate(id,effectiveDate,rateMicros,source,revision) VALUES
      ('old','2001-01-01',6000000,'',1),('used','2001-01-01',7000000,'',2),('next','2001-02-01',8000000,'',1);
    INSERT INTO CardTransaction(id,cardId,kind,amountMinor,currency,paymentsJson,occurredAt,provenance) VALUES
      ('dual','finance-ui','purchase',100,'CNY','[{"currency":"USD","amountMinor":"300"}]','2001-01-01T00:00:00.000Z','manual'),
      ('outside','finance-ui','purchase',100,'USD',null,'2001-02-01T00:00:00.000Z','manual');
    INSERT INTO CardExpense(id,cardId,kind,amountMinor,currency,occurredAt,provenance)
      VALUES('fee','finance-ui','grading',100,'USD','2001-01-31T00:00:00.000Z','manual');
    INSERT INTO CardValuation(id,cardId,amountMinor,currency,valuedAt,source,provenance) VALUES
      ('first-usd','finance-ui',100,'USD','2001-01-02T00:00:00.000Z','个人估计','manual'),
      ('direct','finance-ui',200,'CNY','2001-01-03T00:00:00.000Z','个人估计','manual'),
      ('newer-usd','finance-ui',300,'USD','2001-01-05T00:00:00.000Z','个人估计','manual');
  `));
  await page.goto("/settings");
  const settings = page.locator("#financial-settings");
  await settings.getByRole("button",{name:"展开财务"}).click();
  await settings.locator("summary").click();
  const rows = settings.locator(".exchange-rate-row");
  const historical = rows.nth(2), target = rows.nth(1);
  await historical.getByRole("button", {name:"删除",exact:true}).click();
  await expect(historical).toContainText("仅移除此历史修订");
  await historical.getByRole("button", {name:"取消"}).click();
  await target.getByRole("button", {name:"删除",exact:true}).click();
  await expect(target).toContainText("2001-01-01 – 2001-01-31");
  await expect(target).toContainText("1 张卡 · 3 条换算记录");
  fixtureDb(db => db.exec("UPDATE CardExpense SET currency='CNY' WHERE id='fee'"));
  await target.getByRole("button",{name:"确认删除"}).click();
  await expect(target.getByRole("alert")).toContainText("收藏数据已变化");
  await target.getByRole("button",{name:"取消"}).click();
  await target.getByRole("button",{name:"删除",exact:true}).click();
  await expect(target).toContainText("1 张卡 · 2 条换算记录");
  fixtureDb(db => db.exec("UPDATE ExchangeRate SET rateMicros=7100000,revision=3 WHERE id='used'"));
  await target.getByRole("button",{name:"确认删除"}).click();
  await expect(target.getByRole("alert")).toContainText("汇率已更改");
  expect(fixtureDb(db => db.prepare("SELECT rateMicros FROM ExchangeRate WHERE id='used'").get().rateMicros)).toBe(7100000);
});

test("stale exchange-rate edits and deletes preserve the newer revision and edited input", async ({ page, context }) => {
  fixtureDb(db => db.exec("INSERT INTO ExchangeRate(id,effectiveDate,rateMicros,source,revision) VALUES('stale','2026-01-01',7000000,'',1)"));
  async function form(tab) {
    await tab.goto("/settings");
    const settings = tab.locator("#financial-settings");
    await settings.getByRole("button", { name: "展开财务" }).click();
    await settings.locator("summary").click();
    const row = settings.locator(".exchange-rate-row");
    await row.getByRole("button", { name:"编辑",exact:true }).click();
    return row;
  }
  const other = await context.newPage();
  try {
    const first = await form(page), stale = await form(other);
    await first.locator('[name="rate"]').fill("7.1");
    await first.getByRole("button", { name: "保存修改" }).click();
    await expect(first.getByRole("status")).toBeVisible();
    await stale.locator('[name="rate"]').fill("7.2");
    await stale.getByRole("button", { name: "保存修改" }).click();
    await expect(stale.getByRole("alert")).toContainText("汇率已更改");
    await expect(stale.locator('[name="rate"]')).toHaveValue("7.2");
    await stale.getByRole("button",{name:"关闭编辑"}).click();
    await stale.getByRole("button",{name:"删除",exact:true}).click();
    await expect(stale.getByRole("button",{name:"确认删除",exact:true})).toHaveCount(0);
    await expect(stale.getByRole("alert")).toContainText("汇率已更改");
    expect(fixtureDb(db => db.prepare("SELECT rateMicros FROM ExchangeRate WHERE id='stale'").get()?.rateMicros)).toBe(7100000);
  } finally { await other.close(); }
});

test("single-currency purchases and a cross-currency sale share one reporting value", async ({ page }, testInfo) => {
  let form;
  for (const [index, currency] of ["CNY", "USD"].entries()) {
    form = await openComposer(page, "交易");
    await expect(form.locator('[name="secondaryAmount"]')).toHaveCount(0);
    await form.locator('[name="currency"]').selectOption(currency);
    await form.locator('[name="amount"]').fill("100");
    await form.locator('[name="quantity"]').fill("1");
    await form.locator('[name="occurredAt"]').fill("2026-01-01");
    await form.getByRole("button", { name: "保存交易" }).click();
    await expect.poll(() => fixtureDb(db => db.prepare("SELECT holdingQuantity FROM Card WHERE id='finance-ui'").get().holdingQuantity)).toBe(index + 1);
  }
  expect(fixtureDb(db => db.prepare("SELECT paymentsJson FROM CardTransaction WHERE cardId='finance-ui'").all().every(row => row.paymentsJson === null))).toBe(true);
  expect(fixtureDb(db => db.prepare("SELECT holdingQuantity FROM Card WHERE id='finance-ui'").get().holdingQuantity)).toBe(2);
  await expect(page.locator(".financial-overview")).not.toContainText("统一持仓");
  await expect(page.locator(".financial-overview")).not.toContainText("使用的汇率依据");
  await saveRate(page);

  form = await openComposer(page, "售出");
  await form.locator('[name="currency"]').selectOption("USD");
  await form.locator('[name="amount"]').fill("100");
  await form.locator('[name="quantity"]').fill("1");
  await form.locator('[name="occurredAt"]').fill("2026-02-01");
  await form.getByRole("button", { name: "保存交易" }).click();
  await expect(page.locator(".financial-key-metrics > div").first()).toContainText("1 张");

  form = await openComposer(page, "费用");
  await form.locator('[name="context"]').selectOption("sale");
  await expect(form.locator('[name="context"] option[value="sale"]')).toHaveText("计入卖出成本");
  await expect(form.locator('label:has(select[name="context"]) small')).toHaveCount(0);
  await expect(form.locator('[name="transactionId"]')).toHaveCount(0);
  await expect(form.locator('[name="kind"] option[value="marketplace_fee"]')).toHaveText("销售扣点");
  await form.locator('[name="kind"]').selectOption("marketplace_fee");
  await form.locator('[name="amount"]').fill("10");
  await form.locator('[name="occurredAt"]').fill("2026-02-01");
  await form.getByRole("button", { name: "保存费用" }).click();
  await expect(page.locator(".financial-overview")).toContainText("+CNY 290.00");

  for (const [currency, amount, day] of [["CNY", "500", "2026-02-02"], ["USD", "80", "2026-02-03"]]) {
    form = await openComposer(page, "估值");
    await form.locator('[name="currency"]').selectOption(currency);
    await form.locator('[name="amount"]').fill(amount);
    await form.locator('[name="valuedAt"]').fill(day);
    await form.getByRole("button", { name: "保存估值" }).click();
    await expect(page.locator(".financial-overview")).toContainText("CNY 500.00");
  }
  await expect(page.locator(".financial-overview")).toContainText("+CNY 390.00");
  await testInfo.attach("unified-finance", { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });
  await page.goto("/?q=Finance%20Player");
  await expect(page.locator(".valuation-total-item")).toContainText("CNY 500.00");
  await page.goto("/portfolio?q=Finance%20Player");
  await expect(page.locator(".portfolio-page")).toContainText("CNY +390.00");
  await expect(page.locator('[aria-label="financial summary"] article strong')).toHaveText(["CNY 500.00", "CNY 400.00", "CNY +100.00", "CNY +290.00"]);
  const financial = page.getByText("财务明细与核算依据", { exact: true }).locator("..");
  await financial.locator("summary").first().click();
  await expect(financial).not.toContainText("本次使用的汇率");
  await expect(financial.locator("dt")).toHaveText(["总盈亏", "累计买入金额", "累计出售金额", "累计费用", "净现金投入", "未实现回报率"]);
  await page.getByRole("link", { name: "趋势", exact: true }).click();
  await expect(page.getByRole("heading", { name: "财务趋势", exact: true })).toBeVisible();
  for (const heading of ["财务趋势", "活动趋势"]) {
    const section = page.getByRole("heading", { name: heading, exact: true }).locator("xpath=ancestor::section[1]");
    for (const range of ["12", "24", "all"]) {
      await section.getByRole("combobox").selectOption(range);
      await expect(section.locator("svg text").filter({ hasText: "2026-01" })).toHaveCount(1);
      await expect(section.locator('[data-horizontal-scroll]')).toHaveAttribute("data-horizontal-scroll", "disabled");
    }
    const widths = await section.locator('[data-horizontal-scroll]').evaluate(element => ({ container: element.clientWidth, svg: element.querySelector('svg').getBoundingClientRect().width }));
    expect(Math.abs(widths.container - widths.svg)).toBeLessThan(2);
  }
  const activity = page.getByRole("heading", { name: "活动趋势", exact: true }).locator("xpath=ancestor::section[1]");
  await activity.getByRole("button", { name: "2026-01 月度数据" }).click();
  await expect(activity.getByRole("status")).toContainText("2 张");
  await activity.getByRole("button", { name: "2026-02 月度数据" }).focus();
  await expect(activity.getByRole("status")).toContainText("1 张");
  await expect(activity).not.toContainText("评级");
  await testInfo.attach("portfolio-full-width-trends", { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });
});

test("Finance links to clear calculation rules and returns to its expanded section", async ({ page }) => {
  await page.goto("/settings", { waitUntil: "networkidle" });
  await expect(page.getByRole("button", { name: "展开 AI", exact: true })).toHaveText("AI");
  await page.getByRole("button", { name: "展开财务", exact: true }).click();
  await page.getByRole("link", { name: "查看财务计算规则 →" }).click();
  await expect(page).toHaveURL(/settings\/guide#finance$/);
  await page.getByRole("link", { name: "详细财务计算规则", exact: true }).click();
  await expect(page).toHaveURL(/settings\/finance-rules$/);
  await expect(page.getByRole("heading", { name: "财务计算规则", exact: true })).toBeVisible();
  await expect(page.locator(".finance-rules-page")).toContainText("移动平均法");
  await expect(page.getByRole("heading", { name: "8. 一个例子", exact: true })).toBeVisible();
  await expect(page.locator(".finance-rules-page")).toContainText("部分持仓有估值");
  await page.getByRole("link", { name: "返回财务", exact: true }).click();
  await expect(page.getByRole("button", { name: "收起财务", exact: true })).toHaveAttribute("aria-expanded", "true");
});
