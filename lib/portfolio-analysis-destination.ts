import "server-only";
import { createHash } from "node:crypto";
import { getAiSettings } from "./ai-settings";
import { aiProviderName } from "./ai-chat-client";

export function portfolioDestination(settings = getAiSettings()) {
  const name = aiProviderName(settings.provider, settings.provider === "custom" ? settings.name : undefined);
  let host = "";
  try { host = new URL(settings.endpoint).host; } catch { /* Validation runs on submit. */ }
  // Never include a credential or an endpoint path/query in the rendered UI.
  const version = createHash("sha256").update(JSON.stringify([name, settings.endpoint, settings.model])).digest("hex");
  return { label: host ? `${name} · ${host}` : name, version };
}
