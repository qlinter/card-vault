import { expect, test } from "@playwright/test";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { uiDatabasePath, withUiDatabase } from "./database-fixture.mjs";

test.beforeEach(async ({page}) => {
  await page.addInitScript(()=>{
    window.cardVaultDesktop={getAiSettings:async()=>({openai:{hasApiKey:true}})};
  });
});

test("missing images require an explicit selection across pages and stale lists never resubmit", async ({page})=>{
  const cards=Array.from({length:23},(_,index)=>({
    id:"id-"+index, title:"Chrome "+(index+1), player:index<2?"Test Racer":"Test Player",
    number:"#"+(100+index),serial:(index+1)+"/99",path:"/media/ui-card-1.webp",rotation:index===0?90:0
  }));
  const submissions=[];
  await page.route("**/thumbnails/ui-card-1.webp.home.webp",route=>route.fulfill({path:"public/studio-style/sample-album-slate.jpg"}));
  await page.route("**/api/studio?batch=1",route=>route.fulfill({json:{
    cards,style:"archive",archive:"wine",imageModel:"gpt-image-2",revision:"v"+submissions.length
  }}));
  await page.route("**/api/studio",route=>{
    if (route.request().method()==="POST") {
      submissions.push(route.request().postDataJSON());
      return route.fulfill({status:submissions.length===1?409:200,json:{}});
    }
    return route.fulfill({json:{pending:cards.map(card=>card.id),ready:0,paused:false,jobs:[],review:0}});
  });
  await page.goto("/settings?section=ai#ai-settings");
  await page.getByRole("button",{name:"补生成展馆图"}).click();
  const dialog=page.locator("dialog.studio-batch");
  const submit=dialog.getByRole("button",{name:/加入队列/});
  const rows=dialog.locator(".studio-batch-card");
  await expect(submit).toBeDisabled();
  await expect(dialog).toContainText("私藏档案 · 酒红");
  await expect(rows).toHaveCount(20);
  const limit = dialog.getByRole("spinbutton", { name: "本次上限" });
  await limit.fill("2");
  await dialog.getByRole("button", { name: "选前 · 2" }).click();
  await expect(dialog.locator(".studio-batch-card input:checked")).toHaveCount(2);
  await expect(rows.nth(2).locator("input")).toBeDisabled();
  await dialog.getByRole("button", { name: "取消全选 · 2" }).click();
  await expect(dialog.locator(".studio-batch-card input:checked")).toHaveCount(0);
  await dialog.getByRole("button", { name: "选前 · 2" }).click();
  await limit.fill("1");
  await expect(submit).toBeDisabled();
  await expect(dialog.getByRole("alert")).toContainText("至少为 2");
  await limit.clear();
  await rows.nth(1).click();
  await dialog.getByRole("button",{name:"下一页"}).click();
  await expect(rows).toHaveCount(3);
  await rows.last().click();
  await dialog.getByLabel("只看已选").check();
  await expect(rows).toHaveCount(2);
  await expect(rows.last()).toContainText("#122");
  await dialog.getByLabel("只看已选").uncheck();
  const query=dialog.getByRole("searchbox");
  await query.fill("RACER chrome");
  await expect(rows).toHaveCount(2);
  await dialog.getByRole("button",{name:"全选匹配项 · 2"}).click();
  await expect(submit).toHaveText("加入队列 · 3");
  await expect(dialog.getByRole("status")).toContainText("另有 1 张");
  await expect(rows.first().locator("img")).toHaveAttribute("data-fitted","true");
  await dialog.screenshot({path:"logs/v180-batch-selection.png"});
  await submit.click();
  await expect(dialog.getByRole("alert")).toContainText("请重新选择");
  await expect(submit).toBeDisabled();
  expect(submissions).toEqual([{action:"selected",ids:["id-0","id-22","id-1"],revision:"v0"}]);
  await page.setViewportSize({width:390,height:800});
  await query.fill("#120");
  await limit.fill("1");
  await dialog.getByLabel("首图识别不确定时跳过").check();
  await expect(rows).toHaveCount(1);
  await rows.first().click();
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  await submit.click();
  await expect(dialog).toHaveCount(0);
  expect(submissions[1]).toEqual({action:"selected",ids:["id-20"],revision:"v1",limit:1,requireConfidentFront:true});
});

test("review compares fronts and previews in place, keeps settings, skips and protects newer photos", async ({page,request})=>{
  const folder=path.join(path.dirname(uiDatabasePath),"studio-images");
  const ids=["review-a","review-b"];
  const status=async id=>(await request.get("/api/studio?id="+id)).json();
  await mkdir(folder,{recursive:true});
  const files=[];
  const sample=await sharp("public/studio-style/sample-album-slate.jpg").rotate(270).webp().toBuffer();
  await page.route("**/media/ui-card-1.webp",route=>route.fulfill({contentType:"image/webp",body:sample}));
  const original=await sharp("public/studio-style/sample-archive-navy.jpg").png().toBuffer();
  const proposed=await sharp("public/studio-style/sample-album-ivory.jpg").png().toBuffer();
  withUiDatabase(db=>{
    for(const id of ids) {
      db.prepare("INSERT INTO Card(id,playerName,cardTitle,sport) VALUES(?,?,?,'Basketball')").run(id,"1986 Fleer",id==="review-a"?"Basketball #57":"Basketball #58");
      db.prepare("INSERT INTO CardImage(id,cardId,path,rotation) VALUES(?,?,?,90)").run(id+"-front",id,"/media/ui-card-1.webp");
    }
  });
  try {
    for(const id of ids) {
      const file=path.join(folder,(await status(id)).version);
      files.push(file);
      await writeFile(file+".preview",proposed);
    }
    await writeFile(files[0],original);
    await writeFile(files[0]+".error","uncertain label");
    await page.goto("/settings?section=ai#ai-settings");
    await page.locator(".cv-advanced-toggle").click();
    const model=page.getByLabel("图片模型",{exact:true});
    await model.fill("unsaved-edit");
    await page.getByRole("button",{name:"待确认 2"}).click();
    const jobs=page.locator("dialog.studio-jobs").first();
    const row=jobs.locator(".studio-job").filter({hasText:"#57"});
    await row.getByRole("button",{name:"核对"}).click();
    const review=page.locator("dialog.studio-review");
    const adopt=review.getByRole("button",{name:"采用新图"});
    await expect(adopt).toBeEnabled();
    await expect(review).toContainText("评级与认证");
    await expect(review.locator("figure")).toHaveCount(3);
    await expect(review.getByAltText("录入首图")).toHaveCSS("transform",/matrix\(0, 1, -1, 0,/);
    await expect(review.locator('figure img[data-fitted="true"]')).toHaveCount(3);
    await review.screenshot({path:"logs/v180-studio-compare.png"});
    await page.setViewportSize({width:390,height:844});
    await review.screenshot({path:"logs/v180-studio-compare-small.png"});
    await page.setViewportSize({width:1440,height:1000});
    await review.getByRole("button",{name:"待采用的展馆图"}).click();
    const lightbox=review.locator("dialog.showcase-lightbox");
    await expect(lightbox).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(lightbox.locator(".showcase-lightbox-title")).toHaveText("录入首图");
    await page.keyboard.press("Escape");
    await expect(lightbox).toHaveCount(0);
    await expect(review).toBeVisible();
    await review.getByRole("button",{name:"下一张"}).click();
    await expect(review).toContainText("#58");
    await expect(review.locator("figure")).toHaveCount(2);
    await review.getByRole("button",{name:"上一张"}).click();
    await expect(adopt).toBeEnabled();
    // Change the accepted asset in another window before the decision.
    await writeFile(files[0],await sharp("public/studio-style/sample-team.jpg").png().toBuffer());
    const replacement=await readFile(files[0]);
    await adopt.click();
    await expect(review).toContainText("预览已更新");
    await expect(adopt).toHaveCount(0);
    expect((await status(ids[0])).candidate).toBeTruthy();
    await review.getByRole("button",{name:"重新读取"}).click();
    await expect(adopt).toBeEnabled();
    await page.setViewportSize({width:390,height:844});
    expect(await review.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    await review.getByRole("button",{name:"保留原图"}).click();
    await expect(review).toContainText("#58");
    expect((await status(ids[0])).candidate).toBeNull();
    expect((await readFile(files[0])).equals(replacement)).toBe(true);
    await adopt.click();
    await expect(review).toHaveCount(0);
    await expect(jobs).toBeVisible();
    await expect(jobs.locator(".studio-job")).toHaveCount(0);
    expect((await readFile(files[1])).equals(proposed)).toBe(true);
    await page.keyboard.press("Escape");
    await expect(model).toHaveValue("unsaved-edit");
    await expect(page.locator(".studio-recovery-counts")).not.toContainText("待确认");
    await expect(page.locator(".studio-recovery-counts")).toContainText("已就绪 2");
  } finally {
    await page.close();
    withUiDatabase(db=>ids.forEach(id=>db.prepare("DELETE FROM Card WHERE id=?").run(id)));
    for(const file of files) for (const suffix of ["",".preview",".error"]) {
      await expect(async()=>{await rm(file+suffix,{force:true});}).toPass({timeout:5000});
    }
  }
});

test("English batch picker keeps prior choices until explicit submission and closes without starting a job", async ({page, context})=>{
  await context.addCookies([{name:"card_vault_ui_locale",value:"en",url:"http://127.0.0.1:3360"}]);
  const cards=["a","b"].map((id,i)=>({id,title:"Series "+i,player:"Fixture",number:String(i),serial:"",path:"/media/ui-card-1.webp",rotation:0}));
  let writes=0;
  await page.route("**/api/studio?batch=1",route=>route.fulfill({json:{
    cards,style:"album",album:"slate",imageModel:"MiniMax-H3-Image-Highspeed",revision:"rev"
  }}));
  await page.route("**/api/studio",route=>{
    if (route.request().method()!=="GET") writes++;
    return route.fulfill({json:{pending:["a","b"],ready:0,review:0,paused:false,jobs:[]}});
  });
  await page.setViewportSize({width:320,height:720});
  await page.goto("/settings?section=ai#ai-settings");
  const open=page.getByRole("button",{name:"Generate missing images"});
  await open.click();
  const dialog=page.locator(".studio-batch");
  await expect(dialog).toContainText("Album · Graphite");
  await dialog.getByRole("button",{name:"Select all · 2"}).click();
  await dialog.getByRole("searchbox").fill("#1");
  await expect(dialog.getByRole("status")).toHaveText("1 selected outside this search");
  await dialog.getByRole("button",{name:"Deselect matches · 1"}).click();
  await expect(dialog.getByRole("button",{name:"Queue selected · 1"})).toBeEnabled();
  expect(await dialog.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await open.click();
  await expect(dialog.getByRole("button",{name:"Queue selected · 0"})).toBeDisabled();
  await dialog.getByRole("button",{name:"Close"}).click();
  expect(writes).toBe(0);
});
