const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const {
  appendActionFields,
  fetchPage,
  fileDatabaseUrl,
  findAvailablePort,
  initializeTestDatabase,
  removeTempRoot,
  startTestServer,
  stopServer,
  waitForServer
} = require("./test-http-flow-utils");

function assertIncludes(html, expected, label) {
  if (!html.includes(expected)) {
    throw new Error(`${label} does not contain expected text: ${expected}`);
  }
}

async function submitExport(baseUrl, html, submitLabel, exportMode) {
  const formData = new FormData();
  appendActionFields(formData, html, submitLabel);
  formData.append("exportMode", exportMode);
  return fetch(`${baseUrl}/shares/e2e-share-1/export`, {
    method: "POST",
    body: formData,
    redirect: "manual"
  });
}

async function submitShareEdit(baseUrl, editPage, albums=[]) {
  const formData = new FormData();
  appendActionFields(formData, editPage, '<form class="share-form"');

  const fields = {
    cardIds: "e2e-card-1",
    title: "E2E 编辑后分享展馆",
    theme: "archive",
    layout: "archive",
    backgroundPositionX: "45",
    backgroundPositionY: "50",
    panelOpacity: "18",
    typography: "editorial",
    density: "compact",
    imageFit: "contain",
    textScale: "large",
    featuredCardIdsJson: JSON.stringify(["e2e-card-1"]),
    albumsJson:JSON.stringify(albums),
    coverMode: "auto",
    subtitle: "编辑后副标题",
    description: "编辑后简介。",
    themeNarrative: "编辑后叙事。",
    themeHighlights: "",
    groupNotes: "",
    sectionsJson: JSON.stringify([
      {
        id: "e2e-section-1",
        title: "编辑后章节",
        description: "编辑后章节说明。",
        layout: "grid",
        cardIds: ["e2e-card-1"]
      }
    ]),
    "sortOrder-e2e-card-1": "1",
    "displayTitle-e2e-card-1": "编辑后展示标题",
    "displayDescription-e2e-card-1": "编辑后展示描述。"
  };
  for (const [name, value] of Object.entries(fields)) {
    formData.append(name, value);
  }

  return fetch(`${baseUrl}/shares/e2e-share-1/edit`, {
    method: "POST",
    body: formData,
    redirect: "manual"
  });
}

function seedDatabase(dbPath, dataDir) {
  const uploadsDir = path.join(dataDir, "uploads");
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.writeFileSync(
    path.join(uploadsDir, "e2e-card.png"),
    Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64")
  );

  const db = new DatabaseSync(dbPath);
  try {
    db.prepare(`
      INSERT INTO Card (
        id, playerName, cardTitle, sport, team, year, brand, visibility,
        collectionStatus, publicDescription
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      "e2e-card-1",
      "E2E 球员",
      "E2E 精选卡",
      "篮球",
      "E2E Team",
      "2026",
      "E2E Brand",
      "public",
      "holding",
      "用于分享流程回归测试的公开描述。"
    );
    db.prepare("INSERT INTO CardImage (id, cardId, path, rotation) VALUES (?, ?, ?, ?)").run(
      "e2e-image-1",
      "e2e-card-1",
      "/media/e2e-card.png",
      90
    );
    db.prepare(`
      INSERT INTO ShareCollection (id, title, subtitle, slug, theme, presentationConfig, description, themeNarrative)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      "e2e-share-1",
      "E2E 分享展馆",
      "回归测试副标题",
      "e2e-share",
      "archive",
      '{"version":3,"layout":"archive","backgroundPosition":{"x":45,"y":50},"panelOpacity":18}',
      "回归测试简介。",
      "回归测试叙事。"
    );
    db.prepare(`
      INSERT INTO ShareSection (id, shareCollectionId, title, description, layout, sortOrder)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run("e2e-section-1", "e2e-share-1", "E2E 策展章节", "章节回归测试。", "rail", 0);
    db.prepare(`
      INSERT INTO ShareCollectionItem (id, shareCollectionId, cardId, sectionId, sortOrder, displayTitle, displayDescription)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      "e2e-item-1",
      "e2e-share-1",
      "e2e-card-1",
      "e2e-section-1",
      0,
      "E2E 展示标题",
      "E2E 展示描述。"
    );
  } finally {
    db.close();
  }
}

async function main() {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "card-vault-share-e2e-"));
  const dataDir = path.join(tempRoot, "data");
  const dbPath = path.join(dataDir, "dev.db");
  const port = await findAvailablePort(3310);
  const baseUrl = `http://127.0.0.1:${port}`;
  const output = [];
  let serverProcess;

  try {
    const testEnv = {
      ...process.env,
      CARD_VAULT_DATA_DIR: dataDir,
      DATABASE_URL: fileDatabaseUrl(dbPath),
      NODE_ENV: "production"
    };

    initializeTestDatabase(testEnv);
    seedDatabase(dbPath, dataDir);

    serverProcess = startTestServer(port, testEnv, output);
    await waitForServer(baseUrl, output, serverProcess, "Share flow");

    const sharesPage = await fetchPage(baseUrl, "/shares");
    assertIncludes(sharesPage, "E2E 分享展馆", "分享列表页");
    if (sharesPage.includes("创建球星卡精品展馆")) {
      throw new Error("Share list still contains the removed helper copy.");
    }

    const newSharePage = await fetchPage(baseUrl, "/shares/new");
    assertIncludes(newSharePage, "新建分享集", "新建分享集页面");
    assertIncludes(newSharePage, "选择球星卡", "分享向导第一步");
    assertIncludes(newSharePage, "预览并保存", "分享向导预览保存步骤");
    for (const removedCopy of [
      "先挑选本次分享要展示的卡牌。",
      "基于已选卡牌生成中文展馆标题、封面介绍、收藏叙事和分组说明。",
      "保存前确认本次分享集包含的卡牌。导出包不会包含价格、成本、购买渠道和备注。",
      "展馆版式"
    ]) {
      if (newSharePage.includes(removedCopy)) {
        throw new Error(`Share editor still contains removed copy: ${removedCopy}`);
      }
    }
    assertIncludes(newSharePage, "展馆样式", "整合后的展馆样式入口");
    assertIncludes(newSharePage, "藏家聚光", "藏家聚光样式");
    assertIncludes(newSharePage, "典藏志", "典藏志样式");
    assertIncludes(newSharePage, "主场阵容", "主场阵容样式");
    assertIncludes(newSharePage, "足球赛场", "运动主题选项");
    assertIncludes(newSharePage, "F1 维修区", "F1 主题选项");
    assertIncludes(newSharePage, "蓝黑军团-1", "Team 主题选项");
    assertIncludes(newSharePage, "蓝黑军团-2", "Team 主题选项");
    assertIncludes(newSharePage, "分享设置", "分享设置与自定义编辑入口");
    assertIncludes(newSharePage, "基础内容", "编辑器 2.0 内容分区");
    assertIncludes(newSharePage, "视觉设计", "编辑器 2.0 视觉分区");
    assertIncludes(newSharePage, "桌面", "编辑器 2.0 桌面预览");
    assertIncludes(newSharePage, "手机", "编辑器 2.0 手机预览");
    assertIncludes(newSharePage, "平板", "编辑器 3.0 平板预览");
    assertIncludes(newSharePage, "撤销", "编辑器 2.0 撤销入口");
    assertIncludes(newSharePage, "重做", "编辑器 2.0 重做入口");
    assertIncludes(newSharePage, "字体风格", "编辑器 2.0 排版选项");
    assertIncludes(newSharePage, "文字面板不透明度", "编辑器 3.0 文字面板选项");
    assertIncludes(newSharePage, "内容密度", "编辑器 2.0 密度选项");
    assertIncludes(newSharePage, "图片构图", "编辑器 2.0 图片构图选项");

    const editPage = await fetchPage(baseUrl, "/shares/e2e-share-1/edit");
    assertIncludes(editPage, "编辑分享集", "分享集编辑页");
    assertIncludes(editPage, "E2E 球员", "编辑页已选卡牌");

    const previewPage = await fetchPage(baseUrl, "/shares/e2e-share-1/preview");
    assertIncludes(previewPage, "E2E 分享展馆", "分享集预览页标题");
    assertIncludes(previewPage, "E2E 展示标题", "分享集预览页展示覆盖");
    assertIncludes(previewPage, "Card Vault 展馆", "分享集预览页品牌标识");
    assertIncludes(previewPage, "theme-archive layout-archive", "分享集预览页主题与版式");
    assertIncludes(previewPage, "E2E 策展章节", "分享集预览页结构化章节");
    assertIncludes(previewPage, "share-preview-frame-shell", "统一渲染预览容器");
    assertIncludes(previewPage, 'data-preview-card=&quot;e2e-card-1&quot;', "应用预览内嵌单卡入口");
    assertIncludes(previewPage, 'data-preview-detail=&quot;e2e-card-1&quot;', "应用预览内嵌单卡详情");
    if (previewPage.includes('href=&quot;#card-e2e-card-1&quot;')) {
      throw new Error("应用预览仍包含会导航 iframe 的片段链接。");
    }

    const exportPage = await fetchPage(baseUrl, "/shares/e2e-share-1/export");
    assertIncludes(exportPage, "生成分享包", "统一分享包入口");
    assertIncludes(exportPage, "通用静态包", "通用静态包选项");
    assertIncludes(exportPage, "Cloudflare Drop 临时预览包", "Cloudflare Drop 临时预览选项");
    assertIncludes(exportPage, "不包含价格、成本", "导出隐私提示");

    const editResponse = await submitShareEdit(baseUrl, editPage);
    if (editResponse.status !== 303 || editResponse.headers.get("location") !== "/shares?success=updated") {
      const responseBody = await editResponse.text();
      throw new Error(
        `Share edit returned HTTP ${editResponse.status} (${editResponse.headers.get("location") ?? "no redirect"}).\n${responseBody.slice(0, 500)}`
      );
    }

    const verifyDb = new DatabaseSync(dbPath);
    try {
      const collection = verifyDb
        .prepare("SELECT title, subtitle, presentationConfig FROM ShareCollection WHERE id = ?")
        .get("e2e-share-1");
      const section = verifyDb
        .prepare("SELECT title, layout FROM ShareSection WHERE shareCollectionId = ?")
        .get("e2e-share-1");
      const item = verifyDb
        .prepare("SELECT displayTitle, sectionId FROM ShareCollectionItem WHERE shareCollectionId = ?")
        .get("e2e-share-1");
      if (collection?.title !== "E2E 编辑后分享展馆" || collection?.subtitle !== "编辑后副标题") {
        throw new Error("Share edit did not persist the collection fields.");
      }
      const presentation = JSON.parse(collection.presentationConfig);
      if (presentation.typography !== "editorial" || presentation.density !== "compact" || presentation.imageFit !== "contain" || presentation.textScale !== "large") {
        throw new Error("Share edit did not persist the Editor 2.0 composition controls.");
      }
      if (section?.title !== "编辑后章节" || section?.layout !== "grid") {
        throw new Error("Share edit did not replace the section fields.");
      }
      if (item?.displayTitle !== "编辑后展示标题" || !item?.sectionId) {
        throw new Error("Share edit did not persist the item fields and section assignment.");
      }
    } finally {
      verifyDb.close();
    }

    const editedPreviewPage = await fetchPage(baseUrl, "/shares/e2e-share-1/preview");
    assertIncludes(editedPreviewPage, "E2E 编辑后分享展馆", "编辑后的分享集预览标题");
    assertIncludes(editedPreviewPage, "编辑后章节", "编辑后的分享集章节");
    assertIncludes(editedPreviewPage, "编辑后展示标题", "编辑后的分享卡牌标题");

    const currentExportPage = await fetchPage(baseUrl, "/shares/e2e-share-1/export");
    const staticExportResponse = await submitExport(baseUrl, currentExportPage, "生成分享包", "static");
    const staticExportLocation = staticExportResponse.headers.get("location") ?? "";
    if (staticExportResponse.status !== 303 || !staticExportLocation.includes("success=static")) {
      const responseBody = await staticExportResponse.text();
      throw new Error(`Static export returned HTTP ${staticExportResponse.status} (${staticExportLocation || "no redirect"}).\n${responseBody.slice(0, 500)}`);
    }

    const exportResponse = await submitExport(baseUrl, currentExportPage, "生成分享包", "drop");
    const exportLocation = exportResponse.headers.get("location") ?? "";
    if (exportResponse.status !== 303 || !exportLocation.includes("success=drop")) {
      const responseBody = await exportResponse.text();
      throw new Error(`Cloudflare export returned HTTP ${exportResponse.status} (${exportLocation || "no redirect"}).\n${responseBody.slice(0, 500)}`);
    }

    const exportsDir = path.join(dataDir, "exports");
    const exportFolderName = fs.readdirSync(exportsDir).find((entry) => entry.includes("-drop-") && !entry.endsWith(".zip"));
    if (!exportFolderName) {
      throw new Error("Cloudflare export did not create an export folder.");
    }
    const exportFolder = path.join(exportsDir, exportFolderName);
    for (const relativePath of [
      "index.html",
      "404.html",
      "_headers",
      "robots.txt",
      "publish-manifest.json",
      "CHECK-REPORT.md",
      "README-Cloudflare-Drop.md",
      "cards/e2e-e2e.html",
      "sections/page-1.html",
      "subjects/e2e.html",
      "assets/images/1-1-photo.webp",
      "assets/images/1-1-photo-thumb.webp"
    ]) {
      if (!fs.existsSync(path.join(exportFolder, relativePath))) {
        throw new Error(`Cloudflare export is missing ${relativePath}.`);
      }
    }
    if (!fs.existsSync(`${exportFolder}.zip`)) {
      throw new Error("Cloudflare export did not create a ZIP archive.");
    }
    const manifest = JSON.parse(fs.readFileSync(path.join(exportFolder, "publish-manifest.json"), "utf8"));
    if (manifest.formatVersion !== 3 || typeof manifest.collectionKey !== "string" || manifest.collectionKey.length !== 20 || manifest.sectionPageCount !== 1 || manifest.subjectPageCount !== 1 || manifest.imagePolicy?.format !== "webp") {
      throw new Error("Cloudflare export manifest does not describe the Gallery 3.0 page and image policy.");
    }
    if (manifest.accessibility?.passed !== true || manifest.diffSummary?.firstExport !== true) {
      throw new Error("Cloudflare export manifest does not describe accessibility and version-diff checks.");
    }
    if (manifest.temporaryPublishing?.provider !== "cloudflare-drop" || manifest.temporaryPublishing?.expiresAfterMinutes !== 60) {
      throw new Error("Cloudflare export manifest does not describe the temporary publishing boundary.");
    }
    const manifestText = JSON.stringify(manifest).toLowerCase();
    if (manifestText.includes("url") || manifestText.includes("claim")) {
      throw new Error("Cloudflare export manifest unexpectedly retains URL or claim data.");
    }
    assertIncludes(fs.readFileSync(path.join(exportFolder, "CHECK-REPORT.md"), "utf8"), "结果：通过", "发布前检查报告");
    const diffPath = new URL(exportLocation,baseUrl).searchParams.get("diff");
    if (fs.existsSync(path.join(exportFolder,"EXPORT-DIFF.md")) || path.dirname(diffPath) !== path.join(dataDir,"export-reports")) {
      throw new Error("Detailed comparison must stay local.");
    }
    assertIncludes(fs.readFileSync(diffPath, "utf8"), "首次导出，无历史版本", "版本差异报告");
    const exportedData = JSON.parse(fs.readFileSync(path.join(exportFolder, "assets", "data.json"), "utf8"));
    if (exportedData.cards[0]?.images[0]?.sourceRotation !== 90 || exportedData.cards[0]?.images[0]?.rotation !== 0) {
      throw new Error("Cloudflare export did not apply the persisted card-image rotation.");
    }
    const exportedIndex = fs.readFileSync(path.join(exportFolder, "index.html"), "utf8");
    assertIncludes(exportedIndex, "noindex, nofollow, noarchive", "临时发布 noindex");
    assertIncludes(exportedIndex, 'href="sections/page-1.html"', "章节独立页入口");
    assertIncludes(exportedIndex, 'href="subjects/e2e.html"', "卡牌主体专题页入口");
    assertIncludes(exportedIndex, "srcset=", "响应式图片来源");
    assertIncludes(exportedIndex, "重点卡故事", "重点卡故事");

    // Albums are an explicit per-share choice. Test the real rendering endpoint,
    // saved preview, static package and Drop package against the same photos.
    const sharp=require("sharp"),assert=require("node:assert/strict");
    const setup=new DatabaseSync(dbPath);
    try {
      for(const [id,color] of [["face","#ae4033"],["reverse","#244881"]]) {
        await sharp({create:{width:320,height:480,channels:3,background:color}}).png().toFile(path.join(dataDir,"uploads",id+".png"));
        setup.prepare("INSERT INTO CardImage (id,cardId,path,rotation,sortOrder) VALUES (?,?,?,0,?)")
          .run("private-"+id,"e2e-card-1","/media/"+id+".png",id==="face"?2:3);
      }
    } finally {setup.close();}
    const cardStatus=await (await fetch(baseUrl+"/api/studio?id=e2e-card-1")).json();
    const side=id=>{
      const photo=cardStatus.photos.find(p=>p.id==="private-"+id);
      return {id:photo.id,version:photo.version,rotation:0,confirmed:true};
    };
    const album={cardId:"e2e-card-1",tone:"ivory",front:side("face"),back:side("reverse")};
    const view=data=>fetch(baseUrl+"/api/studio/album?view="+encodeURIComponent(JSON.stringify(data)));
    assert.equal((await view({...album,back:album.front})).status,400);
    assert.equal((await view({...album,front:{...album.front,confirmed:false}})).status,400);
    assert.equal((await view({...album,cardId:"another-card"})).status,409);
    const paired=await view(album);
    assert.equal(paired.status,200);
    assert.equal(paired.headers.get("x-album-layout"),"paired");
    const stacked=await view({...album,tone:"slate",front:{...album.front,rotation:90},back:{...album.back,rotation:270}});
    assert.equal(stacked.headers.get("x-album-layout"),"stacked");
    const changedPage=await fetchPage(baseUrl,"/shares/e2e-share-1/edit");
    const savedAlbum=await submitShareEdit(baseUrl,changedPage,[album]);
    assert.equal(savedAlbum.headers.get("location"),"/shares?success=updated");
    const albumPreview=await fetchPage(baseUrl,"/shares/e2e-share-1/preview");
    assertIncludes(albumPreview,"/api/studio/album?view=","双面画册预览");
    for(const mode of ["static","drop"]) {
      const response=await submitExport(baseUrl,await fetchPage(baseUrl,"/shares/e2e-share-1/export"),"生成分享包",mode);
      const location=response.headers.get("location");
      assert.ok(location.includes("success="+mode),location);
      const folder=new URL(location,baseUrl).searchParams.get("path");
      const output=fs.readFileSync(path.join(folder,"assets","data.json"),"utf8");
      assert.doesNotMatch(output,/private-face|private-reverse|\/media\/|\/api\/studio|confirmed|\.png"|front\.id/);
      assert.ok(!output.includes(album.front.version));
      const data=JSON.parse(output);
      assert.equal(data.presentation.albums,undefined);
      assert.equal(data.cards[0].images.length,1);
      assert.equal(data.cards[0].images[0].album,true);
      assert.deepEqual(fs.readdirSync(path.join(folder,"assets","images")).filter(f=>f.startsWith("1-")).sort(),["1-album-thumb.webp","1-album.webp"]);
      const meta=await sharp(fs.readFileSync(path.join(folder,data.cards[0].images[0].src))).metadata();
      assert.ok(meta.width>meta.height);
      assertIncludes(fs.readFileSync(path.join(folder,"index.html"),"utf8"),"object-fit:contain","画册完整显示");
      assert.ok(fs.existsSync(folder+".zip"));
    }
    const changedPhoto=new DatabaseSync(dbPath);
    changedPhoto.prepare("UPDATE CardImage SET rotation=90 WHERE id='private-reverse'").run();
    changedPhoto.close();
    assert.equal((await view(album)).status,409);
    const exportNames=()=>fs.readdirSync(path.join(dataDir,"exports")).sort();
    const beforeStale=exportNames();
    const stale=await submitExport(baseUrl,await fetchPage(baseUrl,"/shares/e2e-share-1/export"),"生成分享包","static");
    assert.ok(!String(stale.headers.get("location")).includes("success=static"));
    assert.deepEqual(exportNames(),beforeStale,"A changed album must leave no partial share package.");
    console.log("Share flow HTTP E2E passed: list, new, edit save, preview, and validated Cloudflare Drop export.");
  } finally {
    stopServer(serverProcess);
    await removeTempRoot(tempRoot);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
