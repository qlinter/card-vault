import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { alignStudioFront, labelEvidence } from "../lib/studio-front.ts";
import { prepareStudioFront, studioVerdict, verifyStudioImage } from "../lib/studio-orientation.ts";
import { editStudioImage } from "../lib/studio-provider.ts";
import proxy from "../lib/ai-proxy-core.js";

const settings={imageBase:"https://api.openai.com/v1",automatic:true,provider:"openai",source:"openai",apiKey:"fixture-only",imageModel:"fixture-image",
  style:"classic",album:"ivory",archive:"navy",proxy:proxy.normalizeAiProxy({mode:"direct"})} as const;
const size={width:401,height:501};
const box=[.2,.12,.8,.88];
const corners=[.2,.12,.8,.14,.775,.88,.225,.86];

test("a mild perspective correction only affects the edit copy and keeps the outer border",async()=>{
  const source=await sharp(Buffer.from(`<svg width="401" height="501" xmlns="http://www.w3.org/2000/svg">
    <rect width="401" height="501" fill="white"/>
    <polygon points="80,60 320,70 310,440 90,430" fill="#202020"/>
    <polygon points="90,72 308,82 298,428 102,418" fill="#e03040"/>
  </svg>`)).png().toBuffer();
  const saved=Buffer.from(source);
  const result=await alignStudioFront(source,size,box,corners);
  assert.deepEqual(source,saved);
  const {data,info}=await sharp(result).removeAlpha().raw().toBuffer({resolveWithObject:true});
  assert.ok(Math.abs(info.width-254)<=2 && Math.abs(info.height-394)<=2);
  const color=(x:number,y:number)=>data[(y*info.width+x)*3];
  for (const x of [30,130,220]) {
    assert.ok(color(x,5)>245);
    assert.ok(color(x,16)<50 && color(x,info.height-17)<50);
    assert.ok(color(x,150)>200);
  }
  for (const y of [20,150,365]) assert.ok(color(16,y)<50 && color(info.width-17,y)<50);
});

test("invalid vertices, weak edges and an off-photo safety border fall back without inventing pixels",async()=>{
  const source=await sharp({create:{...size,channels:3,background:"#aabbcc"}}).png().toBuffer();
  const normal=await alignStudioFront(source,size,box,null);
  for (const points of [corners,[0,0,1,0,1,1,0,1],[.8,.12,.2,.14,.8,.88,.2,.86], [NaN],{},null]) {
    assert.deepEqual(await alignStudioFront(source,size,box,points),normal);
  }
  assert.equal(await alignStudioFront(source,size,[0,0,.1,.05],corners),source);
  const border=await sharp(Buffer.from(`<svg width="401" height="501" xmlns="http://www.w3.org/2000/svg">
    <rect width="401" height="501" fill="white"/><polygon points="6,60 320,70 310,440 16,430" fill="black"/></svg>`)).png().toBuffer();
  const near=[.015,.12,.8,.88];
  assert.deepEqual(await alignStudioFront(border,size,near,[.015,.12,.8,.14,.775,.88,.04,.86]),
    await alignStudioFront(border,size,near,null));
  assert.equal(await labelEvidence(source,size,box,0),undefined);
  assert.equal(await labelEvidence(source,size,[0,0,.5,.03],0),undefined);
});

const good={identity:"ok",orientation:"ok",packaging:"ok",label:"ok",edges:"ok",print:"ok",foreign:"ok",support:"ok"};
const details={issuer:"ok",certificate:"ok",cardGrade:"ok",autoGrade:"ok"};

test("graded verification gets a detail from the original only and checks both grades separately",async t=>{
  const requests: {type:string;text?:string;image_url?:{url:string}}[][]=[];
  t.mock.method(globalThis,"fetch",async(_url:URL,init:RequestInit)=>{
    requests.push(JSON.parse(String(init.body)).messages[0].content);
    const reply=requests.length===1 ? {presence:"present",view:1,layout:"landscape",packaging:"graded",labelBox:[.22,.06,.78,.24]}
      : {...good,...details,autoGrade:"changed"};
    return Response.json({choices:[{message:{content:JSON.stringify(reply)}}]});
  });
  const result=await prepareStudioFront("public/studio-style/sample-album-slate.jpg",0,settings);
  assert.ok(result.label);
  const meta=await sharp(result.label).metadata();
  assert.ok(meta.height>meta.width);
  assert.equal(await verifyStudioImage(result.evidence,result.front,settings,true,{graded:true,label:result.label}),"mismatch label");
  assert.equal(requests.length,2);
  assert.equal(requests[1].length,4);
  assert.match(requests[1][0].text!,/each subgrade.*opaque patches.*original textured seams/);
  assert.equal(requests[1][3].image_url?.url,"data:image/jpeg;base64,"+result.label.toString("base64"));
  assert.equal(studioVerdict(good,true),"uncertain label");
  assert.equal(studioVerdict({...good,...details},true),null);
  for (const key of Object.keys(details)) {
    assert.equal(studioVerdict({...good,...details,[key]:"unsure"},true),"uncertain label");
    assert.equal(studioVerdict({...good,...details,[key]:"changed"},true),"mismatch label");
  }
});

test("provider errors returned with HTTP success block both vision and editing",async t=>{
  const responses=[{base_resp:{status_code:1004}},{base_resp:{status_code:1002}},{error:{code:"billing_hard_limit_reached"}}];
  t.mock.method(globalThis,"fetch",async()=>Response.json(responses.shift()));
  const mini={...settings,provider:"minimax" as const,imageBase:"https://api.minimax.io/v1",source:"minimax" as const};
  const photo="public/studio-style/sample-album-slate.jpg";
  const png=await sharp(photo).png().toBuffer();
  await assert.rejects(prepareStudioFront(photo,0,mini),{reason:"access"});
  await assert.rejects(editStudioImage(mini,"fixture","1088x1456",[{name:"front.png",png}]),{reason:"quota"});
  await assert.rejects(verifyStudioImage(png,png,settings,false),{reason:"quota"});
  assert.equal(responses.length,0);
});
