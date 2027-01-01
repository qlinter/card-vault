export const maximumExportSelection = 10_000;

function validSelectionId(id: unknown): id is string {
  return typeof id === "string" && id.length <= 128 && id.trim().length > 0;
}

function distinctSelection(ids: string[]) {
  return [...new Set(ids)].slice(0, maximumExportSelection);
}

export function parseExportSelection(value: unknown): string[] | undefined {
  if (value === undefined || value === null) return undefined;
  const ids: unknown = typeof value === "string" ? JSON.parse(value) : value;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > maximumExportSelection || !ids.every(validSelectionId)) {
    throw new Error("请选择 1–10000 张有效卡牌。 / Select 1–10000 valid cards.");
  }
  return distinctSelection(ids);
}

export type CollectionExportState = { url: string; selected: string[]; publicOnly: boolean; format?: "csv" | "xlsx" };

export function restoreCollectionExport(value: unknown, url: string): CollectionExportState {
  const empty: CollectionExportState = { url, selected: [], publicOnly: false };
  if (!value || typeof value !== "object") return empty;
  const saved = (value as { cardVaultCollectionExport?: Partial<CollectionExportState> }).cardVaultCollectionExport;
  if (saved?.url !== url || !Array.isArray(saved.selected)) return empty;
  return {
    url, selected: distinctSelection(saved.selected.filter(validSelectionId)), publicOnly: saved.publicOnly === true,
    ...(saved.format === "csv" || saved.format === "xlsx" ? { format: saved.format } : {})
  };
}

export function saveCollectionExport(value: unknown, snapshot: CollectionExportState) {
  return { ...(value && typeof value === "object" ? value : {}), cardVaultCollectionExport: snapshot };
}
