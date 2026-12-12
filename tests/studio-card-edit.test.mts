import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import proxy from "../lib/ai-proxy-core.js";
import { studioFilename } from "../lib/studio-file.js";
import { singleCardStudioEdit, studioReferenceImages } from "../lib/studio-card-edit.ts";
import { prepareStudioFront, readSubject, studioVerdict, verifyStudioImage } from "../lib/studio-orientation.ts";
import { editStudioImage } from "../lib/studio-provider.ts";
import { measureCard } from "../lib/group-photo-geometry.ts";
import { createHash } from "node:crypto";

const dir="public/studio-style";
const settings={imageBase:"https://api.openai.com/v1",automatic:true,provider:"openai",source:"openai",apiKey:"fixture-only",imageModel:"fixture-image",
  style:"classic",album:"ivory",archive:"navy",proxy:proxy.normalizeAiProxy({mode:"direct"})} as const;
const photo=(background:string)=>sharp({create:{width:170,height:260,channels:3,background}}).png().toBuffer();
const pass={identity:"ok",orientation:"ok",packaging:"ok",label:"ok",edges:"ok",print:"ok",foreign:"ok",support:"ok"};

test("only Classic can use the one-piece champagne rim and the replacement front is the sole card input",async()=>{
  const front=await photo("blue");
  const refs=await studioReferenceImages(dir,settings,front,{});
  assert.ok(refs.stand);
  for (const layout of ["landscape","portrait"] as const) {
    const edit=singleCardStudioEdit(front,refs,settings,{layout,packaging:"bare"});
    assert.equal(edit.images[0].png,front);
    assert.deepEqual(edit.images.map(image=>image.name),["card-front.png","studio-background.png","acrylic-stand.png"]);
    assert.match(edit.prompt,layout==="portrait"?/vertical/:/horizontal/);
    assert.match(edit.prompt,/one-piece.*continuous champagne-gold.*flush in both hooks.*base touches/);
    assert.match(edit.prompt,/card bare/);
    assert.doesNotMatch(edit.prompt,/magnetic|Milito|Schumacher|Topps|192/);
  }
  for (const [packaging,fragment] of Object.entries({sleeve:"soft sleeve",toploader:"rigid top loader",magnetic:"magnetic holder",screw:"original screw",layered:"nested sleeves",graded:"original grading"})) {
    const {subject}=readSubject({packaging},true);
    const {prompt}=singleCardStudioEdit(front,refs,settings,subject);
    assert.ok(prompt.includes(fragment));
    if (packaging==="graded") assert.match(prompt,/label color and all subgrades.*clear margins/);
    assert.match(prompt,/fully opaque photograph/);
    assert.match(prompt,/separate card and autograph grades.*Never guess/);
    assert.match(prompt,/supplied rotation exactly/);
  }
});

test("flat lays differ by palette, Color Match responds to card color, and unsupported outlines have no stand",async()=>{
  const front=await photo("#ad1624");
  for (const style of ["archive","album","match","classic"] as const) {
    const options={...settings,style};
    const refs=await studioReferenceImages(dir,options,front,{});
    const edit=singleCardStudioEdit(front,refs,options,{});
    if (style==="archive" || style==="album") {
      const second=await studioReferenceImages(dir,{...options,album:"slate",archive:"wine"},front,{});
      assert.ok(!refs.backdrop.equals(second.backdrop));
      assert.match(edit.prompt,/No stand/);
    }
    if (style==="match") {
      const blue=await studioReferenceImages(dir,options,await photo("#021d9d"),{});
      assert.ok(!refs.backdrop.equals(blue.backdrop));
      assert.match(edit.prompt,/silver bridge/);
    }
    if (style!=="classic") {
      assert.equal(edit.images.length,2);
      assert.doesNotMatch(edit.prompt,/gold|image 3/);
    }
    for (const subject of [{irregular:true},{oversized:true}]) {
      const scene=await studioReferenceImages(dir,options,front,subject);
      const unsupported=singleCardStudioEdit(front,scene,options,subject);
      assert.equal(unsupported.images.length,2);
      assert.doesNotMatch(unsupported.prompt,/gold|silver bridge|image 3/);
    }
  }
});

test("rotation respects manual choices, the review checks the full front and missing verdicts cannot pass",async t=>{
  const replies=[{view:1,presence:"present",layout:"landscape",packaging:"layered",box:[.2,.2,.8,.8]},
    {view:2,presence:"present",packaging:"screw"},pass,{presence:"absent"}];
  t.mock.method(globalThis,"fetch",async()=>Response.json({choices:[{message:{content:JSON.stringify(replies.shift())}}]}));
  const input=dir+"/sample-album-ivory.jpg";
  const {width,height}=await sharp(input).metadata();
  const result=await prepareStudioFront(input,0,settings);
  assert.equal(result.subject.packaging,"layered");
  assert.ok((await sharp(result.front).metadata()).width<height);
  assert.equal((await sharp(result.evidence).metadata()).height,width);
  const manual=await prepareStudioFront(input,90,settings);
  assert.equal((await sharp(manual.front).metadata()).width,height);
  assert.equal(readSubject({view:2},true).rotation,0);
  assert.equal(await verifyStudioImage(result.evidence,result.front,settings,true),null);
  await assert.rejects(prepareStudioFront(input,0,settings),/studio-subject/);
  assert.equal(studioVerdict({...pass,label:"changed",support:"changed"}),"mismatch label support");
  assert.equal(studioVerdict({...pass,packaging:"unsure"}),"uncertain packaging");
  assert.match(studioVerdict({})!,/^uncertain/);
});

test("MiniMax H3 receives JPEG references, its own bearer key, and returns PNG for the existing gallery",async t=>{
  const front=await photo("blue");
  t.mock.method(globalThis,"fetch",async(url:URL,init:RequestInit)=>{
    assert.equal(String(url),"https://api.minimax.io/v1/images/edits");
    assert.equal(new Headers(init.headers).get("authorization"),"Bearer mini-test");
    const body=JSON.parse(String(init.body));
    assert.equal(body.size,"1728x2304");
    assert.equal(body.model,"MiniMax-H3-Image");
    assert.match(body.images[0].image_url,/^data:image\/jpeg;base64,/);
    return Response.json({data:[{b64_json:front.toString("base64")}]});
  });
  const result=await editStudioImage({...settings,imageBase:"https://api.minimax.io/v1",provider:"minimax",source:"independent",apiKey:"mini-test",imageModel:"MiniMax-H3-Image"},"test","1088x1456",[{name:"front.png",png:front}]);
  assert.equal((await sharp(result).metadata()).format,"png");
});

test("generated studio photos and stages discard spurious opacity masks without whitening hidden RGB",async t=>{
  const rgba=Buffer.from([46,38,30,0, 116,96,80,7, 210,189,168,129, 243,224,207,252, 32,31,30,255]);
  const png=await sharp(rgba,{raw:{width:5,height:1,channels:4}}).png().toBuffer();
  t.mock.method(globalThis,"fetch",async()=>Response.json({data:[{b64_json:png.toString("base64")}]}));
  const mini={...settings,provider:"minimax" as const,imageBase:"https://api.minimax.io/v1"};
  for (const provider of [settings,mini]) {
    for(const canvas of ["1088x1456","1536x1024"]) {
      const result=await editStudioImage(provider,"fixture",canvas,[{name:"front.png",png}]);
      const {data,info}=await sharp(result).raw().toBuffer({resolveWithObject:true});
      assert.equal(info.channels,3);
      assert.deepEqual(data,rgba.filter((_,index)=>index%4!==3));
    }
  }
});

test("legacy size flag resolves the same adopted image and preview without any title or style lookup",()=>{
  const card={id:"id",cardTitle:"renamed",images:[{id:"front",path:"/media/f.png",rotation:0}]};
  const legacy=createHash("sha256").update(JSON.stringify(["id","front","/media/f.png",0,true])).digest("hex")+".png";
  for(const suffix of ["",".preview",".error"]) assert.equal(studioFilename(card,file=>file===legacy+suffix),legacy);
  assert.notEqual(studioFilename(card),legacy);
});

test("group photo framing excludes labels, magnets, stands and the background in all style previews",async()=>{
  for (const sample of ["classic","archive-navy","archive-wine","archive-olive","album-ivory","album-slate","team","graded"]) {
    const graded=sample==="graded";
    const file=graded ? "portrait.png" : "sample-"+sample+".jpg";
    const {data,info}=await sharp(dir+"/"+file).resize(273,273,{fit:"inside"}).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    const frame=measureCard(new Uint8ClampedArray(data),info.width,info.height,graded,true);
    const {face,holder}=frame;
    const bottom=holder.y+holder.h;
    if (sample==="team") {
      assert.ok(frame.silver && frame.silver.left>frame.standLeft && frame.silver.right<frame.standRight);
      assert.ok(frame.foot>=bottom+5 && frame.foot<bottom+10);
    } else if (sample==="classic" || graded) {
      assert.equal(frame.silver,undefined);
      assert.ok(frame.bridgeTop && frame.bridgeTop>bottom && frame.bridgeTop<frame.foot);
    } else {
      assert.equal(frame.silver,undefined);
      assert.equal(frame.foot,bottom,sample);
    }
    assert.equal(frame.hooks,false);
    assert.ok(face.y>holder.y+holder.h*(graded ? .22 : .09) && face.y+face.h<holder.y+holder.h,sample);
    if (!graded) assert.ok(holder.w>info.width*.44 && holder.w<info.width*.55,sample);
    assert.ok(face.x>holder.x && face.x+face.w<holder.x+holder.w,sample);
    assert.ok(Math.abs(face.w/face.h-5/7)<.01 && face.w>info.width*.4,sample);
  }
});

test("invalid credentials stop photo inspection before any image request can be made",async t=>{
  let calls=0;
  t.mock.method(globalThis,"fetch",async()=>{calls++;return Response.json({error:{code:"invalid_api_key"}},{status:401});});
  await assert.rejects(prepareStudioFront(dir+"/sample-album-ivory.jpg",0,settings),{reason:"access"});
  assert.equal(calls,1);
});

test("image model selection uses its supported portrait canvas and keeps the group photo canvas",async t=>{
  const front=await photo("blue");
  const sizes: string[]=[];
  t.mock.method(globalThis,"fetch",async(_url:URL,init:RequestInit)=>{
    const form=init.body as FormData;
    sizes.push(String(form.get("size")));
    return Response.json({data:[{b64_json:front.toString("base64")} ]});
  });
  for (const imageModel of ["gpt-image-1.5","gpt-image-1-mini","gpt-image-2","gpt-image-2.5-flare"]) {
    for (const size of ["1088x1456","1536x1024"]) {
      await editStudioImage({...settings,imageModel},"fixture",size,[{name:"front.png",png:front}]);
    }
  }
  assert.deepEqual(sizes,["1024x1536","1536x1024","1024x1536","1536x1024","1088x1456","1536x1024","1088x1456","1536x1024"]);
});
