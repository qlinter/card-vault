import { after, NextResponse } from "next/server";
import { accountStatus } from "@/lib/account-server";
import { readJsonObject } from "@/lib/request-body";
import { prisma } from "@/lib/prisma";
import { quoteStudioTrial, readStudioTrial, recentStudioTrial, startStudioTrial } from "@/lib/studio-trial-service";
import { parseTrial } from "@/lib/studio-trial";

const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
const problem=(error:string,status=400)=>NextResponse.json({error},{headers,status});
export async function GET(request:Request) {
  if (!(await accountStatus()).authenticated) return problem("account",403);
  const query=new URL(request.url).searchParams;
  if (query.get("recent")==="1") return NextResponse.json({recent:recentStudioTrial()},{headers});
  const ticket=query.get("ticket");
  if (!ticket) {
    const q=(query.get("q") ?? "").trim().slice(0,120);
    const cards=await prisma.card.findMany({
      where:{images:{some:{}},...(q ? {OR:[{cardTitle:{contains:q}},{cardNumber:{contains:q}},{playerName:{contains:q}}]} : {})},
      orderBy:[{updatedAt:"desc"},{id:"asc"}],take:15,select:{id:true,cardTitle:true,playerName:true,cardNumber:true}
    });
    return NextResponse.json({cards},{headers});
  }
  const trial=readStudioTrial(ticket);
  if (!trial) return problem("expired",404);
  const image=query.get("image");
  if (image!==null) {
    const bytes=(image==="0" || image==="1") && trial.bytes[Number(image)];
    return bytes ? new Response(new Uint8Array(bytes),{headers:{...headers,"Content-Type":"image/jpeg"}}) : problem("expired",404);
  }
  return NextResponse.json(trial.view,{headers});
}
export async function POST(request:Request) {
  if (!(await accountStatus()).authenticated) return problem("account",403);
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json") return problem("invalid");
  const result = await readJsonObject(request, 8192);
  if (result.status !== 200) return problem("invalid", result.status);
  const { body } = result;
  if (body.action === "quote") {
    const data=parseTrial(body);
    if (!data) return problem("invalid");
    const offer=await quoteStudioTrial(data);
    return typeof offer==="string" ? problem(offer) : NextResponse.json(offer,{headers});
  }
  if (body.action!=="start" || typeof body.ticket!=="string" || body.acceptCost!==true) return problem("invalid");
  const run=startStudioTrial(body.ticket);
  if (!run) return problem("expired",409);
  after(run);
  return NextResponse.json({ok:true},{headers});
}
