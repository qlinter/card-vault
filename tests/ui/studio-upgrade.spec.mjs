import {test,expect} from "@playwright/test";
import {withUiDatabase,deleteTestDraft} from "./database-fixture.mjs";
import path from "node:path";
import {writeFile} from "node:fs/promises";
import sharp from "sharp";

const fixture=name=>path.resolve("public/studio-style/"+name+".jpg");
const sample=fixture("sample-album-ivory");
const snap=async(locator,name)=>{
  await locator.screenshot({path:"logs/studio-clarity/"+name+".png",animations:"disabled",style:".topbar {visibility:hidden}"});
};
const noOverflow=async locator=>{
  await expect.poll(()=>locator.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(2);
};
const size=(page,width)=>page.setViewportSize({width,height:width>700?1000:844});
const editor="/cards/ui-card-1/edit";
const statusApi="**/api/studio?id=ui-card-1";

for (const en of [false,true]) {
  const suffix=en?"en":"zh";
  test("entry keeps a separate studio source and restores locked zero, corners and save-only from a draft "+suffix,async({page,request,context,baseURL})=>{
    if(en)await context.addCookies([{name:"card_vault_ui_locale",value:"en",url:baseURL}]);
    let draft;
    try {
      await page.goto("/cards/new",{waitUntil:"networkidle"});
      const form=page.locator("[data-card-entry-form=true]");
      await form.locator("input[name=images]").setInputFiles([sample,fixture("sample-classic")]);
      const entry=form.locator(".cv-entry");
      await expect(entry).toBeVisible();
      await expect(entry.getByRole("status")).toHaveCount(0);
      await expect(entry.locator(".cv-entry-note")).toHaveCount(0);
      await expect(entry.locator("option[value=generate]")).toBeDisabled();
      await expect(entry.locator(".cv-album-note")).toContainText(en?"Save and View":"保存并查看");
      const guide=entry.locator(".cv-entry-guide");
      await expect(guide).toBeHidden();
      await snap(entry,"entry-compact-"+suffix);
      await entry.locator(".cv-explain").click();
      await expect(guide).toBeVisible();
      await expect(guide.locator("dt")).toHaveCount(5);
      await expect(guide).toContainText(en?"0° keeps the original":"0° 保持原方向");
      await expect(guide).toContainText(en?"Settings → AI":"设置 → AI");
      await snap(entry,"entry-help-"+suffix);
      await entry.locator(".cv-explain").click();
      await expect(guide).toBeHidden();
      await entry.getByRole("button",{name:en?"Frame & rotate":"取景与方向"}).click();
      await entry.locator(".cv-photo-picker button").nth(1).click();
      await expect(entry.locator(".cv-entry-detail p")).toHaveCount(0);
      await entry.getByRole("button",{name:"0°",exact:true}).click();
      const handle=entry.locator(".cv-handle").first();
      await handle.press("Shift+ArrowRight");
      await handle.press("Shift+ArrowDown");
      const state=async()=>JSON.parse(await entry.locator("input[name=studioEntry]").inputValue());
      expect(await state()).toMatchObject({source:"new:1",frame:{rotation:0,points:[.02,.02,1,0,1,1,0,1]}});
      await expect(form.locator("[name=frontChoice]")).toHaveValue("new:0");
      await expect(form.locator("[name=newImageRotations]")).toHaveValue("[0,0]");
      await entry.locator("select").nth(1).selectOption("match");
      await snap(entry,"entry-"+suffix);
      await size(page,320);
      await noOverflow(entry);
      await snap(entry,"entry-narrow-"+suffix);
      await entry.locator("select").first().selectOption("skip");
      await expect(entry.locator(".cv-frame")).toHaveCount(0);
      await expect(entry.getByRole("status")).toHaveCount(0);
      await expect.poll(()=>withUiDatabase(db=>db.prepare("SELECT id FROM CardEntryDraft WHERE valuesJson LIKE '%\"mode\":\"skip\"%'").get()?.id)).toBeTruthy();
      draft=withUiDatabase(db=>db.prepare("SELECT id FROM CardEntryDraft WHERE valuesJson LIKE '%\"mode\":\"skip\"%'").get().id);
      await page.goto("/cards/new?draft="+draft,{waitUntil:"networkidle"});
      await expect(entry.locator("select").first()).toHaveValue("skip");
      expect(await state()).toMatchObject({mode:"skip",source:"new:1",style:"match",frame:{rotation:0}});
      await entry.locator("select").first().selectOption("follow");
      await form.locator("input[name=images]").setInputFiles([sample,fixture("sample-classic")]);
      expect((await state()).frame).toBeUndefined();
      expect((await state()).source).toBeUndefined();
    } finally {
      draft??=new URL(page.url()).searchParams.get("draft");
      await page.goto("about:blank");
      if(draft)await deleteTestDraft(request,baseURL,draft);
    }
  });

  test("framing waits for a selection and a linked comparison keeps both contexts "+suffix,async({page,context,baseURL})=>{
    if(en)await context.addCookies([{name:"card_vault_ui_locale",value:"en",url:baseURL}]);
    let decision;
    await page.route("**/api/studio",async route=>{
      if(route.request().method()==="POST")decision=route.request().postDataJSON();
      await route.fulfill({json:{ok:true}});
    });
    await page.route("**/api/studio?image=*",route=>route.fulfill({path:sample,contentType:"image/jpeg"}));
    await page.route(statusApi,async route=>{
      const status=await (await route.fetch()).json();
      const original=status.photos[0];
      const shared={...status,photo:{id:original.id,version:original.version},jobToken:"one-job",style:"classic",
        defaults:{style:"classic",available:["classic"]},hasKey:true};
      await route.fulfill({json:decision ? {...shared, candidate:"preview-1",state:"review",canRecheck:true,
        evidence:"/studio-style/sample-classic.jpg",issues:[
          {field:"serial",result:"unsure",original:[.426,.721,.574,.757],candidate:[.428,.706,.572,.739]},
          {field:"autoGrade",result:"unsure"}]}
        : {...shared,state:"input",input:{token:"choose-1",reason:"multiple",regions:[[.1,.05,.45,.05,.45,.93,.1,.93],[.55,.05,.9,.05,.9,.93,.55,.93]]}}});
    });
    await page.goto(editor+"#studio-image",{waitUntil:"networkidle"});
    const panel=page.locator("#studio-image");
    const confirm=panel.getByRole("button",{name:en?"Confirm & continue":"确认并继续"});
    await expect(confirm).toBeDisabled();
    await panel.getByRole("button",{name:en?"Select card 2":"选择实物 2"}).click();
    await panel.getByRole("button",{name:"0°",exact:true}).click();
    await snap(panel,"held-"+suffix);
    await confirm.click();
    await expect.poll(()=>decision?.inputToken).toBe("choose-1");
    expect(decision.frame).toEqual({rotation:0,points:[.55,.05,.9,.05,.9,.93,.55,.93]});
    await panel.getByRole("button",{name:en?/Compare details/:/细节对照/}).click();
    const compare=page.locator("dialog.cv-comparison");
    await expect(compare).toBeVisible();
    await expect(compare.locator(".cv-target")).toHaveCount(2);
    await expect(compare.locator("output")).not.toHaveText("1.0×");
    await snap(compare,"comparison-"+suffix);
    await compare.locator(".cv-issues button").last().click();
    await expect(compare.locator(".cv-target")).toHaveCount(0);
    await expect(compare.locator("output")).toHaveText("1.0×");
    await compare.getByRole("button",{name:en?"Zoom in":"放大",exact:true}).click();
    await expect(compare.locator("output")).toHaveText("1.5×");
    await compare.locator(".cv-pan").first().press("ArrowRight");
    const positions=()=>compare.locator(".cv-compare-position").evaluateAll(items=>items.map(el=>el.style.transform));
    const linked=await positions();
    expect(linked[0]).toBe(linked[1]);
    await compare.getByRole("button",{name:en?"Linked pan":"联动拖移"}).click();
    await compare.locator(".cv-pan").first().press("ArrowLeft");
    const unlinked=await positions();
    expect(unlinked[0]).not.toBe(unlinked[1]);
    await size(page,320);
    await noOverflow(compare);
    await snap(compare,"comparison-narrow-"+suffix);
    await page.keyboard.press("Escape");
    await expect(compare).not.toBeVisible();
  });
}

test("discarding a proposed replacement preserves its framing and exposes a single generation action",async({page})=>{
  const commands=[];
  const status=await (await page.request.get("/api/studio?id=ui-card-1")).json();
  await page.route("**/api/studio",async route=>{
    commands.push(route.request().postDataJSON());
    await route.fulfill({json:{ok:true}});
  });
  await page.route("**/api/studio?image=*",route=>route.fulfill({path:sample,contentType:"image/jpeg"}));
  await page.route(statusApi,async route=>{
    const current=status.photos[0];
    const shared={...status,defaults:{style:"classic",available:["classic","match"]},hasKey:true};
    const proposed={photo:{id:current.id,version:current.version},frame:{rotation:90},jobToken:"job-demo",
      style:"match",candidate:"candidate-demo",state:"review"};
    await route.fulfill({json:commands.length ? shared : {...shared,...proposed}});
  });
  await page.goto(editor+"#studio-image",{waitUntil:"networkidle"});
  const panel=page.locator("#studio-image");
  await panel.getByRole("button",{name:"放弃新图并调整取景"}).click();
  await expect(panel.getByRole("button",{name:"90°",exact:true})).toHaveAttribute("aria-pressed","true");
  expect(commands).toHaveLength(1);
  expect(commands[0]).toMatchObject({action:"discard",candidate:"candidate-demo"});
  await expect(panel.getByRole("button",{name:/^(生成展馆图|重新生成)$/})).toHaveCount(0);
  await expect(panel.getByLabel("本次样式")).toHaveValue("match");
  const stage=panel.locator(".cv-frame-box");
  await stage.scrollIntoViewIfNeeded();
  const frame=await stage.boundingBox();
  // Top-left in the original appears at top-right after a 90° clockwise turn.
  const handle=panel.locator(".cv-handle").first();
  await handle.hover();
  await page.mouse.down();
  await page.mouse.move(frame.x+.93*frame.width,frame.y+.12*frame.height,{steps:6});
  await page.mouse.up();
  await panel.getByRole("button",{name:"按本次取景生成"}).click();
  await expect.poll(()=>commands.length).toBe(2);
  expect(commands[1]).toMatchObject({style:"match",frame:{rotation:90}});
  expect(commands[1].frame.points[0]).toBeCloseTo(.12,1);
  expect(commands[1].frame.points[1]).toBeCloseTo(.07,1);
  await expect(panel.getByRole("button",{name:"取景与样式"})).toBeEnabled();
  await page.unrouteAll({behavior:"wait"});
});

test("style overrides and trial require a quote and a voluntary cost confirmation",async({page})=>{
  const submitted=[];
  await page.addInitScript(()=>{
    window.cardVaultDesktop={
      getAiSettings:async()=>({provider:"deepseek",openai:{hasApiKey:true}}),
      saveAiSettings:async draft=>{window.__chosen=draft;return draft;}
    };
  });
  const listings=[];
  await page.route("**/api/studio/connection",async route=>{
    const body=route.request().postDataJSON();
    listings.push(body);
    const options=body.provider==="openai" ? {readerModels:["reader-A","gpt-5.4-mini"],models:["gpt-image-2","gpt-image-1.5"]} :
      {readerModels:["MiniMax-M4"],models:["MiniMax-H3-Image","candidate"]};
    await route.fulfill({json:{result:"ready",...options}});
  });
  const offer={sameReader:true,reads:3,images:2,
    lines:[{readerProvider:"openai",reader:"gpt-5.4-mini",imageProvider:"openai",image:"gpt-image-2",reads:2},
      {readerProvider:"openai",reader:"gpt-5.4-mini",imageProvider:"minimax",image:"candidate",reads:1}]};
  const quoted={ticket:"trial-1",style:{style:"classic",album:"ivory",archive:"navy"},offer,active:0,results:[],stage:"quoted"};
  const completed={...quoted,stage:"done",startedAt:Date.now(),results:[{index:0,ms:900},{index:1,ms:870}]};
  await page.route("**/api/studio/trial**",async route=>{
    const req=route.request();
    if(req.method()==="POST") {
      const data=req.postDataJSON();
      submitted.push(data);
      await route.fulfill({json:data.action==="quote"?quoted:{ok:true}});
    } else if(req.url().includes("image=")) await route.fulfill({path:sample,contentType:"image/jpeg"});
    else if(req.url().includes("ticket="))await route.fulfill({json:completed});
    else if(req.url().includes("recent="))await route.fulfill({json:{recent:submitted.length===2 ? completed : null}});
    else await route.fulfill({json:{cards:[{id:"ui-card-1",cardTitle:"Fixture"}]}});
  });
  await page.goto("/settings?section=ai#ai-settings",{waitUntil:"networkidle"});
  const section=page.locator(".cv-routes");
  await section.getByRole("button",{name:/高级设置/}).click();
  const compareButton=section.getByRole("button",{name:"对比模型效果",exact:true});
  await expect(compareButton).toBeDisabled();
  await expect(section).not.toContainText(/单价|估算|同卡对照/);
  await expect(section.locator("input[type=number]")).toHaveCount(0);
  await expect(section.locator(".cv-routes-body small")).toHaveCount(0);
  const reader=section.getByLabel("读图模型");
  const image=section.getByLabel("生图模型");
  const style=section.locator(".cv-route-style select");
  await style.selectOption("match");
  await expect(page.locator("input[name=studio-style]").first()).toBeChecked();
  await section.getByLabel("判卡与核对").selectOption("minimax");
  await expect(compareButton).toBeEnabled();
  await section.getByText("恢复默认模型").click();
  await expect(compareButton).toBeDisabled();
  await style.selectOption("classic");
  await section.getByLabel("判卡与核对").selectOption("openai");
  await section.getByLabel("单卡生图").selectOption("minimax");
  await image.selectOption("@manual");
  await image.fill("bad model");
  const save=page.locator(".studio-configuration .ai-actions").getByText("保存设置");
  await expect(save).toBeDisabled();
  await expect(compareButton).toBeDisabled();
  await image.fill("manual-id");
  await section.getByText("从列表选择").click();
  await expect(image).toHaveValue("manual-id");
  await page.locator(".studio-configuration .ai-actions").getByText("读取模型").click();
  await expect(image.locator("option[value=candidate]")).toHaveCount(1);
  expect(listings).toHaveLength(2);
  expect(listings.map(i=>i.provider).sort()).toEqual(["minimax","openai"]);
  await expect(image).toHaveValue("manual-id");
  await expect(image.locator("option[value=reader-A]")).toHaveCount(0);
  await reader.selectOption("reader-A");
  await image.selectOption("candidate");
  await expect(reader).toHaveValue("reader-A");
  await reader.selectOption("gpt-5.4-mini");
  await expect(save).toBeEnabled();
  await expect(section.locator(".cv-trial-actions")).toContainText("可能收费");
  await snap(section,"routes");
  await size(page,320);
  await noOverflow(section);
  await snap(section,"routes-narrow");
  await size(page,1440);
  await compareButton.click();
  const dialog=page.locator(".cv-trial");
  await expect(dialog).toContainText("不改设置或藏图");
  await dialog.getByText("选择最近的卡").click();
  expect(submitted).toHaveLength(0);
  await dialog.getByText("下一步 · 查看模型与次数").click();
  await expect(dialog).toContainText("最多读图 3 次、生图 2 次");
  await expect(dialog).not.toContainText(/单价|估算|¥/);
  expect(submitted).toHaveLength(1);
  expect(submitted[0].route).toEqual({readerProvider:"openai",readerModel:"gpt-5.4-mini",imageProvider:"minimax",imageModel:"candidate"});
  expect(submitted[0].baseline).toBeUndefined();
  const start=dialog.getByText("确认并测试");
  await expect(start).toBeDisabled();
  await snap(dialog,"trial");
  await size(page,320);
  await noOverflow(dialog);
  await dialog.getByRole("checkbox").check();
  await start.click();
  await expect(dialog.getByText("对比完成")).toBeVisible();
  expect(submitted[1]).toEqual({action:"start",ticket:"trial-1",acceptCost:true});
  expect(await page.evaluate(()=>window.__chosen)).toBeUndefined();
  await dialog.getByText("关闭").click();
  await section.getByText(/最近一次对比/).click();
  await expect(dialog.getByText("对比完成")).toBeVisible();
  await dialog.getByText("关闭").click();
  expect(submitted).toHaveLength(2);
  await page.locator(".studio-configuration .ai-actions").getByText("保存设置").click();
  await expect.poll(()=>page.evaluate(()=>window.__chosen?.studio?.routes?.classic?.imageModel)).toBe("candidate");
  expect(await page.evaluate(()=>window.__chosen.studio.style)).toBe("classic");
  expect(await page.evaluate(()=>window.__chosen.studio.routes.match)).toBeUndefined();
});

test("front and back must both be confirmed for a local JPG and for share preview",async({page})=>{
  withUiDatabase(db=>db.prepare("INSERT INTO CardImage(id,cardId,path,rotation,sortOrder) VALUES ('cv-back','ui-card-1','/media/ui-card-2.webp',90,2)").run());
  try {
    await page.goto("/cards/ui-card-1",{waitUntil:"networkidle"});
    const action=page.locator(".card-images-heading").getByRole("button",{name:"双面画册"});
    await expect(action).toBeVisible();
    await snap(page.locator(".archive-image-panel"),"album-entry");
    await action.click();
    await expect(page.locator(".cv-album .cv-side")).toHaveCount(2);
    await page.keyboard.press("Escape");
    await page.goto(editor,{waitUntil:"networkidle"});
    const editAlbum=page.locator("#studio-image").getByRole("button",{name:"双面画册"});
    await expect(editAlbum).toBeEnabled();
    const remove=page.locator(".card-image-edit-item input[type=checkbox]").last();
    await remove.check();
    await expect(editAlbum).toBeDisabled();
    await expect(page.getByText("请先保存照片更改，再制作双面画册。")).toBeVisible();
    await remove.uncheck();
    await editAlbum.click();
    const dialog=page.locator(".cv-album");
    const preview=dialog.getByText("预览双面画册");
    await expect(preview).toBeDisabled();
    const front=dialog.getByRole("checkbox").first();
    const back=dialog.getByRole("checkbox").last();
    await front.check();await back.check();
    await expect(preview).toBeEnabled();
    await dialog.locator(".cv-side").first().getByRole("button",{name:"90°",exact:true}).click();
    await expect(front).not.toBeChecked();
    await expect(back).toBeChecked();
    await front.check();
    await snap(dialog,"album");
    await size(page,320);
    await noOverflow(dialog);
    await size(page,1440);
    await preview.click();
    const download=dialog.getByText("导出画册 JPG");
    await expect(download).toBeVisible();
    await snap(dialog,"album-ready");
    const [saved]=await Promise.all([page.waitForEvent("download"),download.click()]);
    const meta=await sharp(await saved.path()).metadata();
    expect(meta.format).toBe("jpeg");
    expect(Math.max(meta.width,meta.height)).toBe(3200);
    await dialog.getByText("关闭").click();
    await page.goto("/shares/ui-share-1/edit",{waitUntil:"networkidle"});
    await page.locator(".share-wizard-actions").getByText("下一步").click();
    await page.locator(".share-custom-tools summary").click();
    await page.locator(".share-editor-v2-tab").filter({hasText:"单卡展示"}).click();
    await page.locator(".share-item-edit-card").first().getByText("双面画册").click();
    await front.check();await back.check();
    await preview.click();
    await dialog.getByText("用于本次分享").click();
    await expect(page.locator("[name=albumsJson]")).toHaveValue(/ui-card-1/);
    await expect(page.locator(".share-live-preview iframe")).toHaveAttribute("srcdoc",/api\/studio\/album/);
    await page.getByText("恢复默认图片").click();
    await expect(page.locator("[name=albumsJson]")).toHaveValue("[]");
  } finally {
    await page.goto("about:blank");
    withUiDatabase(db=>db.prepare("DELETE FROM CardImage WHERE id='cv-back'").run());
  }
});

test("entry mode and style stay independent without redundant generation messages",async({page})=>{
  const config=new URL("../.ui-test-runtime/ai-fixture.json",import.meta.url);
  await page.route("**/api/card-entry/drafts**",route=>route.abort());
  try {
    for(const automatic of [false,true]){
      // The dummy key only enables the selectors. Do not save a card or start a job.
      await writeFile(config,JSON.stringify({openai:{apiKey:"ui-fixture-only"},studio:{
        style:"archive",automatic,routes:{match:{readerProvider:"minimax"}}
      }}));
      await page.goto("/cards/new",{waitUntil:"networkidle"});
      const form=page.locator("[data-card-entry-form=true]");
      await form.locator("input[name=images]").setInputFiles([sample,fixture("sample-classic")]);
      const entry=form.locator(".cv-entry");
      const mode=entry.getByLabel("保存后的处理");
      const style=entry.getByLabel("本次样式");
      const choice=async()=>JSON.parse(await entry.locator("[name=studioEntry]").inputValue());
      await expect(mode).toHaveValue("follow");
      await expect(style.locator("option:checked")).toContainText("私藏档案");
      await expect(entry.getByRole("status")).toHaveCount(0);
      await mode.selectOption("skip");
      expect(await choice()).toEqual({mode:"skip"});
      await expect(entry.getByRole("status")).toHaveCount(0);
      await mode.selectOption("generate");
      await style.selectOption("classic");
      await entry.getByRole("button",{name:"取景与方向"}).click();
      await entry.locator(".cv-photo-picker button").last().click();
      expect(await choice()).toEqual({mode:"generate",source:"new:1",style:"classic"});
      await expect(entry.getByRole("status")).toHaveCount(0);
      await expect(entry.locator(".cv-entry-detail p")).toHaveCount(0);
      await expect(entry).not.toContainText(/全局自动生成已|本次保存后生成|本次不生图|所选区域将发送/);
      await style.selectOption("match");
      await expect(entry.getByRole("status")).toHaveText("缺少密钥，仅存档");
      await expect(mode.locator("option[value=generate]")).toBeDisabled();
      await style.selectOption("");
      await mode.selectOption("follow");
      await expect(style.locator("option:checked")).toContainText("私藏档案");
      expect(await choice()).toEqual({mode:"follow",source:"new:1"});
      await expect(entry.getByRole("status")).toHaveCount(0);
      await page.goto("about:blank");
    }
  } finally {
    await writeFile(config,"{}");
  }
});

test("album stays discoverable with one photo and takes the owner to the upload field",async({page})=>{
  await page.goto("/cards/ui-card-1",{waitUntil:"networkidle"});
  for (const width of [1100,320]) {
    await size(page,width);
    const header=page.locator(".card-images-heading");
    await noOverflow(header);
    await header.getByRole("button",{name:"双面画册"}).click();
    const dialog=page.locator("dialog.cv-album");
    await expect(dialog).toContainText("正面和背面各一张照片");
    await expect(dialog.getByText("预览双面画册")).toHaveCount(0);
    await noOverflow(dialog);
    if(width===1100) {
      await snap(dialog,"album-helper");
      await page.keyboard.press("Escape");
    } else {
      await dialog.getByRole("link",{name:"添加照片"}).click();
    }
  }
  await expect(page).toHaveURL(/edit#archive-images$/);
  await expect(page.locator("#archive-images")).toBeInViewport();
  await page.locator("#studio-image").getByRole("button",{name:"双面画册"}).click();
  await expect(page.locator(".cv-album")).toContainText("正面和背面各一张照片");
  await page.keyboard.press("Escape");
  await page.locator('[name="images"]').setInputFiles([sample]);
  await expect(page.locator("#studio-image").getByRole("button",{name:"双面画册"})).toBeDisabled();
  await expect(page.locator("#studio-image")).toContainText("请先保存照片更改");
});

test("empty archives direct both languages to photo upload without a studio request",async({page,context,baseURL})=>{
  withUiDatabase(db=>db.prepare("INSERT INTO Card(id,playerName,cardTitle,sport) VALUES('cv-no-photos','Empty archive','No images','Basketball')").run());
  const requests=[];
  await page.route("**/api/studio**",route=>{
    requests.push(route.request().url());
    return route.abort();
  });
  try {
    for (const en of [false,true]){
      await context.addCookies([{name:"card_vault_ui_locale",value:en?"en":"zh",url:baseURL}]);
      await size(page,en?320:1440);
      await page.goto("/cards/cv-no-photos",{waitUntil:"networkidle"});
      const actions=page.locator(".archive-info .cv-toolbar");
      await noOverflow(actions);
      const albumName=en?"Double-sided album":"双面画册";
      const target=/\/cards\/cv-no-photos\/edit#archive-images$/;
      await expect(actions.getByRole("link",{name:en?"Add photos":"添加图片"})).toHaveAttribute("href",target);
      await actions.getByRole("button",{name:albumName}).click();
      const help=page.locator("dialog.cv-album");
      await expect(help).toContainText(en?"Save one photo of each side first":"请先保存正面和背面各一张照片");
      await help.getByRole("link",{name:en?"Add photos":"添加照片"}).click();
      await expect(page).toHaveURL(target);
      await expect(page.locator("#archive-images")).toBeInViewport();
      await expect(page.locator("input[name=images]")).toHaveCount(1);
      await page.getByRole("button",{name:albumName}).click();
      await expect(help).toBeVisible();
      await page.keyboard.press("Escape");
      await page.locator("input[name=images]").setInputFiles([sample,fixture("sample-classic")]);
      await expect(page.getByRole("button",{name:albumName})).toBeDisabled();
      await expect(page.getByText(en?"Save photo changes before making a double-sided album.":"请先保存照片更改，再制作双面画册。")).toBeVisible();
    }
    expect(requests).toEqual([]);
  } finally {
    await page.goto("about:blank");
    withUiDatabase(db=>db.prepare("DELETE FROM Card WHERE id='cv-no-photos'").run());
  }
});
