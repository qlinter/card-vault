import { accountStatus } from "@/lib/account-server";
import { isCardIdBatch, readJsonObject } from "@/lib/request-body";
import { readShareBatch } from "@/lib/share-catalog-service";
import { sharePickerBatchSize, sharePickerSearchLimit } from "@/lib/share-picker";

export async function POST(request: Request) {
  if (!(await accountStatus()).authenticated) return new Response(null, { status: 403 });
  const result = await readJsonObject(request, 64 * 1024);
  if (result.status !== 200) return new Response(null, { status: result.status });
  const { input, revision } = result.body;
  const valid = (typeof input === "string" && input.length <= sharePickerSearchLimit)
    || isCardIdBatch(input, sharePickerBatchSize, 256);
  if (!valid || typeof revision !== "string") return new Response(null, { status: 400 });
  const batch = await readShareBatch(revision, input);
  if (!batch) return new Response(null, { status: 409 });
  return Response.json(batch, { headers: { "Cache-Control": "no-store, private" } });
}
