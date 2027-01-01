import "server-only";
import type { Prisma, ShareCollectionItem } from "@prisma/client";
import { dataRevision, prisma } from "./prisma";
import { mapCardAssets, orderedCards } from "./card-batches";
import type { ShareCollectionWithItems } from "./share-export-types";
import { shareCardCatalogSelect, sharePublicationInclude, shareSearchSelect, shareSearchText, type ShareCatalogCard } from "./share-card-catalog";
import { groupCounts, sportName, type ShareCatalog, type SharePickerCard } from "./share-picker";
import { toShareThemeCard } from "./share-theme-domain";
import { showcaseOrderBy } from "./showcase";
import { homeThumbnailPublicPath } from "./card-thumbnail-core.js";
import { studioFile } from "./studio-images";
import { inspectStudioImage, knownDamage } from "./studio-integrity.js";
import { createRevisionCache } from "./revision-cache";
import { scoutIdentity } from "./scout-identity";
import { resolveDataDir } from "./storage-paths";

// Check only the accepted files for the requested cards. Do not scan the whole studio directory.
async function pickerCards(cards: ShareCatalogCard[], items: ShareCollectionItem[] = []): Promise<SharePickerCard[]> {
  if (!cards.length) return [];
  const damage = await knownDamage(resolveDataDir());
  const saved = new Map(items.map(item => [item.cardId, item]));
  return mapCardAssets(cards, async card => {
    const item = saved.get(card.id);
    const file = studioFile(card);
    const front = card.images[0];
    return {
      ...toShareThemeCard(card),
      visibility: card.visibility,
      imagePath: front?.path ?? null,
      thumbnailPath: front ? homeThumbnailPublicPath(front.path) : null,
      imageRotation: front?.rotation ?? 0,
      hasStudio: Boolean(file && (await inspectStudioImage(file, "quick", damage))?.valid),
      sortOrder: item?.sortOrder ?? 0,
      displayTitle: item?.displayTitle ?? "",
      displayDescription: item?.displayDescription ?? ""
    };
  });
}

// The initial page needs sport totals and the cards already in this share, even for
// a selection larger than SQLite's parameter limit. All belong to one revision.
export async function loadShareCatalog(id?: string) {
  const { share, rows, counts, revision } = await prisma.$transaction(async tx => {
    const share = id === undefined ? null : await tx.shareCollection.findUnique({
      where: { id },
      include: { sections: { orderBy: { sortOrder: "asc" } }, items: { orderBy: { sortOrder: "asc" } } }
    });
    const counts = await tx.card.groupBy({ by: ["sport"], _count: { _all: true } });
    const rows = await orderedCards(share?.items.map(item => item.cardId) ?? [], batch =>
      tx.card.findMany({ select: shareCardCatalogSelect, where: { id: { in: batch } } })
    );
    return { share, rows, counts, revision: (await dataRevision(tx)).toString() };
  }, { timeout: 30_000 });
  const catalog: ShareCatalog = { groups: groupCounts(counts), revision, selected: await pickerCards(rows, share?.items) };
  return { share, catalog };
}

type SearchItem = { id: string; sport: string; text: string };
const searchIndex = createRevisionCache<SearchItem[]>({ maxEntries: 1, maxBytes: 16 * 1024 * 1024 });

// Only build the text index when someone searches. It stays in the owner's local
// server process, is bounded, and can only be reused for the same collection revision.
async function shareMatches(tx: Prisma.TransactionClient, revision: string, query: string) {
  if (!query) {
    const cards = await tx.card.findMany({ select: { id: true, playerName: true, sport: true }, orderBy: showcaseOrderBy });
    return cards.sort((a, b) => a.playerName.localeCompare(b.playerName));
  }
  const index = await searchIndex.get(scoutIdentity(), revision, async () => {
    const createdAt = Date.now();
    const cards = await tx.card.findMany({ select: shareSearchSelect, orderBy: showcaseOrderBy });
    cards.sort((a, b) => a.playerName.localeCompare(b.playerName));
    let weight = 0;
    const value = cards.map(card => {
      const text = shareSearchText(card);
      weight += (text.length + card.id.length + card.sport.length) * 2 + 128;
      return { id: card.id, sport: card.sport, text };
    });
    return { value, weight, createdAt, expiresAt: createdAt + 60_000 };
  });
  return index.filter(item => item.text.includes(query));
}

async function shareDirectory(tx: Prisma.TransactionClient, revision: string, input: string) {
  const rows = await shareMatches(tx, revision, input.trim().toLowerCase());
  const groups = new Map<string, string[]>();
  for (const row of rows) {
    const sport = sportName(row.sport);
    const ids = groups.get(sport);
    if (ids) ids.push(row.id);
    else groups.set(sport, [row.id]);
  }
  return Array.from(groups, ([sport, ids]) => ({ sport, ids }));
}

export async function readShareBatch(expected: string, input: string | string[]) {
  const result = await prisma.$transaction(async tx => {
    if ((await dataRevision(tx)).toString() !== expected) return null;
    if (typeof input === "string") return { groups: await shareDirectory(tx, expected, input) };
    const rows = await tx.card.findMany({ select: shareCardCatalogSelect, where: { id: { in: input } } });
    if (rows.length !== input.length) return null;
    const byId = new Map(rows.map(card => [card.id, card]));
    return { rows: input.map(id => byId.get(id)!) };
  }, { timeout: 30_000 });
  if (!result) return null;
  return result.rows ? pickerCards(result.rows) : result.groups;
}

// The nested card → images query otherwise binds every selected ID at once.
export async function loadSharePublication(id: string): Promise<ShareCollectionWithItems | null> {
  return (await readPublication(id, false))?.collection ?? null;
}

// Keep the private selection in the same snapshot as the public fields. Never
// join visibility into a card passed to a public renderer.
export function readPublication(id: string, review: boolean) {
  return prisma.$transaction(async tx => {
    const { sections, items: { orderBy, include } } = sharePublicationInclude;
    const share = await tx.shareCollection.findUnique({ where: { id }, include: { sections, items: { orderBy } } });
    if (!share) return null;
    const cards = await orderedCards(share.items.map(item => item.cardId), batch =>
      tx.card.findMany({ select: include.card.select, where: { id: { in: batch } } })
    );
    const privateIds = new Set(review ? (await tx.shareCollectionItem.findMany({
      where: { shareCollectionId: id, card: { visibility: "private" } }, select: { cardId: true }
    })).map(item => item.cardId) : []);
    const collection = { ...share, items: share.items.map((item, index) => ({ ...item, card: cards[index] })) };
    return { collection, privateIds };
  }, { timeout: 30_000 });
}
