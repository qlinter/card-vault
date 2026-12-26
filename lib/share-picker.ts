import type { ShareThemeCard } from "./share-theme-domain.ts";
import { studioImageUrl } from "./showcase-source.ts";

export const sharePickerBatchSize = 48;
export const sharePickerSearchLimit = 500;

export type SharePickerCard = ShareThemeCard & {
  visibility: string;
  imagePath: string | null;
  thumbnailPath: string | null;
  imageRotation: number;
  hasStudio: boolean;
  sortOrder: number;
  displayTitle: string;
  displayDescription: string;
};

export type ShareCardDraft = {
  sortOrder: string;
  displayTitle: string;
  displayDescription: string;
};

export function shareCardDraft(card: SharePickerCard): ShareCardDraft {
  return { sortOrder: String(card.sortOrder), displayTitle: card.displayTitle, displayDescription: card.displayDescription };
}

export type ShareGroupCount = { sport: string; count: number };
export type ShareGroupIds = { sport: string; ids: string[] };
export type ShareCatalog = { groups: ShareGroupCount[]; selected: SharePickerCard[]; revision: string };

export function sportName(sport: string) {
  return sport.trim() || "未分类";
}

export function shareImageSource(card: SharePickerCard, studio: boolean): SharePickerCard {
  return studio && card.hasStudio ? { ...card, imagePath: studioImageUrl(card.id), thumbnailPath: studioImageUrl(card.id, true), imageRotation: 0 } : card;
}

export function groupCounts(rows: { sport: string; _count: { _all: number } }[]): ShareGroupCount[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const sport = sportName(row.sport);
    counts.set(sport, (counts.get(sport) ?? 0) + row._count._all);
  }
  return [...counts].map(([sport, count]) => ({ sport, count })).sort((a, b) => a.sport.localeCompare(b.sport));
}

// The query returns IDs only. Keep the saved selection at the front of its sport
// without changing the order of the remaining matches or the editor's live selection.
export function prioritizeSavedCards(groups: ShareGroupIds[], selected: SharePickerCard[]) {
  if (!selected.length) return groups;
  const order = new Map(selected.map(({ id }, index) => [id, index]));
  return groups.map(({ sport, ids }) => {
    const saved: string[] = [], others: string[] = [];
    for (const id of ids) (order.has(id) ? saved : others).push(id);
    saved.sort((a, b) => order.get(a)! - order.get(b)!);
    return { sport, ids: saved.concat(others) };
  });
}
