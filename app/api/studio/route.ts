import sharp from "sharp";
import { readBoundedFormData, RequestTooLargeError } from "@/lib/request-body";
import { after, NextResponse } from "next/server";
import { maxStoredImageBytes } from "@/lib/card-image-limits.js";
import { accountStatus } from "@/lib/account-server";
import { studioStyles } from "@/lib/ai-settings-core";
import { parseFrame, type StudioFrame } from "@/lib/studio-framing";
import { cancelWaitingJob, continueStudioJob, enqueueStudioImage, manageStudioJobs, runStudioQueue } from "@/lib/studio-worker";
import { StudioConflictError, studioInventory, singleStudioStatus, readStudioEvidence, readStudioPreview, reviewStudioImage, uploadStudioPreview } from "@/lib/studio-images";

export async function GET(request: Request) {
  if (!(await accountStatus()).authenticated) return new Response(null, { status: 403 });
  const params = new URL(request.url).searchParams;
  const image = params.get("image");
  if (image) {
    const bytes = await readStudioPreview(image, params.has("candidate"), params.get("candidate") ?? params.get("v"));
    return bytes ? new Response(new Uint8Array(bytes), { headers: { "Content-Type": "image/png", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } }) : new Response(null, { status: 404 });
  }
  const id = params.get("id");
  if (id && params.has("evidence")) {
    const bytes=await readStudioEvidence(id,params.get("evidence") ?? "");
    return bytes ? new Response(new Uint8Array(bytes), {headers:{"Content-Type":"image/jpeg","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}}) : new Response(null,{status:404});
  }
  if (id && params.get("download")==="jpg") {
    const info = await singleStudioStatus(id);
    const bytes = info?.ready && await readStudioPreview(info.version,false,params.get("v") ?? info.assetVersion);
    if (!bytes) return new Response(null,{status:404});
    const jpg = await sharp(bytes).flatten({background:"#fff"}).jpeg({quality:96,chromaSubsampling:"4:4:4"}).toBuffer();
    return new Response(new Uint8Array(jpg),{headers:{
      "Content-Type":"image/jpeg","Cache-Control":"private, no-store",
      "Content-Disposition":"attachment; filename=\"Card-Vault-"+info.version.slice(0,12)+".jpg\""
    }});
  }
  if (params.get("batch")==="1") {
    const { batch } = await studioInventory(undefined,true);
    return NextResponse.json(batch, { headers: { "Cache-Control": "no-store" } });
  }
  const status = id ? await singleStudioStatus(id) : {...await studioInventory(), versions:undefined};
  return NextResponse.json(status, { headers: { "Cache-Control": "no-store" } });
}
export async function POST(request: Request) {
  if (!(await accountStatus()).authenticated) return new Response(null, { status: 403 });
  if (request.headers.get("content-type")?.startsWith("multipart/form-data")) {
    let form: FormData;
    try {
      form = await readBoundedFormData(request, maxStoredImageBytes + 65536, "展馆图不能超过 15MB。");
    } catch (error) {
      if (error instanceof RequestTooLargeError) return NextResponse.json({ error: error.message }, { status: 413 });
      return NextResponse.json({ error: "请选择展馆图片后再试。" }, { status: 400 });
    }
    const id = form.get("id"), version = form.get("version"), image = form.get("image");
    if (typeof id !== "string" || !id || id.length > 128 || typeof version !== "string" || !(image instanceof File))
      return NextResponse.json({ error: "请选择展馆图片后再试。" }, { status: 400 });
    try {
      await uploadStudioPreview(id, version, image);
      return NextResponse.json({ ok: true });
    } catch (error) {
      const message = error instanceof Error && /^[\u3400-\u9fff]/.test(error.message) ? error.message : "展馆图上传失败，请重试。";
      return NextResponse.json({ error: message }, { status: 400 });
    }
  }
  const body = await request.json().catch(() => null);
  const id = body?.id;
  try {
    if (body?.action==="cancel") {
      if (typeof body.token!=="string" || !body.token || body.token.length>128) return new Response(null,{status:400});
      return cancelWaitingJob(body.token) ? NextResponse.json({ok:true}) : NextResponse.json({error:"changed"},{status:409});
    }
    if (["missing","selected","pause","resume","clear"].includes(body?.action)) {
      if (body.action==="missing" && body.ids!==undefined) return new Response(null,{status:400});
      if (body.requireConfidentFront !== undefined && (typeof body.requireConfidentFront !== "boolean" || body.action !== "selected")) {
        return new Response(null, { status: 400 });
      }
      if (body.limit !== undefined && (body.action !== "selected" || !Number.isSafeInteger(body.limit) || body.limit < 1 ||
          !Array.isArray(body.ids) || body.ids.length > body.limit)) return new Response(null, { status: 400 });
      if (!await manageStudioJobs(body.action, body.revision, body.ids, body.requireConfidentFront)) return NextResponse.json({error:"changed"},{status:409});
      if (body.action==="missing" || body.action==="selected" || body.action==="resume") after(runStudioQueue);
      return NextResponse.json({ok:true});
    }
    if (typeof id !== "string" || !id || id.length > 128) return new Response(null, { status: 400 });
    const bad=()=>NextResponse.json({error:"请选择有效的原照、取景和样式。"},{status:400});
    const frame:StudioFrame|null=body.frame===undefined ? {} : parseFrame(body.frame);
    if (!frame || body.style!==undefined && !studioStyles.includes(body.style)) return bad();
    if (body.photo!==undefined && (typeof body.photo?.id!=="string" || !body.photo.id || body.photo.id.length>128 ||
        typeof body.photo?.version!=="string" || !/^[a-f0-9]{64}$/.test(body.photo.version))) return bad();
    const photo=body.photo ? {id:body.photo.id,version:body.photo.version} : undefined;
    switch (body.action) {
      case "confirm": case "second-look": case "recheck":
        if (typeof body.token!=="string" || typeof body.version!=="string" || body.action!=="confirm" && body.acceptCost!==true) return bad();
        if (!await continueStudioJob({id,action:body.action,token:body.token,version:body.version,
          candidate:body.candidate,inputToken:body.inputToken,frame,photo})) {
          return NextResponse.json({error:"任务或原照已变更，请刷新并核对选区。"},{status:409});
        }
        after(runStudioQueue);
        break;
      case undefined: case "redo":
        if (typeof body.version !== "string" || !body.version) return new Response(null, {status:400});
        if (body.revision !== undefined && typeof body.revision !== "string") return bad();
        if (await enqueueStudioImage(id, body.version, body.action==="redo",false,{frame,photo,style:body.style,revision:body.revision})) after(runStudioQueue);
        break;
      case "adopt": case "discard":
        await reviewStudioImage(id, body.version, body.candidate, body.action === "adopt", body.assetVersion); break;
      default: return new Response(null, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof StudioConflictError) return NextResponse.json({error:error.message},{status:409});
    const message = error instanceof Error ? error.message : "";
    return NextResponse.json({ error: /^[\u3400-\u9fff]|^OpenAI/.test(message) ? message : "图片生成失败，请检查网络和原图后重试。" }, { status: 502 });
  }
}
