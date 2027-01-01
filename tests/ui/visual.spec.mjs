import { expect, test } from "@playwright/test";

const screenshotMode = process.env.CARD_VAULT_UI_SCREENSHOT_MODE || "compare";
if (!new Set(["compare", "capture"]).has(screenshotMode)) {
  throw new Error(`Unknown CARD_VAULT_UI_SCREENSHOT_MODE: ${screenshotMode}`);
}

const pages = [
  { name: "home", path: "/", ready: ".collection-summary" },
  { name: "home-list", path: "/", ready: ".cards-grid.is-list", view: "list" },
  { name: "home-export", path: "/?export=1", ready: ".collection-export" },
  { name: "showcase", path: "/showcase", ready: ".showcase-grid" },
  { name: "showcase-list", path: "/showcase", ready: ".showcase-views.is-list", view: "list" },
  { name: "card-entry", path: "/cards/new", ready: ".entry-workbench-layout" },
  { name: "card-entry-descriptions", path: "/cards/new", ready: '[name="tags"]' },
  { name: "portfolio", path: "/portfolio", ready: ".portfolio-page" },
  { name: "data-details", path: "/portfolio?tab=details", ready: '[data-testid="data-details"]' },
  { name: "review", path: "/portfolio?tab=details&kind=quality", ready: ".collection-follow-up" },
  { name: "shares", path: "/shares", ready: ".share-list" },
  { name: "share-editor", path: "/shares/ui-share-1/edit", ready: ".shares-page" },
  { name: "share-create", path: "/shares/new", ready: ".share-design-workspace" },
  { name: "share-picker", path: "/shares/new", ready: ".share-sport-group[open] .share-card-option:first-child" },
  { name: "share-picker-overrides", path: "/shares/new", ready: ".share-card-overrides[open] textarea" },
  { name: "share-preview", path: "/shares/ui-share-1/preview", ready: ".share-unified-preview-page" },
  { name: "settings", path: "/settings", ready: ".settings-page" },
  { name: "settings-data", path: "/settings#data-settings", ready: ".backup-settings" },
  { name: "data-center", path: "/settings/data", ready: ".backup-settings" },
  { name: "collection", path: "/collection", ready: ".scout-query" },
  { name: "user-guide", path: "/settings/guide", ready: ".user-guide-index" },
  { name: "finance-rules", path: "/settings/finance-rules", ready: ".finance-rules-page" }
];

const englishAuditPages = [
  ...pages,
  { name: "data-trends", path: "/portfolio?tab=trends", ready: '[data-testid="data-trends"]' },
  { name: "data-structure", path: "/portfolio?tab=structure", ready: '[data-testid="data-structure"]' },
  { name: "data-quality", path: "/portfolio?tab=details&kind=quality", ready: '[data-testid="data-details"]' },

  { name: "showcase-card", path: "/showcase/cards/ui-card-1", ready: ".showcase-detail" },
  { name: "card-details", path: "/cards/ui-card-1", ready: ".details" },
  { name: "card-edit", path: "/cards/ui-card-1/edit", ready: "form.panel" },
  { name: "card-delete", path: "/cards/ui-card-1/delete", ready: ".panel" },
  { name: "share-new", path: "/shares/new", ready: ".shares-page" },
  { name: "share-export", path: "/shares/ui-share-1/export", ready: ".shares-page" }
];

const hanPattern = /[\u3400-\u9fff]/u;

async function prepareTarget(page, target) {
  if (target.name === "share-picker" || target.name === "share-picker-overrides") {
    const group = page.locator(".share-sport-group").first();
    if (await group.getAttribute("open") === null) await group.locator(":scope > summary").click();
    if (target.name === "share-picker-overrides") await group.locator(".share-card-overrides > summary").first().click();
  }
  if (target.name === "share-create") {
    const group = page.locator(".share-sport-group").first();
    if (await group.getAttribute("open") === null) await group.locator(":scope > summary").click();
    await page.locator('.share-card-option input[type="checkbox"]').first().check();
    await page.getByRole("button", { name: /预览并保存|Preview & save/ }).click();
    await expect(page.locator(".share-editor-history small")).toHaveCount(0);
  }
  if (target.name === "card-entry-descriptions") {
    await page.locator(".card-optional-fields").filter({ has: page.locator('[name="tags"]') }).locator("summary").click();
    await page.evaluate(() => window.scrollTo(0, 0));
  }
  if (target.name === "home-export") {
    await expect(page.locator(".collection-export select[name=format]")).toHaveValue("xlsx");
    await expect(page.locator(".collection-export button[type=submit]")).toBeEnabled();
  }
  if (target.name === "review") await expect(page.locator(".collection-follow-up-toggle small")).toHaveText(/^\d+$/);
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
});

for (const target of pages) {
  test(`${target.name} visual baseline`, async ({ page }, testInfo) => {
    await page.goto(target.path, { waitUntil: "networkidle" });
    await prepareTarget(page, target);
    await expect(page.locator(".site-bg")).toHaveCSS("background-image", /\/home-bg\.webp/);
    await expect(page.locator(".site-bg")).toHaveCSS("opacity", "0.045");
    if (target.view === "list") await page.getByRole("button", { name: /^(列表视图|List view)$/ }).click();
    if (target.name === "share-editor") {
      await page.getByRole("button", { name: /预览并保存/ }).click();
      await expect(page.locator(".share-design-workspace")).toBeVisible();
      await expect(page.locator(".share-editor-history small")).toHaveCount(0);
    }
    await page.addStyleTag({
      content: "*,*::before,*::after{animation-duration:0s!important;transition-duration:0s!important;caret-color:transparent!important}"
    });
    await expect(page.locator(target.ready)).toBeVisible();
    if (target.name === "portfolio") {
      await expect(page.locator(".overview-digest")).toBeVisible();
      await expect(page.locator(".home-overview-grid")).toHaveAttribute("aria-busy", "false");
    }
    if (screenshotMode === "capture") {
      // Optional local diagnostics; release and CI require comparison mode.
      await testInfo.attach(`${target.name}-${testInfo.project.name}`, {
        body: await page.screenshot({ fullPage: true }),
        contentType: "image/png"
      });
    } else {
      await expect(page).toHaveScreenshot(`${target.name}.png`, { fullPage: true });
    }
  });
}

test.describe("English interface", () => {
  test.beforeEach(async ({ context }) => {
    await context.addCookies([{
      name: "card_vault_ui_locale",
      value: "en",
      url: "http://127.0.0.1:3360",
      sameSite: "Lax"
    }]);
  });

  for (const target of englishAuditPages) {
    test(`${target.name} contains no untranslated interface text`, async ({ page }) => {
      await page.goto(target.path, { waitUntil: "networkidle" });
      await prepareTarget(page, target);
    if (target.view === "list") await page.getByRole("button", { name: /^(列表视图|List view)$/ }).click();
      if (target.name === "share-editor") {
        await page.getByRole("button", { name: /Preview & save/ }).click();
        await expect(page.locator(".share-design-workspace")).toBeVisible();
      }
      if (target.name === "settings") {
        await page.getByRole("button", { name: "Expand Theme", exact: true }).click();
        await page.getByRole("button", { name: "Expand AI" }).click();
        await page.getByRole("button", { name: "Expand Finance" }).click();
        await page.getByTestId("settings-help").locator(".settings-help-toggle").click();
        await page.getByRole("button", { name: "Release Notes" }).click();
      }
      await expect(page.locator(target.ready)).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      const untranslated = await page.locator("body").evaluate((body) => {
        const results = new Set();
        const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
        let node = walker.nextNode();
        while (node) {
          const parent = node.parentElement;
          const text = node.nodeValue?.trim() || "";
          if (text && /[\u3400-\u9fff]/u.test(text) && !parent?.closest("script,style,code,pre,[data-i18n-skip]")) {
            results.add(text);
          }
          node = walker.nextNode();
        }
        for (const element of body.querySelectorAll("[aria-label],[placeholder],[title]")) {
          for (const name of ["aria-label", "placeholder", "title"]) {
            const value = element.getAttribute(name);
            if (value && /[\u3400-\u9fff]/u.test(value)) results.add(`${name}: ${value}`);
          }
        }
        return [...results];
      });
      expect(untranslated, `Untranslated UI text: ${untranslated.join(" | ")}`).toEqual([]);
      expect(hanPattern.test(await page.locator("html").getAttribute("lang") || "")).toBe(false);
    });
  }

  test("share counts align across sports and follow the current search", async ({ page }) => {
    await page.goto("/shares/new", { waitUntil: "networkidle" });
    const heading = page.locator(".share-section-head .muted").first();
    await expect(heading).toHaveText("Selected 0 of 3");
    const search = page.locator(".share-card-search input");
    await search.fill("Jordan Lee");
    await expect(heading).toHaveText("Matched 1 of 3 · 0 selected");
    const counts = page.locator(".share-sport-group > summary small");
    await expect(counts).toHaveText(["1 / 1", "0 / 1", "0 / 1"]);
    for (const width of [1440, 320]) {
      await page.setViewportSize({ width, height: 800 });
      const rights = await counts.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().right));
      expect(Math.max(...rights) - Math.min(...rights)).toBeLessThan(1);
    }
    await page.locator(".share-card-select input").first().check();
    await search.fill("Alex Morgan");
    await expect(heading).toHaveText("Matched 1 of 3 · 1 selected");
    await search.fill("");
    await expect(heading).toHaveText("Selected 1 of 3");
  });

  test("language switch updates the live interface and persists the choice", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("link", { name: "Collection", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Choose language" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("menuitemradio", { name: "English" })).toHaveAttribute("aria-checked", "true");
    await page.getByRole("menuitemradio", { name: "English" }).press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Choose language" })).toBeFocused();
    await page.getByRole("button", { name: "Choose language" }).click();
    await page.getByRole("menuitemradio", { name: "简体中文" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
    await expect(page.getByRole("link", { name: "收藏", exact: true })).toBeVisible();
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
    await page.getByRole("button", { name: "选择语言" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
    await page.getByRole("menuitemradio", { name: "English" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("link", { name: "Collection", exact: true })).toBeVisible();
  });

  test("portfolio uses one localized title per section", async ({ page }) => {
    await page.goto("/portfolio", { waitUntil: "networkidle" });
    for (const duplicateTitle of ["CURRENT PORTFOLIO", "FINANCIAL POSITION", "DATA QUALITY", "SOLD REVIEW"]) {
      await expect(page.getByText(duplicateTitle, { exact: true })).toHaveCount(0);
    }
  });
});

test("share gallery styles unify layout while themes and fine tuning remain independent", async ({ page }) => {
  await page.goto("/shares/ui-share-1/edit", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /预览并保存/ }).click();
  await page.locator(".share-custom-tools > summary").click();
      await page.getByRole("button", { name: /视觉设计/ }).click();

  await expect(page.locator("[data-template-id]")).toHaveCount(3);
  await expect(page.getByRole("radiogroup", { name: "展馆版式" })).toHaveCount(0);
  const titleBefore = await page.locator('input[name="title"]').inputValue();
  const themeBefore = await page.locator('select[name="theme"]').inputValue();
  await page.locator('[data-template-id="archive-journal"]').click();
  await expect(page.locator('input[name="templateId"]')).toHaveValue("archive-journal");
  await expect(page.locator('input[name="layout"]')).toHaveValue("archive");
  await expect(page.locator('select[name="theme"]')).toHaveValue(themeBefore);
  await expect(page.locator('input[name="title"]')).toHaveValue(titleBefore);

  await page.getByText("微调视觉参数", { exact: true }).click();
  await page.getByLabel("字体风格").selectOption("modern");
  await page.getByLabel("内容密度").selectOption("compact");
  await page.getByLabel("图片构图").selectOption("contain");
  await page.getByLabel("文字面板不透明度").fill("90");
  await expect(page.locator('input[name="templateId"]')).toHaveValue("archive-journal");
  await expect(page.locator('input[name="panelOpacity"]')).toHaveValue("90");
  const preview = page.locator("iframe").contentFrame();
  await expect(preview.locator("body")).toHaveClass(/typography-modern/);
  await expect(preview.locator("body")).toHaveClass(/density-compact/);
  await expect(preview.locator("body")).toHaveClass(/image-fit-contain/);
  await expect(preview.locator("body")).toHaveAttribute("style", /--gallery-panel-alpha:0\.90/);

  await page.locator('select[name="theme"]').selectOption("basketball");
  await expect(page.locator('input[name="templateId"]')).toHaveValue("archive-journal");

  await page.getByRole("button", { name: "平板预览，768 像素" }).click();
  await expect(page.locator(".share-live-preview")).toHaveAttribute("data-preview-device", "tablet");
  await expect(page.locator(".share-live-preview")).toHaveCSS("--share-preview-width", "768px");
});

test("generated share preview fills the page canvas without redundant helper copy", async ({ page }) => {
  await page.goto("/shares/ui-share-1/preview", { waitUntil: "networkidle" });

  await expect(page.getByText("应用预览与导出使用同一套展馆渲染器", { exact: true })).toHaveCount(0);
  const viewport = page.viewportSize();
  const frameBox = await page.locator(".share-preview-frame-shell").boundingBox();
  const iframeBox = await page.locator(".share-preview-frame-shell iframe").boundingBox();
  expect(viewport).not.toBeNull();
  expect(frameBox).not.toBeNull();
  expect(iframeBox).not.toBeNull();
  expect(frameBox.width).toBeGreaterThan(viewport.width * 0.9);
  expect(iframeBox.width).toBeGreaterThan(viewport.width * 0.9);
  expect(iframeBox.height).toBeGreaterThanOrEqual(640);
});

test("share preview has a single reachable save bar throughout editing", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto("/shares/ui-share-1/edit");
  await page.getByRole("button", { name: /预览并保存/ }).click();
  const save = page.getByRole("button", { name: "确认保存", exact: true });
  await expect(save).toHaveCount(1);
  for (const position of [0, 600, 1600]) {
    await page.evaluate(y => window.scrollTo(0, y), position);
    await expect(save).toBeInViewport({ ratio: 1 });
  }
  const title = page.locator('input[name="title"]');
  await title.fill(" ");
  await page.getByText("自定义设计", { exact: true }).click();
  await page.getByRole("button", { name: "视觉设计", exact: true }).click();
  await expect(title).toBeHidden();
  await save.click();
  await expect(title).toBeFocused();
  await expect(page.locator(".share-form-actions").getByRole("alert")).toHaveText("请填写分享集标题。");
  await title.fill("Updated preview title");
  await expect(page.locator(".share-form-actions").getByRole("alert")).toHaveCount(0);
  await page.getByRole("button", { name: "返回选卡", exact: true }).click();
  await expect(page.locator(".share-card-picker, .share-sport-group").first()).toBeVisible();
});

test("Clear Filters follows pending and applied inputs and keeps export mode", async ({ page }) => {
  await page.goto("/?export=1");
  const form = page.locator(".home-filter-form");
  const clear = form.getByRole("button", { name: "清空条件" });
  const search = form.locator('[name="q"]');
  await expect(clear).toBeDisabled();
  await search.fill("Jordan");
  await expect(clear).toBeEnabled();
  await search.fill("");
  await expect(clear).toBeDisabled();
  await form.locator('[name="sort"]').selectOption("yearAsc");
  await clear.click();
  await expect(form.locator('[name="sort"]')).toHaveValue("");
  await expect(clear).toBeDisabled();
  await form.locator("summary").click();
  await form.locator('[name="isGraded"]').selectOption("false");
  await expect(clear).toBeEnabled();
  await expect(form.getByRole("button", { name: "搜索 / 筛选" })).toHaveCount(0);
  await expect(page).toHaveURL(/isGraded=false/);
  await expect(page).toHaveURL(/export=1/);
  await form.locator('[name="isGraded"]').selectOption("");
  await expect(clear).toBeDisabled();
  await expect(page).toHaveURL(/\/\?export=1$/);
  await search.fill("Jordan");
  await clear.click();
  await expect(page).toHaveURL(/\/\?export=1$/);
  await expect(clear).toBeDisabled();
});

test("showcase grid hides missing facts and list restores their columns", async ({ page }) => {
  await page.goto("/showcase");
  const card = page.locator('a.showcase-card[href*="ui-card-2"]');
  const fields = card.locator(".showcase-card-facts > div");
  await expect(fields.filter({ visible: true })).toHaveCount(1);
  await expect(card.locator('[data-showcase-fact="variant"] dd')).toHaveText("Gold");
  await page.getByRole("button", { name: "列表视图" }).click();
  await expect(fields.filter({ visible: true })).toHaveCount(3);
  await expect(card.locator('[data-showcase-fact="grade"] dd')).toHaveText("–");
  await page.getByRole("button", { name: "卡牌视图" }).click();
  await expect(fields.filter({ visible: true })).toHaveCount(1);
});

test("narrow statistics details keep the card name in view while scrolling amounts", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto("/portfolio?tab=details", { waitUntil: "networkidle" });
  const table = page.getByTestId("data-details").locator("table");
  const name = table.locator("tbody tr").first().locator("td").first();
  await expect(name).toBeVisible();
  await expect(name).toHaveCSS("position", "sticky");
  const before = await name.boundingBox();
  await expect.poll(() => table.evaluate(el => {
    const wrapper = el.parentElement;
    wrapper.scrollTo({ left: wrapper.scrollWidth, behavior: "instant" });
    return wrapper.scrollLeft;
  })).toBeGreaterThan(100);
  const after = await name.boundingBox();
  expect(Math.abs(after.x - before.x)).toBeLessThan(2);
  expect(after.width).toBeLessThan(160);
  await expect(name.getByRole("link")).toBeInViewport();
});

test("share gallery wizard keeps two concise steps without redundant helper copy", async ({ page }) => {
  await page.goto("/shares/ui-share-1/edit", { waitUntil: "networkidle" });

  await expect(page.locator(".share-wizard-step")).toHaveCount(2);
  for (const helper of [
    "先挑选本次分享要展示的卡牌。",
    "只会导出你勾选的卡牌。价格、成本、购买渠道和备注不会进入分享包。",
    "基于已选卡牌生成中文展馆标题、封面介绍、收藏叙事和分组说明。",
    "保存前确认本次分享集包含的卡牌。导出包不会包含价格、成本、购买渠道和备注。"
  ]) {
    await expect(page.getByText(helper, { exact: true })).toHaveCount(0);
  }

  await page.getByRole("button", { name: /预览并保存/ }).click();
  await page.locator(".share-custom-tools > summary").click();
      await page.getByRole("button", { name: /视觉设计/ }).click();
  await expect(page.getByText("展馆样式", { exact: true })).toBeVisible();
  await expect(page.getByText("展馆版式", { exact: true })).toHaveCount(0);
  await page.getByText("自定义背景与封面", { exact: true }).click();
  await expect(page.getByText("分享集背景图", { exact: true })).toBeVisible();
  await expect(page.getByText("封面图", { exact: true })).toBeVisible();
});

test("share gallery featured-card story updates the live preview", async ({ page }) => {
  await page.goto("/shares/ui-share-1/edit", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /预览并保存/ }).click();
  await page.locator(".share-custom-tools > summary").click();
  await page.getByRole("button", { name: /单卡展示/ }).click();

  const firstCard = page.locator(".share-item-edit-card").first();
  const templateBefore = await page.locator('input[name="templateId"]').inputValue();
  await firstCard.locator("textarea").fill("A featured story written for the gallery preview.");
  await firstCard.locator(".share-featured-toggle input").check();

  await expect(page.locator('input[name="featuredCardIdsJson"]')).toHaveValue(/ui-card-1/);
  await expect(page.locator('input[name="templateId"]')).toHaveValue(templateBefore);
  const preview = page.locator("iframe").contentFrame();
  await expect(preview.getByRole("heading", { name: "重点卡故事" })).toBeVisible();
  await expect(preview.locator(".featured-stories").getByText("A featured story written for the gallery preview.")).toBeVisible();
});

test("share gallery background upload can be cancelled before saving", async ({ page }) => {
  await page.goto("/shares/ui-share-1/edit", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /预览并保存/ }).click();
  await page.locator(".share-custom-tools > summary").click();
      await page.getByRole("button", { name: /视觉设计/ }).click();

  await page.getByText("自定义背景与封面", { exact: true }).click();
  await page.locator('input[name="backgroundImage"]').setInputFiles({
    name: "temporary-background.png",
    mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64")
  });
  const preview = page.locator("iframe").contentFrame();
  await expect(preview.locator("body")).toHaveAttribute("style", /data:image\/png;base64/);

  await page.getByRole("checkbox", { name: "取消已选择的背景图" }).check();
  await expect(preview.locator("body")).not.toHaveAttribute("style", /data:image\/png;base64/);
});

test("share editor remains usable when browser draft storage is unavailable", async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.getItem = () => { throw new DOMException("Storage blocked", "SecurityError"); };
    Storage.prototype.setItem = () => { throw new DOMException("Storage blocked", "SecurityError"); };
    Storage.prototype.removeItem = () => { throw new DOMException("Storage blocked", "SecurityError"); };
  });
  await page.goto("/shares/ui-share-1/edit", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /预览并保存/ }).click();

  await expect(page.getByText("本机草稿不可用；修改仍可保存到分享集")).toBeVisible();
  await expect(page.locator('input[name="title"]')).toBeEditable();
});
