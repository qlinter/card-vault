import { isCardIdBatch, isJsonObject, readJsonObject } from "@/lib/request-body";
import { accountStatus } from "@/lib/account-server";
import { photoBatchSize } from "@/lib/group-photo-parameters";
import { readPhotoBatch } from "@/lib/group-photo-catalog";

function validFilter(value: unknown): value is string | undefined {
  return value === undefined || (typeof value === "string" && value.length <= 10000);
}

export async function POST(request: Request) {
  if (!(await accountStatus()).authenticated) return new Response(null, { status: 403 });
  const result = await readJsonObject(request, 64 * 1024);
  if (result.status !== 200) return new Response(null, { status: result.status });
  const { input, revision, scope } = result.body;
  const valid = (typeof input === "string" && input.length <= 500 && input.trim().length > 0)
    || isCardIdBatch(input, photoBatchSize, 128);
  if (!valid || typeof revision !== "string" || !isJsonObject(scope) || !validFilter(scope.q) || !validFilter(scope.group)) {
    return new Response(null, { status: 400 });
  }
  const batch = await readPhotoBatch(revision, { q: scope.q, group: scope.group }, input);
  if (!batch || (Array.isArray(input) && input.length !== batch.length)) return new Response(null, { status: 409 });
  return Response.json(batch, { headers: { "Cache-Control": "no-store" } });
}
