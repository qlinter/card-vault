import { test, expect } from "@playwright/test";

test("late studio failures cannot replace a more recent inventory", async ({ page }) => {
  await page.addInitScript(() => {
    const original = window.fetch.bind(window);
    window.fetch = (url, options) => {
      if (url !== "/api/studio") return original(url, options);
      if (window.holdNextInventory) {
        window.holdNextInventory = false;
        // Simulate an in-flight response that completes even after cancellation.
        return new Promise(resolve => { window.failOldRead = () => resolve(new Response(null, { status: 500 })); });
      }
      return Promise.resolve(Response.json({ ready: window.readyCount || 1, pending: [], review: 0, jobs: [] }));
    };
  });
  await page.goto("/settings?section=ai#ai-settings");
  const panel = page.locator("#studio-photos");
  await expect(panel).toContainText("已就绪 1");
  await page.evaluate(() => {
    window.holdNextInventory = true;
    window.dispatchEvent(new Event("focus"));
    window.readyCount = 8;
    window.dispatchEvent(new Event("focus"));
  });
  await expect(panel).toContainText("已就绪 8");
  await page.evaluate(async () => {
    window.failOldRead();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await expect(panel).not.toContainText("任务读取失败");
  await expect(panel).toContainText("已就绪 8");
});

test("studio configuration keeps model lookup separate from paid generation and chat credentials", async ({ page }) => {
  await page.addInitScript(() => {
    window.cardVaultDesktop = {
      getAiSettings: async () => ({ provider: "deepseek", openai: { hasApiKey: true } }),
      saveAiSettings: async draft => {
        window.__studioDraft = draft;
        return { ...draft, studio: { ...draft.studio, apiKey:undefined, minimaxApiKey:undefined, hasApiKey:true, hasMinimaxApiKey:true } };
      }
    };
  });
  const checks = [];
  let generation = 0;
  await page.route("**/api/studio/connection", async route => {
    const body = route.request().postDataJSON();
    checks.push(body);
    const models = body.provider==="openai" ? ["gpt-image-1.5","gpt-image-2"] : ["MiniMax-H3-Image-Highspeed"];
    await route.fulfill({ json: { result: "ready", models: body.action==="models" ? models : undefined, readerModels:["reader-1","reader-2"] } });
  });
  await page.route("**/api/studio?batch=1", route=>route.fulfill({json:{revision:"fixture-revision",style:"classic",provider:"openai",
    cards:[{id:"fixture",path:"/media/ui-card-1.webp",player:"Only missing card",title:"Single",number:"17",serial:"",rotation:0}]}}));
  await page.route("**/api/studio", async route => {
    if (route.request().method() === "POST") {
      expect(route.request().postDataJSON()).toEqual({ action:"selected", ids:["fixture"], revision:"fixture-revision" });
      generation++;
    }
    await route.fulfill({ json: { revision:"fixture-revision", ready: generation, pending: generation ? [] : ["fixture"], missingFront: 0 } });
  });
  await page.goto("/settings?section=ai#ai-settings");
  const panel = page.locator(".studio-configuration");
  await expect(panel.getByLabel("密钥来源")).toHaveValue("openai");
  await expect(panel.getByLabel("图片模型")).toHaveCount(0);
  const actions = panel.locator(".ai-actions button");
  await expect(actions).toHaveText(["测试连接","保存设置"]);
  await actions.first().click();
  await expect(panel.getByText("连接测试通过。")).toBeVisible();
  expect(checks).toEqual([{action:"test",provider:"openai",source:"openai"}]);
  const chatKey = page.getByLabel("API Key", { exact: true });
  const proxy = page.locator(".ai-proxy-settings");
  await chatKey.fill("fixture-pending-chat-key");
  await proxy.getByLabel("连接方式").selectOption("manual");
  await proxy.getByLabel("代理密码（可选）").fill("fixture-pending-proxy-password");
  await panel.getByLabel("密钥来源").selectOption("independent");
  await panel.getByLabel("生图专用密钥").fill("unsaved-source-key");
  await panel.getByLabel("密钥来源").selectOption("openai");
  await panel.getByLabel("密钥来源").selectOption("independent");
  await expect(panel.getByLabel("生图专用密钥")).toHaveValue("");
  await panel.getByLabel("生图专用密钥").fill("fixture-studio");
  const advanced=panel.locator(".cv-routes");
  await advanced.locator(".cv-advanced-toggle").click();
  await expect(actions).toHaveText(["测试连接","读取模型","保存设置"]);
  await actions.nth(1).click();
  await expect(panel.getByText("已读取 2 个读图模型、2 个生图模型。")).toBeVisible();
  expect(checks[1]).toEqual({action:"models",provider:"openai",source:"independent",key:"fixture-studio"});
  await expect(panel.getByLabel("图片模型",{exact:true})).toHaveValue("gpt-image-2");

  await expect(advanced.getByLabel("读图模型").locator("option[value=reader-1]")).toHaveCount(1);
  await expect(advanced.getByLabel("生图模型").locator('option[value="gpt-image-2"]')).toHaveCount(1);
  await expect(advanced.getByLabel("读图模型").locator('option[value="gpt-image-2"]')).toHaveCount(0);
  await panel.getByLabel("选择图片模型").selectOption("gpt-image-1.5");
  await expect(panel.getByLabel("图片模型",{exact:true})).toHaveValue("gpt-image-1.5");
  expect(await page.evaluate(()=>window.__studioDraft)).toBeUndefined();
  await expect(page.getByRole("button",{name:"补生成展馆图"})).toBeDisabled();
  await expect(panel.locator(".studio-styles small, .studio-styles p")).toHaveCount(0);
  await page.getByRole("button", { name:"保存设置", exact:true }).and(page.locator('[data-save-section="studio"]')).click();
  expect(await page.evaluate(() => window.__studioDraft.studio)).toMatchObject({ provider:"openai", automatic:true,style:"classic",model: "gpt-image-1.5", keySource: "independent", apiKey: "fixture-studio" });
  await expect(panel.getByLabel("生图专用密钥")).toHaveValue("");
  expect(await page.evaluate(() => Object.keys(window.__studioDraft))).toEqual(["studio"]);
  await expect(chatKey).toHaveValue("fixture-pending-chat-key");
  await expect(proxy.getByLabel("代理密码（可选）")).toHaveValue("fixture-pending-proxy-password");
  await proxy.getByLabel("连接方式").selectOption("auto");
  const fields = page.locator(".ai-settings-fields");
  const headings = fields.locator(":scope > section h3");
  await expect(headings).toHaveText(["识别与分析", "制图与合影", "网络与代理"]);
  await expect(fields.locator("details, summary")).toHaveCount(0);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await panel.locator(".studio-styles").screenshot({path:"logs/v180-styles-"+width+".png",style:".topbar { visibility:hidden }"});
    const styles = await headings.evaluateAll(nodes => nodes.map(el => getComputedStyle(el).font));
    expect(new Set(styles).size).toBe(1);
    expect(await fields.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    for (const row of await fields.locator(".ai-actions").all()) {
      const buttons = row.getByRole("button");
      await expect(buttons.last()).toHaveText("保存设置");
      const box = await buttons.last().boundingBox();
      const rowBox = await row.boundingBox();
      const gap = await row.evaluate(el => parseFloat(getComputedStyle(el).columnGap));
      let expectedX = rowBox.x;
      for (const peer of await buttons.all()) {
        const bounds = await peer.boundingBox();
        expect(Math.abs(bounds.x - expectedX)).toBeLessThan(1);
        expectedX = bounds.x + bounds.width + gap;
        expect(Math.abs(bounds.y - box.y)).toBeLessThan(1);
        expect(Math.abs(bounds.height - box.height)).toBeLessThan(1);
      }
    }
    await fields.screenshot({ path: `logs/ai-sections-${width}.png`, style: ".topbar { visibility: hidden; }" });
  }
  expect(checks).toHaveLength(2);
  expect(generation).toBe(0);
  const pending = page.locator(".studio-pending-group");
  await expect(pending.getByRole("status")).toHaveText("可补图 1");
  await pending.getByRole("button",{name:"补生成展馆图"}).click();
  const one = page.locator(".studio-batch");
  await expect(one).toContainText("Only missing card");
  await expect(one).toContainText("可能分别计费");
  await expect(one.getByRole("searchbox")).toHaveCount(0);
  expect(generation).toBe(0);
  await one.getByRole("button",{name:"关闭"}).click();
  await expect(one).toHaveCount(0);
  expect(generation).toBe(0);
  await pending.getByRole("button",{name:"补生成展馆图"}).click();
  await one.getByRole("button",{name:"加入队列 · 1"}).click();
  await expect(pending.getByRole("status")).toHaveText("可补图 0");
  await expect(pending.getByRole("button")).toHaveCount(0);
  expect(generation).toBe(1);
  await page.getByRole("button",{name:"查看生成任务"}).click();
  await expect(page.getByRole("dialog")).toContainText("暂无生成任务");
  await page.keyboard.press("Escape");
  await expect(panel.getByLabel("经典展馆")).toBeChecked();
  const samples=panel.locator(".studio-sample img");
  await expect(samples).toHaveCount(4);
  await expect(samples.first()).toHaveAttribute("src","/studio-style/sample-classic.jpg");
  await expect(async()=>{
    expect(await samples.evaluateAll(images=>images.map(img=>[img.naturalWidth,img.naturalHeight])))
      .toEqual(Array(4).fill([384,480]));
  }).toPass({timeout:5000});
  await panel.getByLabel("纯色画册").check();
  await panel.getByLabel("石墨灰").check();
  await expect(samples.nth(2)).toHaveAttribute("src","/studio-style/sample-album-slate.jpg");
  await panel.getByLabel("Color Match").check();
  await expect(panel.getByRole("radiogroup")).toHaveCount(0);
  await panel.getByLabel("私藏档案").check();
  await panel.getByLabel("酒红").check();
  await expect(samples.nth(1)).toHaveAttribute("src","/studio-style/sample-archive-wine.jpg");
  await panel.getByLabel("生图服务").selectOption("minimax");
  await advanced.locator(".cv-advanced-toggle").click();
  await panel.getByLabel("图片模型").selectOption("MiniMax-H3-Image-Highspeed");
  await panel.getByLabel("自动生成展馆图").uncheck();
  await panel.getByLabel("密钥来源").selectOption("independent");
  await panel.getByLabel("生图专用密钥").fill("fixture-mini");
  await actions.nth(1).click();
  await expect(panel.getByText("已读取 2 个读图模型、1 个生图模型。")).toBeVisible();
  expect(checks[2]).toEqual({action:"models",provider:"minimax",source:"independent",key:"fixture-mini"});
  await panel.getByRole("button",{name:"保存设置"}).click();
  const draft=await page.evaluate(()=>window.__studioDraft.studio);
  expect(draft).toMatchObject({provider:"minimax",minimaxApiKey:"fixture-mini",minimaxModel:"MiniMax-H3-Image-Highspeed",style:"archive",album:"slate",archive:"wine",automatic:false});
  expect(draft.apiKey).toBeUndefined();
  expect(generation).toBe(1);
});

test("task filters include manual and flagged previews and cancel only the chosen waiting job", async ({page})=>{
  await page.addInitScript(()=>{
    window.cardVaultDesktop={getAiSettings:async()=>({openai:{hasApiKey:true}})};
  });
  const jobs=["running","waiting","waiting","failed","done"].map((state,i)=>({
    id:"job-"+i, token:"token-"+i, title:"Card "+i, state, style:"classic",imageModel:"fixture",
    ownsPreview:state==="failed", reason:state==="failed"?"mismatch label":undefined
  }));
  await page.route("**/api/studio",async route=>{
    if(route.request().method()==="POST"){
      expect(route.request().postDataJSON()).toEqual({action:"cancel",token:"token-2"});
      jobs.splice(2,1);
    }
    await route.fulfill({json:{ready:1,pending:[],review:2,paused:false,jobs,
      previews:[{id:"manual",title:"Manual"},{id:"job-3",title:"Card 3"}]}});
  });
  await page.goto("/settings?section=ai#ai-settings");
  await page.getByRole("button",{name:"待确认 2"}).click();
  const dialog=page.locator("dialog.studio-jobs");
  const cards=dialog.locator(".studio-job");
  await expect(cards).toHaveCount(2);
  await expect(cards.locator("a")).toHaveText(["Manual","Card 3"]);
  const status=dialog.getByLabel("任务状态");
  await status.selectOption("failed");
  await expect(cards.locator("a")).toHaveText(["Card 3"]);
  await status.selectOption("active");
  await expect(cards).toHaveCount(3);
  await expect(cards.first().getByRole("button")).toHaveCount(0);
  await cards.filter({hasText:"Card 2"}).getByRole("button",{name:"取消"}).click();
  await expect(cards.locator("a")).toHaveText(["Card 0","Card 1"]);
  await page.keyboard.press("Escape");
  await page.getByRole("button",{name:/查看生成任务/}).click();
  await expect(status).toHaveValue("all");
  await expect(cards).toHaveCount(5);
});

test("changing the default service never forwards a style-specific model to a different provider",async({page})=>{
  await page.addInitScript(()=>{
    window.cardVaultDesktop={getAiSettings:async()=>({studio:{provider:"openai",routes:{
      classic:{imageModel:"image-dedicated"}, archive:{readerModel:"reader-dedicated"},
      match:{imageProvider:"minimax",imageModel:"image-mini"}
    }}}),saveAiSettings:async draft=>{window.__studioDraft=draft;return draft;}};
  });
  await page.goto("/settings?section=ai#ai-settings",{waitUntil:"networkidle"});
  const studio=page.locator(".studio-configuration");
  const panel=studio.locator(".cv-routes");
  await studio.getByRole("combobox",{name:"生图服务",exact:true}).selectOption("minimax");
  await expect(studio.locator(".cv-other-service")).toContainText("经典展馆、私藏档案 使用 OpenAI");
  await panel.locator(".cv-advanced-toggle").click();
  await expect(panel.getByLabel("单卡生图")).toHaveValue("openai");
  await expect(panel.getByLabel("生图模型")).toHaveValue("image-dedicated");
  await panel.getByLabel("要设置的样式").selectOption("archive");
  await expect(panel.getByLabel("判卡与核对")).toHaveValue("openai");
  await expect(panel.getByLabel("读图模型")).toHaveValue("reader-dedicated");
  await expect(panel.getByLabel("单卡生图")).toHaveValue("");
  await panel.getByLabel("要设置的样式").selectOption("album");
  await expect(panel.getByLabel("单卡生图")).toHaveValue("");
  await expect(panel.getByLabel("生图模型")).toHaveValue("");
  await panel.getByLabel("生图模型").selectOption("@manual");
  await panel.getByLabel("生图模型").fill("manual-image");
  await panel.getByText("恢复默认模型").click();
  await expect(panel.getByRole("combobox",{name:"生图模型",exact:true})).toHaveValue("");
  await studio.getByRole("button",{name:"保存设置",exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>window.__studioDraft?.studio?.routes)).toEqual({
    classic:{imageModel:"image-dedicated",imageProvider:"openai"},
    archive:{readerModel:"reader-dedicated",readerProvider:"openai"},
    match:{imageProvider:"minimax",imageModel:"image-mini"}
  });
});

test("studio lists stay separate across services and stale key lookups never change a menu",async({page})=>{
  await page.addInitScript(()=>{
    window.cardVaultDesktop={getAiSettings:async()=>({
      studio:{keySource:"independent",minimaxKeySource:"independent",model:"studio-1"}
    })};
    const original=window.fetch.bind(window);
    window.lookups=[];
    window.fetch=(url,options)=>{
      if(url!=="/api/studio/connection") return original(url,options);
      const command=JSON.parse(options.body);
      window.lookups.push(command);
      if(command.provider==="minimax") return Promise.resolve(Response.json({result:"ready",models:["MiniMax-H3-Image"],readerModels:["reader-mini"]}));
      if(command.key==="first-key") return new Promise(resolve=>{
        window.completePrevious=()=>resolve(Response.json({result:"ready",models:["stale"],readerModels:["old-reader"]}));
      });
      if(command.key==="error-key")return Promise.resolve(Response.json({result:"access"},{status:502}));
      return Promise.resolve(Response.json({result:"ready",models:["studio-2"],readerModels:["reader-openai"]}));
    };
  });
  await page.goto("/settings?section=ai#ai-settings",{waitUntil:"networkidle"});
  const studio=page.locator(".studio-configuration");
  const advanced=studio.locator(".cv-routes");
  const secret=studio.getByLabel("生图专用密钥");
  const load=studio.locator(".ai-actions").getByRole("button",{name:"读取模型"});
  const reader=advanced.getByLabel("读图模型");
  const image=advanced.getByLabel("生图模型");
  await advanced.locator(".cv-advanced-toggle").click();
  await advanced.getByLabel("判卡与核对").selectOption("minimax");
  await secret.fill("first-key");
  await load.click();
  await expect.poll(()=>page.evaluate(()=>window.lookups.length)).toBe(2);
  await secret.fill("second-key");
  await load.click();
  await expect(reader.locator("option[value=reader-mini]")).toHaveCount(1);
  await reader.selectOption("reader-mini");
  await image.selectOption("studio-2");
  await page.evaluate(()=>window.completePrevious());
  await expect(image.locator("option[value=stale]")).toHaveCount(0);
  await expect(reader.locator("option[value=reader-openai]")).toHaveCount(0);
  await expect(image).toHaveValue("studio-2");
  await expect(advanced.getByText("对比模型效果")).toBeDisabled();
  await secret.fill("error-key");
  await load.click();
  await expect(studio.getByRole("status")).toContainText("请检查密钥及权限");
  await expect(reader).toHaveValue("reader-mini");
  await expect(image).toHaveValue("studio-2");
  const commands=await page.evaluate(()=>window.lookups);
  expect(commands).toHaveLength(6);
  for(const cmd of commands.filter(x=>x.provider==="minimax")) expect(cmd).toEqual({provider:"minimax",source:"independent",action:"models"});
  expect(commands.filter(x=>x.provider==="openai").map(x=>x.key)).toEqual(["first-key","second-key","error-key"]);
});
