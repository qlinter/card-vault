// Providers expose either the OpenAI data array or the Azure-style value array.
export function modelEntries(payload: unknown): unknown[] | null {
  if (!payload || typeof payload !== "object") return null;
  const { data, value } = payload as {data?: unknown; value?: unknown};
  return Array.isArray(data) ? data : Array.isArray(value) ? value : null;
}

export function extractModelIds(entries: unknown[]) {
  const ids = new Set<string>();
  for (const entry of entries) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    const model = row.id || row.model || row.name;
    if (typeof model === "string" && model.trim()) ids.add(model.trim());
  }
  return [...ids].sort((a,b) => a.localeCompare(b));
}

// A list request never sends a photo. Some providers expose image input
// metadata, while others return only model IDs. Keep manual IDs available.
export function studioReaderModels(entries: unknown[], provider: "openai" | "minimax") {
  const candidates = entries.filter(entry => {
    if (!entry || typeof entry !== "object") return false;
    const row = entry as Record<string, unknown>;
    const id = row.id || row.model || row.name;
    if (typeof id !== "string" || !/^[\w.-]{1,128}$/.test(id.trim())) return false;
    const name = id.trim();
    if (/(?:^|[-_.])(?:image|dall-e|embedding|audio|tts|moderation|realtime|transcribe|whisper|sora|video|codex)(?:$|[-_.])/i.test(name)) return false;
    const modes = row.input_modalities ?? (row.architecture as {input_modalities?: unknown})?.input_modalities;
    if (Array.isArray(modes)) return modes.includes("image");
    return provider === "minimax" ? /^minimax-(?:vl|m\d)(?:[\w.-]*)$/i.test(name)
      : /^(?:gpt-(?:4o|4\.\d+|4-vision|[5-9])|chatgpt-4o|o[134])(?:[.-][\w.-]+)?$/i.test(name);
  });
  return extractModelIds(candidates);
}
