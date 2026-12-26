import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { angles,boxPoints,fullFrame,parseFrame,parseStudioEntry,regionWithin,selectedAngle,turnPoint,validQuad } from "../lib/studio-framing.ts";
import { assessDetails,coreChecks,detailChecks,gradeChecks,needsInput,normalizeReading } from "../lib/studio-assessment.ts";
import { composeAlbum } from "../lib/studio-album-render.ts";
import { parseAlbum,parseAlbums,type StudioAlbum } from "../lib/studio-album.ts";
import { selectStudioPhoto } from "../lib/studio-selection.ts";
import { inspectStudioSource,renderStudioSource,studioEvidence } from "../lib/studio-orientation.ts";
import { newJob,typicalDuration,progressFor,readJobs,addJobs,type StudioQueue } from "../lib/studio-jobs.ts";
import { parseTrial,trialOffer } from "../lib/studio-trial.ts";
import { parseSharePresentation,publicPresentation,sanitizeSharePresentationCards,serializeSharePresentation } from "../lib/share-presentation.ts";
import type { StudioRuntime } from "../lib/ai-settings.ts";
import proxy from "../lib/ai-proxy-core.js";

const settings:StudioRuntime={style:"classic",album:"ivory",archive:"navy",automatic:true,
  proxy:proxy.normalizeAiProxy({mode:"direct"}),imageModel:"test-image",provider:"openai",imageBase:"https://api.openai.com/v1",
  source:"independent",apiKey:"fake-only",
  reader:{provider:"minimax",source:"minimax",imageBase:"https://api.minimax.io/v1",apiKey:"fake-reader",model:"test-reader"}};
const version="a".repeat(64);
const front={id:"a",version,rotation:0 as const,confirmed:true as const};
const album:StudioAlbum={cardId:"card",tone:"ivory",front,back:{...front,id:"b",version:"b".repeat(64)}};
const photo=(color:string,width=180,height=260)=>sharp({create:{width,height,channels:3,background:color}}).png().toBuffer();
const present={presence:"present",packaging:"bare",view:0,layout:"portrait",box:[.05,.02,.95,.98]};

test("four-corner selection rejects bowties, off-canvas coordinates and ambiguous rotation",()=>{
  assert.ok(validQuad(fullFrame));
  for (const points of [[0,0,1,1,1,0,0,1],[0,1,1,1,1,0,0,0],[0,0,0,0,1,1,0,1],[0,0,1.01,0,1,1,0,1],
    [0,0,1,0,1,.01,0,.01],[0,0,1,0,1,NaN,0,1]]) assert.equal(parseFrame({points}),null);
  for(const x of [1,-90,"90",true,[],[0]])assert.equal(parseFrame({rotation:x}),null);
  assert.equal(selectedAngle({rotation:0},90),0);
  assert.equal(selectedAngle({},90),90);
  assert.equal(selectedAngle({rotation:null},270),null);
  for (const angle of angles) {
    const [x,y]=turnPoint(.25,.375,angle);
    assert.deepEqual(turnPoint(x,y,(360-angle)%360),[.25,.375]);
  }
  assert.deepEqual(regionWithin([.25,.25,.75,.75],boxPoints([.25,.25,.75,.75])),boxPoints([.375,.375,.625,.625]));
  assert.ok(parseStudioEntry('{"mode":"generate","source":"new:4","frame":{"rotation":0}}'));
  for(const value of [{mode:"generate",source:"new:5"},{mode:"follow",source:"/media/front"},{mode:"invalid"},{mode:"generate",frame:{points:[]}}])
    assert.equal(parseStudioEntry(value),undefined);
});

test("phone EXIF rotation and mirroring are applied once before framing and the chosen evidence angle",async()=>{
  // Clockwise from top left, each corner has its own color. A second EXIF
  // rotation or a mirrored crop can keep the dimensions yet swap two corners.
  const pattern=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="160" height="240">
    <rect width="80" height="120" fill="red"/><rect x="80" width="80" height="120" fill="green"/>
    <rect y="120" width="80" height="120" fill="yellow"/><rect x="80" y="120" width="80" height="120" fill="blue"/>
  </svg>`);
  const colors=[[255,0,0],[0,128,0],[0,0,255],[255,255,0]];
  const order=[[0,1,2,3],[1,0,3,2],[2,3,0,1],[3,2,1,0],[0,3,2,1],[3,0,1,2],[2,1,0,3],[1,2,3,0]];
  const crop=[.10,.07,.92,.12,.90,.92,.08,.90];
  assert.ok(validQuad(crop));
  for(const [index,corners] of order.entries()){
    const orientation=index+1;
    const input=await sharp(pattern).withMetadata({orientation}).jpeg({quality:100,chromaSubsampling:"4:4:4"}).toBuffer();
    for(const frame of [undefined,crop]){
      const selected=await selectStudioPhoto(input,frame);
      const meta=await sharp(selected).metadata();
      assert.equal(meta.exif,undefined);
      assert.equal(meta.width>meta.height,orientation>4);
      for(const angle of angles){
        const {data,info}=await sharp(await studioEvidence(selected,angle)).raw().toBuffer({resolveWithObject:true});
        for(let k=0;k<4;k++){
          const x=k===0||k===3 ? .25 : .75, y=k<2 ? .25 : .75;
          const pos=(Math.floor(y*info.height)*info.width+Math.floor(x*info.width))*info.channels;
          const expected=colors[corners[(k-angle/90+4)%4]];
          assert.ok(expected.every((v,i)=>Math.abs(v-data[pos+i])<8),`EXIF ${orientation}, angle ${angle}, corner ${k}`);
        }
      }
    }
  }
});

test("inspection counts physical cards, pauses for uncertainty, and never trusts invented grade details",()=>{
  const reason=(value:object,locked=false)=>needsInput(normalizeReading(value),locked,false);
  assert.equal(reason({...present,people:2}),null);
  assert.equal(reason({...present,cardCount:2}),"multiple");
  assert.equal(reason({...present,ambiguous:true}),"angle");
  assert.equal(reason({...present,ambiguous:true},true),null);
  assert.equal(reason({...present,packaging:"other"}),"holder");
  assert.equal(reason({...present,clipped:true},true),"edges");
  assert.equal(reason({...present,packaging:"graded",labelBox:[.01,.01,.54,.25]}),"edges");
  const all=Object.fromEntries([...coreChecks,...detailChecks,...gradeChecks].map(field=>[field,"ok"]));
  assert.deepEqual(assessDetails(all,true),{issues:[],warning:null});
  const {issues,warning}=assessDetails({...all,serial:"changed",certificate:"unknown-123",patch:undefined,autograph:"unsure",
    regions:{serial:{confidence:"high",original:[.1,.2,.3,.4],candidate:[.2,.1,.4,.3]},
      certificate:{confidence:"low",original:[.1,.2,.3,.4],candidate:[.2,.1,.4,.3]},
      patch:{confidence:"high",original:[0,0,.2,.3],candidate:[.4,.2,.1,.2]}}},true);
  assert.equal(warning,"mismatch serial");
  assert.equal(issues.length,4);
  assert.deepEqual(issues.filter(i=>i.original).map(i=>i.field),["serial"]);
  assert.ok(!JSON.stringify(issues).includes("123"));
});

test("only the exact source, geometry, orientation and reader share a confident inspection",async t=>{
  const root=mkdtempSync(path.join(os.tmpdir(),"vault-studio-proof-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const file=path.join(root,"one.png");
  writeFileSync(file,await photo("#409f85"));
  let calls=0;
  t.mock.method(globalThis,"fetch",async()=>{
    calls++;
    return Response.json({choices:[{message:{content:JSON.stringify({...present,view:1})}}]});
  });
  const first=await inspectStudioSource(file,0,settings);
  const prior=first.proof;
  assert.equal(prior.angle,90);
  await inspectStudioSource(file,0,{...settings,style:"album",imageModel:"new-image"},{prior});
  assert.equal(calls,1);
  const locked=await inspectStudioSource(file,90,settings,{prior,frame:{rotation:0}});
  const material=await renderStudioSource(locked);
  assert.equal(locked.proof.angle,0);
  assert.equal((await sharp(material.evidence).metadata()).width,180);
  await inspectStudioSource(file,0,settings,{prior,frame:{points:boxPoints([.05,.05,.95,.95])}});
  await inspectStudioSource(file,0,{...settings,reader:{...settings.reader!,model:"different"}},{prior});
  writeFileSync(file,await photo("#6090ff"));
  await inspectStudioSource(file,0,settings,{prior});
  assert.equal(calls,5);
  await assert.rejects(inspectStudioSource(file,0,settings,{prior,secondLook:true}),/stale/);
  assert.equal(calls,5);
});

test("shadows, margins and perspective correction preserve the chosen faces and orientation",async()=>{
  const a=await photo("#ba2726"),b=await photo("#184dda");
  const source=Buffer.from(a);
  const cropped=await selectStudioPhoto(a,[.05,.05,.98,.03,.95,.91,.1,.97]);
  assert.ok((await sharp(cropped).metadata()).width<180);
  assert.deepEqual(a,source);
  const layout=await composeAlbum(album,a,b,880);
  assert.ok(layout.width>layout.height);
  const pixels=await sharp(layout.bytes).raw().toBuffer();
  const pixel=(x:number,y:number)=>[...pixels.subarray((Math.floor(y*layout.height)*layout.width+Math.floor(x*layout.width))*3,
    (Math.floor(y*layout.height)*layout.width+Math.floor(x*layout.width))*3+3)];
  assert.ok(pixel(.25,.5)[0]>160 && pixel(.75,.5)[2]>180);
  const stacked=await composeAlbum({...album,tone:"slate",front:{...front,rotation:90}},a,b,880);
  assert.ok(stacked.horizontal && stacked.width<stacked.height);
  assert.equal((await sharp(stacked.bytes).metadata()).exif,undefined);
  assert.equal(parseAlbum({...album,front:{...front,confirmed:false}}),null);
  assert.equal(parseAlbum({...album,back:front}),null);
  assert.throws(()=>parseAlbums([album,album]));
  const parsed=parseSharePresentation({version:3,albums:[album]});
  assert.equal(parseSharePresentation(serializeSharePresentation(parsed)).albums?.length,1);
  assert.equal(sanitizeSharePresentationCards(parsed,[]).albums?.length,0);
  assert.equal(publicPresentation(parsed).albums,undefined);
});

test("same-style duration samples exclude expired, different and insufficient observations",()=>{
  const now=Date.now();
  const job=newJob("a",version+".png",false,settings);
  const key=JSON.stringify(["classic",null,"openai","test-image","minimax","test-reader"]);
  const queue:StudioQueue={paused:false,jobs:[job],samples:Array.from({length:29},(_,n)=>({key,at:now-200,ms:n+1}))};
  queue.samples!.push({key,at:now-31*86400_000,ms:30},{key:"other",at:now,ms:500});
  assert.equal(typicalDuration(queue,job,now),null);
  queue.samples!.push({key,at:now,ms:30});
  assert.equal(typicalDuration(queue,job,now),16);
  assert.equal(typicalDuration(queue,{...job,style:"match"},now),null);
  for(let i=0;i<100;i++)queue.samples!.push({key,at:now,ms:500});
  assert.equal(typicalDuration(queue,job,now),500);
  const medians=new Map<string,number|null>();
  assert.equal(progressFor(queue,job,medians).median,500);
  assert.equal(progressFor(queue,{...job,recheck:true},medians).median,null);
  assert.equal(progressFor(queue,{...job,style:"album"},medians).median,null);
  assert.equal(medians.size,2);
  job.state="input";
  addJobs(queue,[newJob("a",job.version,true,settings)]);
  assert.equal(queue.jobs[0].token,job.token);
  for (const secret of ["fake-only","fake-reader"]) assert.ok(!JSON.stringify(job).includes(secret));
});

test("invalid persisted crops and consent flags stop a job before dispatch, while damaged statistics are optional",t=>{
  const root=mkdtempSync(path.join(os.tmpdir(),"vault-queue-selection-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const file=path.join(root,"queue.json");
  const job={...newJob("a",version+".png",false,settings),photo:{id:"a",version},
    frame:{rotation:0},proof:{stamp:version,reading:normalizeReading(present),angle:0}};
  function load(patch:object) {
    writeFileSync(file,JSON.stringify({paused:false,jobs:[{...job,...patch}],samples:[{},null]}));
    return readJobs(file);
  }
  assert.equal(load({}).jobs[0].frame?.rotation,0);
  assert.deepEqual(load({}).samples,[]);
  for(const invalid of [{photo:{id:"a"}},{frame:{rotation:60}},{proof:{...job.proof,reading:{}}},
      {secondLook:"false"},{confirm:true,secondLook:true},{recheck:true},{state:"input"},{frame:{points:[0,1]}}]) {
    assert.throws(()=>load(invalid),/任务文件/);
  }
});

test("trial counts calls without collecting prices and checks the two generated images independently",()=>{
  const different={...settings,reader:{...settings.reader!,model:"other-reader"}};
  assert.equal(trialOffer([settings,different]).reads,4);
  const offer=trialOffer([settings,{...settings,imageModel:"B"}]);
  assert.equal(offer.reads,3);
  assert.equal(offer.images,2);
  assert.deepEqual(offer.lines.map(item=>item.reads),[2,1]);
  assert.doesNotMatch(JSON.stringify(offer),/Price|known/);
  const input={style:"album",album:"slate",archive:"navy",id:"a",photo:front,frame:{rotation:0},route:{imageModel:"b"}};
  assert.ok(parseTrial(input));
  assert.equal(parseTrial({...input,route:{apiKey:"should-be-rejected"}}),null);
  assert.equal(parseTrial({...input,route:{readerPrice:1}}),null);
  assert.equal(parseTrial({...input,route:{imageModel:"wrong model"}}),null);
  assert.equal(parseTrial({...input,route:{readerModel:"",readerPrice:0}}),null);
  assert.equal(parseTrial({...input,frame:{points:[.1,.2]}}),null);
});
