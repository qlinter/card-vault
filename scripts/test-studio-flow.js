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
      if (!inspection) assert.ok(fs.readdirSync(path.join(root,"studio-images")).some(name=>name.endsWith(".checking")));
      if (!inspection && mode==="check-limit") return Response.json({error:{code:"insufficient_quota"}},{status:429});
      const result = inspection
        ? {presence:"present", layout:"portrait", packaging:mode==="unsure" ? undefined : "bare", view:0}
        : {identity:"ok", orientation:"ok", packaging:"ok", label:mode==="label" ? "changed" : "ok",
          edges:"ok", print:"ok", foreign:"ok", support:"ok"};
      return Response.json({choices:[{message:{content:JSON.stringify(result)}}]});
    }
    assert.equal(target.pathname, "/v1/images/edits");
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
    assert.deepEqual(await lookup({...shared,action:"models"}),{result:"ready",models:["gpt-image-1.5","gpt-image-2"]});
    assert.deepEqual(await lookup({...mini,key:"mini-draft"}),{result:"ready",models:["MiniMax-H3-Image-Highspeed"]});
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
      assert.equal(edits().filter(item=>item===mode).length,mode==="dns"?2:1);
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
    assert.equal(unsure.review,1);
    assert.equal(unsure.ready,1);
    assert.deepEqual(unsure.pending,[]);
    const uncertain=await get("a");
    assert.equal(uncertain.failure,"uncertain subject");
    assert.ok(uncertain.candidate);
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
    async function enterCard(automatic) {
      fs.writeFileSync(config,JSON.stringify({studio:{style:"classic",automatic}}));
      const form=new FormData();
      const page=await fetch(base+"/cards/new");
      appendServerActionFields(form,await page.text());
      appendCardFields(form,{playerName:"Private archive identity",cardTitle:"Non-public title "+automatic,grade:"9",description:"private"});
      form.set("certNumber","EXAMPLE-"+automatic);
      form.set("saveIntent","view");
      form.set("frontChoice","new:0");
      form.set("images",new Blob([fs.readFileSync(path.join(root,"uploads","card.png"))],{type:"image/png"}),"front.png");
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
    console.log("Studio passed: model reads, credentials, cancellation, selective batches, stale reviews, entry, service switch, pause, quota, batch revision, review, retry safety, changed front, recovery and corrupt preview.");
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
