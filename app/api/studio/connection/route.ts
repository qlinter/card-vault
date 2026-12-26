import { aiServiceLimit } from "@/lib/ai-service-limit";
import { accountStatus } from "@/lib/account-server";
import { getStudioAiSettings } from "@/lib/ai-settings";
import { studioMiniMaxModels } from "@/lib/ai-settings-core";
import { extractModelIds, modelEntries, studioReaderModels } from "@/lib/ai-models";
import { fetchAi } from "@/lib/ai-fetch";

function fail(result: string, status = 502) {
  return Response.json({ result }, { status });
}

export async function POST(request: Request) {
  if (!(await accountStatus()).authenticated) return new Response(null, { status: 403 });
  const body = await request.json().catch(() => null);
  const { action, provider, source, key } = body ?? {};
  if ((action !== "test" && action !== "models") ||
      (provider !== "openai" && provider !== "minimax") ||
      (source !== provider && source !== "independent") ||
      (key !== undefined && (source !== "independent" || typeof key !== "string" || key.length > 8192))) {
    return fail("invalid", 400);
  }

  // Only accept an image credential. Hosts, shared credentials and proxy always
  // come from the desktop configuration, never from another section's draft.
  const { imageBase, apiKey, proxy } = getStudioAiSettings(provider === "minimax"
    ? { provider, minimaxKeySource: source, minimaxApiKey: key }
    : { provider, keySource: source, apiKey: key });
  if (!apiKey) return fail("key", 400);
  try {
    const reply = await fetchAi(imageBase + "/models", {
      method: "GET", cache: "no-store", redirect: "error",
      headers: { Authorization: "Bearer " + apiKey },
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(15000)])
    }, proxy);
    const payload = await reply.json().catch(()=>null);
    const limit = aiServiceLimit(payload,reply.status);
    if (limit) return fail(limit==="quota" ? "limit" : "access");
    if (!reply.ok || Number(payload?.base_resp?.status_code)) {
      return fail([404,405].includes(reply.status) ? "unsupported" : "network");
    }
    const entries = modelEntries(payload);
    if (!entries || payload?.error) return fail("invalid");
    if (action === "test") return Response.json({ result: "ready" });

    const ids = extractModelIds(entries);
    const models = provider === "minimax"
      ? studioMiniMaxModels.filter(model => ids.some(id => id.toLowerCase() === model.toLowerCase()))
      : ids.filter(id => /^(?:gpt-image-\d[\w.-]*|chatgpt-image-latest)$/.test(id));
    return Response.json({ result: "ready", models, readerModels: studioReaderModels(entries, provider) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return fail("network");
  }
}
