const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");

// Preload in the isolated Next server only. No requests to an external service.
function installFixture(root) {
  const original = global.fetch;
  const picture = fs.readFileSync(path.join(root, "uploads", "card.png")).toString("base64");
  global.fetch = async (url, init) => {
    const target = new URL(url instanceof Request ? url.url : String(url));
    if (target.hostname === "127.0.0.1") return original(url, init);
    assert.ok(["api.openai.com", "api.minimax.io"].includes(target.hostname));
    if (target.pathname==="/v1/models") {
      assert.equal(init.method,"GET");
      assert.equal(init.body,undefined);
      const auth=new Headers(init.headers).get("authorization");
      if (auth==="Bearer invalid-draft") return Response.json({error:"invalid-draft"},{status:401});
      if (auth==="Bearer limited-draft") return Response.json({base_resp:{status_code:1002}});
      if (auth==="Bearer malformed") return Response.json({ok:true});
      if (target.hostname==="api.minimax.io") {
        assert.equal(auth,"Bearer mini-draft");
        return Response.json({data:[{id:"MiniMax-M4"},{id:"minimax-h3-image-highspeed"},{id:"image-01"}]});
      }
      assert.equal(auth,"Bearer fake-studio-test-key");
      return Response.json({data:[{id:"gpt-5.4-mini"},{id:"gpt-image-2"},{id:"gpt-image-1.5"},
        {id:"gpt-image-2"},{id:"dall-e-3"},{id:"gpt-image-2/invalid"},null]});
    }
    const mode = fs.readFileSync(path.join(root, "scenario"), "utf8");
    if (target.pathname.endsWith("/chat/completions")) {
      const inspection = String(init.body).includes("four possible rotations");
      fs.appendFileSync(path.join(root,"reads"),[mode,inspection?"inspect":"verify",JSON.parse(init.body).model].join(":")+"\n");
      if (mode==="read-drop") throw new Error("Reading lost",{cause:{code:"ECONNRESET"}});
      if (mode==="read-invalid") return Response.json({choices:[{message:{content:"not JSON"}}]});
      if (!inspection && !["trial","reverify"].includes(mode))
        assert.ok(fs.readdirSync(path.join(root,"studio-images")).some(name=>name.endsWith(".checking")));
      if (!inspection && mode==="check-limit") return Response.json({error:{code:"insufficient_quota"}},{status:429});
      const firstInBatch=mode==="split" && fs.readFileSync(path.join(root,"reads"),"utf8").split("split:inspect:").length===2;
      const result = inspection
        ? firstInBatch || mode==="multiple" ? {presence:"multiple",cardCount:2,boxes:[[.05,.15,.45,.75],[.55,.15,.95,.75]]}
        : {presence:mode==="blur" ? "unclear" : "present",layout:"portrait",box:[.03,.02,.96,.97],
           packaging:mode==="unsure" ? undefined : "bare", view:mode==="turn" ? 1 : 0,
           ambiguous:mode==="angle",clipped:mode==="clipped"}
        : {identity:"ok", orientation:"ok", packaging:"ok", label:mode==="label" ? "changed" : "ok",
          serial:mode==="serial"?"changed":"ok",autograph:"ok",patch:"ok",edges:"ok", print:"ok", foreign:"ok", support:"ok",
          regions:{serial:{original:[.1,.1,.2,.2],candidate:[.2,.2,.4,.4],confidence:"high"}}};
      return Response.json({choices:[{message:{content:JSON.stringify(result)}}]});
    }
    assert.equal(target.pathname, "/v1/images/edits");
    if (mode==="group-photo") {
      const form=init.body;
      assert.deepEqual(form.getAll("image[]").map(file=>file.name),["accepted-single-card-studio.png","placement-diagram.png"]);
      assert.doesNotMatch(form.get("prompt"),/Private archive identity|Non-public title|EXAMPLE-|PSA/);
    }
    if (mode==="auto") {
      const form=init.body;
      assert.equal(form.getAll("image[]").length,3);
      assert.match(form.get("prompt"),/one-piece.*champagne-gold/);
      assert.doesNotMatch(form.get("prompt"),/Private archive identity|Non-public title|EXAMPLE-|PSA/);
    }
    fs.appendFileSync(path.join(root, "edits"), mode+"\n");
    if (mode==="quota") return Response.json({error:{code:"insufficient_quota"}}, {status:429});
    if (mode==="dropped") throw new Error("Lost reply",{cause:{code:"ECONNRESET"}});
    if (mode==="dns") throw new Error("DNS",{cause:{code:"ENOTFOUND"}});
    if (mode==="changed") await delay(1200);
    return Response.json({data:[{b64_json:picture}]});
  };
}

async function main() {
  const { DatabaseSync }=require("node:sqlite");
  const sharp=require("sharp");
  const { fileDatabaseUrl, findAvailablePort, initializeTestDatabase, removeTempRoot, startTestServer, stopServer, waitForServer }=require("./test-http-flow-utils");
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"cv-studio-flow-"));
  const dbFile=path.join(root,"dev.db"), config=path.join(root,"ai.json");
  const port=await findAvailablePort(3411);
  const base="http://127.0.0.1:"+port, api=base+"/api/studio";
  const output=[];
  const env={...process.env, CARD_VAULT_DATA_DIR:root, DATABASE_URL:fileDatabaseUrl(dbFile),
    CARD_VAULT_AI_CONFIG_PATH:config, OPENAI_API_KEY:"fake-studio-test-key",
    CARD_VAULT_AI_PROXY_JSON:JSON.stringify({mode:"direct"}),NODE_ENV:"production"};
  let server,db;
  try {
    initializeTestDatabase(env);
    db=new DatabaseSync(dbFile);
    fs.mkdirSync(path.join(root,"uploads"),{recursive:true});
    await sharp({create:{width:320,height:480,channels:3,background:"#284582"}}).png().toFile(path.join(root,"uploads","card.png"));
    for (const id of ["a","b"]) {
      db.prepare("INSERT INTO Card(id,playerName,cardTitle,sport) VALUES(?,?,?,'Football')").run(id,id,id);
      db.prepare("INSERT INTO CardImage(id,cardId,path) VALUES(?,?,?)").run(id,id,"/media/card.png");
    }
    fs.writeFileSync(config,JSON.stringify({studio:{style:"album",automatic:false}}));
    server=startTestServer(port,{...env, CARD_VAULT_STUDIO_FIXTURE:"1",NODE_OPTIONS:'--require "' + __filename.replaceAll("\\","/") + '"'},output);
    await waitForServer(base,output,server,"Studio");
    const get=async(id="")=> (await fetch(api+(id?"?id="+id:""))).json();
    const post=async(body)=>{
      if (body.action==="missing") body.revision=(await get()).revision;
      const response=await fetch(api,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      assert.equal(response.status,200,await response.text());
    };
    const send=body=>fetch(api,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
    const reads=()=>fs.readFileSync(path.join(root,"reads"),"utf8").trim().split("\n");
    const scenario=mode=>fs.writeFileSync(path.join(root,"scenario"),mode);
    const edits=()=>fs.readFileSync(path.join(root,"edits"),"utf8").trim().split("\n");
    async function wait(check) {
      for(let i=0;i<100;i++) {
        const state=await get();
        if (check(state)) return state;
        await delay(100);
      }
      assert.fail(JSON.stringify(await get()));
    }
    const idle=state=>!state.jobs.some(job=>job.state==="running" || job.state==="waiting");
    // Credentials used here are fixtures. The preloaded handler permits GET /models only.
    const lookup=async (body,status=200)=>{
      const response=await fetch(api+"/connection",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      assert.equal(response.status,status);
      return response.json();
    };
    const shared={provider:"openai",source:"openai"};
    const mini={provider:"minimax",source:"independent",action:"models"};
    const originalSettings=fs.readFileSync(config);
    assert.deepEqual(await lookup({...shared,action:"test"}),{result:"ready"});
    assert.deepEqual(await lookup({...shared,action:"models"}),{result:"ready",models:["gpt-image-1.5","gpt-image-2"],readerModels:["gpt-5.4-mini"]});
    assert.deepEqual(await lookup({...mini,key:"mini-draft"}),{result:"ready",models:["MiniMax-H3-Image-Highspeed"],readerModels:["MiniMax-M4"]});
    assert.deepEqual(await lookup({...mini,key:"invalid-draft"},502),{result:"access"});
    assert.deepEqual(await lookup({...mini,key:"limited-draft"},502),{result:"limit"});
    assert.deepEqual(await lookup({...mini,key:"malformed"},502),{result:"invalid"});
    assert.deepEqual(await lookup({...mini,key:""},400),{result:"key"});
    assert.deepEqual(await lookup({...mini,source:"openai"},400),{result:"invalid"});
    assert.equal(fs.existsSync(path.join(root,"edits")),false);
    assert.deepEqual(fs.readFileSync(config),originalSettings);
    const prior=await get();
    const picker=await (await fetch(api+"?batch=1")).json();
    assert.deepEqual(picker.cards.map(row=>row.id),["a","b"]);
    assert.equal(picker.style,"album");
    assert.equal(picker.provider,"openai");
    const overLimit = await fetch(api,{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({action:"selected",ids:["a","b"],limit:1,revision:picker.revision})});
    assert.equal(overLimit.status,400);
    assert.equal(picker.revision,prior.revision);
    assert.ok(!JSON.stringify(picker).includes(env.OPENAI_API_KEY));
    assert.equal(prior.batch,undefined);
    const selected=async (ids, revision=picker.revision) => fetch(api,{method:"POST",
      headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"selected",ids,revision})});
    for (const ids of [undefined,[],["a","a"],["a","unknown"],"a"]) {
      assert.equal((await selected(ids)).status,409);
    }
    assert.equal((await get()).jobs.length,0);
    db.prepare("UPDATE CardImage SET rotation=180 WHERE id='a'").run();
    const conflict=await fetch(api,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"missing",revision:prior.revision})});
    assert.equal(conflict.status,409);
    assert.equal((await selected(["a"])).status,409);
    assert.equal((await get()).jobs.length,0);
    db.prepare("UPDATE CardImage SET rotation=0 WHERE id='a'").run();
    // Same card count and fronts, different saved photography settings.
    fs.writeFileSync(config,JSON.stringify({studio:{style:"archive",automatic:false}}));
    const changed=await fetch(api,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"missing",revision:prior.revision})});
    assert.equal(changed.status,409);
    assert.equal((await get()).jobs.length,0);
    fs.writeFileSync(config,JSON.stringify({studio:{style:"album",automatic:false}}));
    // A limit during review must preserve the already returned image and stop the next paid edit.
    scenario("check-limit");
    await post({action:"missing"});
    const checkLimit=await wait(state=>state.paused);
    assert.deepEqual(checkLimit.jobs.map(j=>j.state),["review","waiting"]);
    const limitedPreview=await get("a");
    assert.equal(limitedPreview.failure,"quota");
    assert.equal(limitedPreview.previewOrigin.kind,"ai");
    assert.equal(limitedPreview.previewOrigin.token,checkLimit.jobs[0].token);
    assert.ok(limitedPreview.candidate && !limitedPreview.ready);
    assert.deepEqual(edits(),["check-limit"]);
    await post({action:"clear"});
    await post({action:"discard",id:"a",version:limitedPreview.version,candidate:limitedPreview.candidate});
    scenario("quota");
    await post({action:"pause"});
    assert.equal((await selected(["b"])).status,200);
    assert.deepEqual((await get()).jobs.map(job=>job.id),["b"]);
    assert.deepEqual((await get()).pending,["a"]);
    assert.equal((await selected(["a"])).status,409);
    assert.deepEqual((await get()).jobs.map(job=>job.id),["b"]);
    await post({action:"clear"});
    await post({action:"missing"});
    const batch=await get();
    assert.equal(batch.jobs.length,2);
    const cancel={action:"cancel",token:batch.jobs[1].token};
    await post(cancel);
    const removed=await get();
    assert.equal(removed.paused,true);
    assert.deepEqual(removed.jobs.map(job=>job.id),["a"]);
    assert.deepEqual(removed.pending,["b"]);
    await post({action:"missing"});
    const staleCancel=await fetch(api,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(cancel)});
    assert.equal(staleCancel.status,409);
    assert.equal((await get()).jobs.length,2);
    await post({action:"resume"});
    const limited=await wait(state=>state.paused);
    assert.deepEqual(limited.jobs.map(j=>j.state),["failed","waiting"]);
    scenario("ok");
    await post({action:"resume"});
    assert.equal((await wait(idle)).ready,1);
    const previous=await get("b");
    assert.equal(previous.origin.kind,"ai");
    assert.equal(previous.origin.style,"album");
    assert.ok(!JSON.stringify(previous.origin).includes(env.OPENAI_API_KEY));
    scenario("label");
    await post({id:"b",action:"redo",version:previous.version});
    const review=await wait(idle);
    assert.equal(review.review,1);
    const flagged=await get("b");
    assert.equal(flagged.failure,"mismatch label");
    assert.equal(flagged.assetVersion,previous.assetVersion);
    for (const action of ["discard","adopt","discard"]) {
      const staleChoice=await fetch(api,{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({id:"b",version:flagged.version,candidate:flagged.candidate,assetVersion:"outdated",action})});
      assert.equal(staleChoice.status,409);
      assert.equal((await get("b")).candidate,flagged.candidate);
      assert.equal((await get("b")).assetVersion,flagged.assetVersion);
    }
    await post({id:"b",action:"discard",version:previous.version,candidate:flagged.candidate});
    for (const mode of ["dropped","dns"]) {
      scenario(mode);
      await post({action:"missing"});
      await wait(idle);
      assert.equal(edits().filter(item=>item===mode).length,1);
    }
    scenario("changed");
    await post({action:"missing"});
    await wait(()=>edits().includes("changed"));
    db.prepare("UPDATE CardImage SET rotation=90 WHERE id='a'").run();
    const stale=await wait(idle);
    assert.equal(stale.jobs.find(j=>j.id==="a").reason,"stale");
    assert.equal(stale.ready,1);
    assert.deepEqual(stale.pending,["a"]);
    assert.ok(!fs.readFileSync(path.join(root,"studio-queue.json"),"utf8").includes(env.OPENAI_API_KEY));
    // A positive final check cannot compensate for an unknown original holder.
    scenario("unsure");
    const beforeStrict = edits().length;
    await post({action:"selected",revision:(await get()).revision,ids:["a"],limit:1,requireConfidentFront:true});
    const skipped = await wait(idle);
    assert.ok(skipped.jobs.some(job => job.id==="a" && job.reason==="front-uncertain"));
    assert.equal(edits().length,beforeStrict,"An unclear front must skip editing when requested");
    await post({action:"missing"});
    const unsure=await wait(idle);
    // An uncertain holder stops before charging, and only the exact prompt may resume it.
    assert.equal(unsure.input,1);
    assert.equal(unsure.review,0);
    assert.equal(unsure.ready,1);
    assert.deepEqual(unsure.pending,[]);
    assert.equal(edits().length,beforeStrict);
    const pending=await get("a");
    assert.equal(pending.input.reason,"holder");
    const confirm={id:"a",version:pending.version,action:"confirm",token:pending.jobToken,inputToken:pending.input.token,photo:pending.photo,frame:{}};
    assert.equal((await send({...confirm,action:"second-look"})).status,400);
    assert.equal((await send({...confirm,inputToken:"expired"})).status,409);
    await post(confirm);
    assert.equal((await send(confirm)).status,409);
    await wait(idle);
    const uncertain=await get("a");
    assert.equal(uncertain.jobToken,pending.jobToken);
    assert.equal(uncertain.failure,"uncertain subject");
    assert.ok(uncertain.candidate);
    assert.equal(edits().length,beforeStrict+1);
    await post({action:"discard",id:"a",version:uncertain.version,candidate:uncertain.candidate});
    scenario("dropped");
    await post({action:"missing"});
    const failed = (await wait(idle)).jobs.find(job=>job.id==="a" && !job.stale);
    assert.equal(failed.reason,"generation");
    assert.equal(failed.state,"failed");
    const actionsBefore = edits().length;
    for (const action of ["adopt","discard"]) {
      const upload = new FormData();
      upload.set("id","a");
      upload.set("version",failed.version);
      upload.set("image",new Blob([fs.readFileSync(path.join(root,"uploads","card.png"))],{type:"image/png"}),"manual.png");
      const sent = await fetch(api,{method:"POST",headers:{Origin:base},body:upload});
      assert.equal(sent.status,200,await sent.text());
      const preview = await get("a");
      assert.deepEqual(preview.previewOrigin,{kind:"upload"});
      await post({ action, id:"a", version:failed.version, candidate:preview.candidate, assetVersion:preview.assetVersion });
      const status = await get("a");
      if (action==="discard" && !status.ready) {
        assert.equal(status.failure,failed.reason);
        assert.equal(status.origin,null);
      } else {
        assert.deepEqual(status.origin,{kind:"upload"});
        assert.equal(status.failure,null);
      }
      assert.equal(status.previewOrigin,null);
      const recovered = (await get()).jobs.find(job=>job.token===failed.token);
      assert.equal(recovered.state,"failed");
      assert.equal(recovered.reason,failed.reason);
    }
    assert.equal(edits().length,actionsBefore);
    const accepted = path.join(root, "studio-images", failed.version);
    const uploaded = fs.readFileSync(accepted);
    fs.writeFileSync(accepted,uploaded.subarray(0,9));
    assert.equal((await get("a")).damaged,true);
    assert.ok((await get()).damaged.some(card=>card.id==="a"));
    assert.ok(!(await get()).pending.includes("a"));
    fs.writeFileSync(accepted,uploaded);
    assert.equal((await get("a")).origin.kind,"upload");
    const {appendCardFields, appendServerActionFields}=require("./test-card-flow");
    let entryNumber=0;
    async function enterCard(automatic,entry,back=false) {
      entryNumber++;
      fs.writeFileSync(config,JSON.stringify({studio:{style:"classic",automatic}}));
      const form=new FormData();
      const page=await fetch(base+"/cards/new");
      appendServerActionFields(form,await page.text());
      appendCardFields(form,{playerName:"Private archive identity",cardTitle:"Non-public title "+entryNumber,grade:"9",description:"private"});
      form.set("certNumber","EXAMPLE-"+entryNumber);
      form.set("saveIntent","view");
      form.set("frontChoice","new:0");
      form.set("images",new Blob([fs.readFileSync(path.join(root,"uploads","card.png"))],{type:"image/png"}),"front.png");
      if (entry) form.set("studioEntry",JSON.stringify(entry));
      if (back) {
        const bytes=await sharp({create:{width:460,height:340,channels:3,background:"#873829"}}).png().toBuffer();
        form.append("images",new Blob([bytes],{type:"image/png"}),"back.png");
        form.set("newImageRotations","[0,90]");
      }
      const saved=await fetch(base+"/cards/new",{method:"POST",body:form,redirect:"manual"});
      assert.equal(saved.status,303);
      const id=saved.headers.get("location").match(/^\/cards\/([^?]+)\?success=created/)[1];
      return id;
    }
    scenario("auto");
    const disabled=await enterCard(false);
    assert.ok((await get()).pending.includes(disabled));
    const automatic=await enterCard(true);
    await wait(state=>idle(state) && state.jobs.some(job=>job.id===automatic));
    assert.equal((await get(automatic)).ready,true);
    assert.equal(edits().filter(item=>item==="auto").length,1);
    // Change to a different provider while a waiting job remains. Do not dispatch it.
    await post({action:"pause"});
    await post({id:disabled,version:(await get(disabled)).version});
    fs.writeFileSync(config,JSON.stringify({studio:{provider:"minimax"}}));
    await post({action:"resume"});
    const switched=await wait(state=>state.paused);
    const waiting=switched.jobs.find(job=>job.id===disabled);
    assert.equal(waiting.state,"waiting");
    assert.equal(waiting.reason,"settings");
    // Upgrade an older waiting job. A new per-style reader is not the one
    // that the owner approved, even if the generator itself did not change.
    const legacyPath=path.join(root,"studio-queue.json");
    const legacy=JSON.parse(fs.readFileSync(legacyPath,"utf8"));
    const previousJob=legacy.jobs.find(job=>job.id===disabled);
    delete previousJob.reader;
    fs.writeFileSync(legacyPath,JSON.stringify(legacy));
    const oldReads=reads().length;
    fs.writeFileSync(config,JSON.stringify({studio:{routes:{[previousJob.style]:{readerModel:"changed-reader"}}}}));
    await post({action:"resume"});
    const pausedLegacy=await wait(state=>state.paused);
    assert.equal(pausedLegacy.jobs.find(job=>job.id===disabled).reason,"settings");
    assert.equal(reads().length,oldReads);
    fs.writeFileSync(config,JSON.stringify({studio:{style:"album"}}));
    await post({action:"resume"});
    await wait(idle);
    assert.equal((await get(disabled)).ready,true);
    assert.equal(edits().filter(item=>item==="auto").length,2);
    // Simulate closing the app after a paid edit returns, while the result is still being checked.
    const queueFile=path.join(root,"studio-queue.json");
    const saved=JSON.parse(fs.readFileSync(queueFile,"utf8"));
    const lost=saved.jobs.find(job=>job.id===automatic);
    const file=path.join(root,"studio-images",lost.version);
    const original=fs.readFileSync(file), editCount=edits().length;
    Object.assign(lost,{state:"running",redo:true});
    fs.writeFileSync(file+".checking",original);
    fs.writeFileSync(file+".lock","");
    fs.writeFileSync(queueFile,JSON.stringify(saved));
    await post({action:"resume"});
    const recovered=await wait(idle);
    assert.equal(recovered.jobs.find(job=>job.id===automatic).state,"review");
    assert.equal(edits().length,editCount);
    const status=await get(automatic);
    assert.equal(status.failure,"uncertain unavailable");
    assert.equal(status.previewOrigin,null,"An interrupted legacy image has no recorded model");
    assert.ok(status.candidate);
    assert.deepEqual(fs.readFileSync(file),original);
    fs.writeFileSync(file+".preview",original.subarray(0,32));
    const bad=await get(automatic);
    const choice={id:automatic,version:bad.version,candidate:bad.candidate};
    const rejection=await fetch(api,{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({...choice,action:"adopt"})});
    assert.equal(rejection.ok,false);
    assert.deepEqual(fs.readFileSync(file),original);
    await post({...choice,action:"discard"});
    assert.equal((await get(automatic)).candidate,null);
    // Per-entry preferences are independent of the default, front and recognition.
    const startCalls=reads().length;
    scenario("per-entry");
    const only=await enterCard(true,{mode:"skip"});
    assert.equal((await get(only)).jobToken,undefined);
    assert.equal(reads().length,startCalls);
    const picked=await enterCard(false,{mode:"generate",style:"archive",source:"new:1",frame:{rotation:0}},true);
    await wait(idle);
    const pickedStatus=await get(picked);
    assert.equal(pickedStatus.ready,true);
    assert.equal(pickedStatus.origin.style,"archive");
    assert.equal(pickedStatus.frontId,pickedStatus.photos[0].id);
    assert.equal(pickedStatus.photo.id,pickedStatus.photos[1].id);
    assert.equal(pickedStatus.photos[1].rotation,90);
    const proof=await fetch(base+pickedStatus.evidence);
    assert.equal(proof.status,200);
    const evidenceMeta=await sharp(Buffer.from(await proof.arrayBuffer())).metadata();
    assert.ok(evidenceMeta.width>evidenceMeta.height,"Explicit zero must override the stored rotation");
    const originalFile=path.join(root,"studio-images",pickedStatus.version);
    const sourceBytes=fs.readFileSync(originalFile);
    const same={id:picked,version:pickedStatus.version,photo:pickedStatus.photo,frame:pickedStatus.frame};
    scenario("serial");
    const count=reads().filter(x=>x.includes(":inspect:")).length;
    await post({...same,action:"redo",style:"match"});
    await wait(idle);
    assert.equal(reads().filter(x=>x.includes(":inspect:")).length,count);
    const flaggedSerial=await get(picked);
    assert.equal(flaggedSerial.failure,"mismatch serial");
    assert.equal(flaggedSerial.issues[0].field,"serial");
    assert.deepEqual(flaggedSerial.issues[0].candidate,[.2,.2,.4,.4]);
    assert.deepEqual(fs.readFileSync(originalFile),sourceBytes);
    assert.ok(flaggedSerial.canRecheck);
    const recheck={id:picked,action:"recheck",version:pickedStatus.version,candidate:flaggedSerial.candidate,token:flaggedSerial.jobToken};
    assert.equal((await send(recheck)).status,400);
    scenario("reverify");
    const beforeReview=edits().length;
    await post({...recheck,acceptCost:true});
    await wait(idle);
    const verified=await get(picked);
    assert.equal(verified.failure,null);
    assert.equal(verified.jobToken,flaggedSerial.jobToken);
    assert.equal(verified.candidate,flaggedSerial.candidate);
    assert.equal(edits().length,beforeReview);
    assert.deepEqual(fs.readFileSync(originalFile),sourceBytes);
    await post({...recheck,action:"discard"});
    const retained=await get(picked);
    assert.equal(retained.photo.id,pickedStatus.photo.id);
    assert.equal(retained.frame.rotation,0);
    assert.equal(retained.style,"archive");
    assert.equal(retained.evidence,pickedStatus.evidence);
    assert.equal((await fetch(base+retained.evidence)).status,200);
    // Network/parse errors are never followed by an extra reading or a paid edit.
    for (const mode of ["read-drop","read-invalid"]) {
      scenario(mode);
      const info=await get(only);
      await post({id:only,version:info.version});
      await wait(idle);
      assert.equal(reads().filter(x=>x.startsWith(mode+":")).length,1);
      assert.equal(edits().length,beforeReview);
      assert.equal((await get(only)).failure,"inspection");
    }
    const normal=await enterCard(false,{mode:"skip"});
    scenario("split");
    await post({action:"selected",revision:(await get()).revision,ids:[only,normal]});
    const split=await wait(idle);
    const held=split.jobs.find(j=>[only,normal].includes(j.id) && j.state==="input");
    assert.ok(held);
    assert.equal(split.jobs.filter(j=>[only,normal].includes(j.id) && j.state==="done").length,1);
    const multi=await get(held.id);
    assert.equal(multi.input.reason,"multiple");
    assert.equal(multi.input.regions.length,2);
    const resume={id:held.id,version:multi.version,token:held.token,action:"confirm",inputToken:multi.input.token,photo:multi.photo,frame:{}};
    assert.equal((await send(resume)).status,409);
    scenario("turn");
    await post({...resume,frame:{points:multi.input.regions[0],rotation:0}});
    await wait(idle);
    assert.equal((await get(held.id)).ready,true);
    assert.equal(reads().filter(x=>x.startsWith("turn:inspect")).length,1);
    assert.equal(edits().filter(x=>x==="split").length,1);
    const uncertainAngle=await enterCard(false,{mode:"skip"});
    scenario("angle");
    await post({id:uncertainAngle,version:(await get(uncertainAngle)).version});
    await wait(idle);
    const blockedAngle=await get(uncertainAngle);
    assert.equal(blockedAngle.input.reason,"angle");
    assert.equal(edits().filter(x=>x==="angle").length,0);
    const lock={id:uncertainAngle,version:blockedAngle.version,token:blockedAngle.jobToken,action:"confirm",
      inputToken:blockedAngle.input.token,photo:blockedAngle.photo,frame:{}};
    assert.equal((await send(lock)).status,409);
    await post({...lock,frame:{rotation:0}});
    await wait(idle);
    assert.equal((await get(uncertainAngle)).ready,true);
    assert.equal(edits().filter(x=>x==="angle").length,1);
    assert.equal((await send({...lock,frame:{rotation:0}})).status,409);

    const extra=await enterCard(false,{mode:"skip"});
    scenario("clipped");
    await post({id:extra,version:(await get(extra)).version});
    await wait(idle);
    const clipped=await get(extra);
    assert.equal(clipped.input.reason,"edges");
    const second={id:extra,version:clipped.version,action:"second-look",token:clipped.jobToken,inputToken:clipped.input.token,photo:clipped.photo,frame:{},acceptCost:true};
    assert.equal((await send({...second,acceptCost:false})).status,400);
    await post(second);
    await wait(idle);
    const checked=await get(extra);
    assert.equal(checked.input.canCheckAgain,false);
    assert.equal((await send({...second,inputToken:checked.input.token})).status,409);
    assert.equal(reads().filter(x=>x.startsWith("clipped:inspect")).length,2);
    assert.equal(edits().filter(x=>x==="clipped").length,0);
    await post({action:"cancel",token:clipped.jobToken});
    // A quote is free, single-use, invalid after a settings change, and never touches the queue or accepted image.
    scenario("trial");
    const trialApi=api+"/trial";
    const trialPost=body=>fetch(trialApi,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
    const quoteBody={...same,action:"quote",style:"album",archive:"navy",album:"slate",route:{imageModel:"gpt-image-1.5"}};
    const originalJobs=fs.readFileSync(queueFile);
    const beforeQuote=reads().length;
    assert.equal((await trialPost({...quoteBody,padding:"x".repeat(8192)})).status,413);
    const stream=new ReadableStream({start(controller){
      controller.enqueue(Buffer.from('{"padding":"'));
      controller.enqueue(Buffer.alloc(8192,65));
      controller.enqueue(Buffer.from('"}'));
      controller.close();
    }});
    const large=await fetch(trialApi,{method:"POST",headers:{"Content-Type":"application/json"},body:stream,duplex:"half"});
    assert.equal(large.status,413);
    const quote=await (await trialPost(quoteBody)).json();
    assert.equal(quote.offer.reads,3);
    assert.equal(quote.offer.images,2);
    assert.doesNotMatch(JSON.stringify(quote.offer),/Price|known/);
    assert.equal(reads().length,beforeQuote);
    const start={action:"start",ticket:quote.ticket};
    assert.equal((await trialPost(start)).status,400);
    start.acceptCost=true;
    assert.equal((await trialPost(start)).status,200);
    assert.equal((await trialPost(start)).status,409);
    const getTrial=()=>fetch(trialApi+"?ticket="+quote.ticket).then(response=>response.json());
    for (let i=0;i<100;++i) {
      if (["done","failed"].includes((await getTrial()).stage)) break;
      await delay(100);
    }
    const result=await getTrial();
    assert.equal(result.stage,"done",JSON.stringify(result));
    assert.equal(result.results.length,2);
    assert.equal((await fetch(trialApi+"?ticket="+quote.ticket+"&image=1")).status,200);
    assert.equal(edits().filter(x=>x==="trial").length,2);
    assert.equal(reads().filter(x=>x.startsWith("trial:")).length,3);
    assert.deepEqual(fs.readFileSync(queueFile),originalJobs);
    assert.deepEqual(fs.readFileSync(originalFile),sourceBytes);
    assert.ok(!JSON.stringify(result).includes(env.OPENAI_API_KEY));
    // A different reader must see the exact same selection. Two readers, two
    // independent final checks and no changes to the saved route.
    const separate=await (await trialPost({...quoteBody,route:{readerModel:"other-reader"}})).json();
    assert.equal(separate.offer.reads,4);
    assert.equal((await trialPost({...start,ticket:separate.ticket})).status,200);
    let completed;
    for (let i=0;i<100;++i) {
      completed=await fetch(trialApi+"?ticket="+separate.ticket).then(r=>r.json());
      if (["done","failed"].includes(completed.stage)) break;
      await delay(100);
    }
    assert.equal(completed.stage,"done");
    assert.equal(reads().filter(x=>x.startsWith("trial:") && x.endsWith(":other-reader")).length,2);
    assert.equal(reads().filter(x=>x.startsWith("trial:")).length,7);
    assert.equal(edits().filter(x=>x==="trial").length,4);
    assert.deepEqual(fs.readFileSync(queueFile),originalJobs);
    assert.deepEqual(fs.readFileSync(originalFile),sourceBytes);

    const expired=await (await trialPost(quoteBody)).json();
    fs.writeFileSync(config,JSON.stringify({studio:{model:"other-image"}}));
    assert.equal((await trialPost({...start,ticket:expired.ticket})).status,409);
    // An older edit screen must never authorize a different image provider or recipe.
    {
      scenario("auto");
      const id=await enterCard(true,{mode:"skip"});
      const initial=await get(id);
      const staleRevision=initial.defaults.revisions.classic;
      const lightingRevision=async()=>{
        const html=await (await fetch(base+"/showcase/group-photo")).text();
        const revision=html.replaceAll(String.fromCharCode(92), "").match(/"service":\{"label":"OpenAI","revision":"([a-f0-9]{64})"/);
        assert.ok(revision,"Expected the displayed service and its revision");
        return revision[1];
      };
      const beforeLighting=await lightingRevision();
      assert.ok(staleRevision);
      const readsBefore=reads().length, editsBefore=edits().length;
      async function editCover(turn,entry,revision) {
        const form=new FormData(), url=base+"/cards/"+id+"/edit";
        appendServerActionFields(form,await (await fetch(url)).text());
        appendCardFields(form,{playerName:"Private archive identity",cardTitle:"Non-public title "+entryNumber,grade:"9",description:"private"});
        form.set("certNumber","EXAMPLE-"+entryNumber);
        form.set("isJerseyMatch","on");
        form.set("existingImageRotations",JSON.stringify({[initial.frontId]:turn}));
        form.set("frontChoice","existing:"+initial.frontId);
        if (entry) form.set("studioEntry",JSON.stringify(entry));
        if (revision) form.set("studioRevision",revision);
        const saved=await fetch(url,{method:"POST",body:form,redirect:"manual"});
        assert.equal(saved.status,303);
        return saved.headers.get("location");
      }
      const saved="/cards/"+id+"?success=updated";
      assert.equal(await editCover(0),saved);
      assert.equal(db.prepare("SELECT isJerseyMatch FROM Card WHERE id=?").get(id).isJerseyMatch,1);
      assert.equal(await editCover(90,{mode:"skip"}),saved);
      fs.writeFileSync(config,JSON.stringify({studio:{style:"classic",automatic:true,model:"other-image"}}));
      assert.equal(await editCover(180,{mode:"generate"},staleRevision),saved+"&studioSkipped=1");
      const current=await get(id);
      assert.equal(current.rotation,180);
      assert.notEqual(current.defaults.revisions.classic,staleRevision);
      assert.equal((await send({id,version:current.version,revision:staleRevision})).status,409);
      assert.ok(!(await get()).jobs.some(job=>job.id===id));
      const group=new FormData();
      group.set("action","stage");
      group.set("layout",JSON.stringify({aspect:1.5,back:0.4,front:0.9,steps:[]}));
      group.set("revision",beforeLighting);
      const jpeg=await sharp(path.join(root,"uploads","card.png")).jpeg().toBuffer();
      group.set("image",new Blob([jpeg],{type:"image/jpeg"}),"studio-reference.jpg");
      assert.equal((await fetch(api+"/group-photo",{method:"POST",body:group})).status,409);
      assert.equal(reads().length,readsBefore);
      assert.equal(edits().length,editsBefore);
      assert.equal(await editCover(270,{mode:"generate"},current.defaults.revisions.classic),saved);
      await wait(state=>idle(state) && state.jobs.some(job=>job.id===id));
      assert.equal(edits().length,editsBefore+1);
      const currentLighting=await lightingRevision();
      assert.notEqual(currentLighting,beforeLighting);
      group.set("revision",currentLighting);
      scenario("group-photo");
      const plate=await fetch(api+"/group-photo",{method:"POST",body:group});
      assert.equal(plate.status,200);
      assert.equal(plate.headers.get("content-type"),"image/png");
      assert.equal(edits().length,editsBefore+2);
    }
    console.log("Studio passed: edit opt-out, stale provider checks, manual jersey match, per-entry and batch selection, locked angle, evidence, legacy queue, review-only recovery, retry safety, quote limits, shared and independent readers, and protected accepted images.");
  } catch(error) {
    console.error(output.join("").slice(-1200));
    throw error;
  } finally {
    db?.close();
    stopServer(server);
    await removeTempRoot(root);
  }
}
if (require.main===module) main().catch(error=>{console.error(error);process.exitCode=1;});
else if (process.env.CARD_VAULT_STUDIO_FIXTURE==="1") installFixture(process.env.CARD_VAULT_DATA_DIR);
