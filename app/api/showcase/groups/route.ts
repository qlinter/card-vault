import { accountStatus } from "@/lib/account-server";
import { parseShowcasePage } from "@/lib/showcase";
import { loadShowcaseGroups } from "@/lib/showcase-group-service";

export async function GET(request: Request) {
  const account = await accountStatus();
  if (!account.authenticated && !account.guest) return new Response(null, { status: 401 });
  const params = new URL(request.url).searchParams;
  const result = await loadShowcaseGroups({
    q: params.get("q")?.trim() || undefined,
    group: params.get("group")?.trim() || undefined
  }, account.guest === true, params.get("name") ?? "", parseShowcasePage(params.get("page") ?? undefined));
  return Response.json(result, { headers: { "Cache-Control": "private, no-store" } });
}
