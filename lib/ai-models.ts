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
