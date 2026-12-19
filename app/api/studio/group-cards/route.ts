import { readRequestText, RequestTooLargeError } from "@/lib/request-body";
import { accountStatus } from "@/lib/account-server";
import { photoBatchSize } from "@/lib/group-photo-parameters";
import { readPhotoBatch } from "@/lib/group-photo-catalog";

export async function POST(request: Request) {
  if (!(await accountStatus()).authenticated) return new Response(null, { status: 403 });
  let body;
  try { body = JSON.parse(await readRequestText(request, 65536)); }
  catch (error) { return new Response(null, { status: error instanceof RequestTooLargeError ? 413 : 400 }); }
  const scope = body?.scope;
  const input: unknown = body?.input;
  const valid = Array.isArray(input) ? input.length > 0 && input.length <= photoBatchSize &&
    input.every(id => typeof id==="string" && id && id.length<=128) && new Set(input).size===input.length
    : typeof input==="string" && input.trim().length > 0 && input.length<=500;
  if (!valid || typeof body?.revision !== "string" || !scope || typeof scope !== "object" || Array.isArray(scope) ||
      ![scope.q, scope.group].every(v => v === undefined || typeof v==="string" && v.length<=10000)) {
    return new Response(null, { status:400 });
  }
  const batch = await readPhotoBatch(body.revision, { q:scope.q, group:scope.group }, body.input);
  if (!batch || Array.isArray(input) && input.length !== batch.length) return new Response(null,{status:409});
  return Response.json(batch, {headers:{"Cache-Control":"no-store"}});
}
