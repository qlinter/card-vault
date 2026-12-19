import "server-only";
import { prisma } from "./prisma";
import { orderedCards } from "./card-batches";
import type { ShareCollectionWithItems } from "./share-export-types";
import { shareCardCatalogSelect, sharePublicationInclude } from "./share-card-catalog";
import { showcaseOrderBy } from "./showcase";

export function loadShareCatalog() {
  return prisma.$transaction(async tx => {
    const ids = await tx.card.findMany({ select: { id: true }, orderBy: showcaseOrderBy });
    return orderedCards(ids.map(row => row.id), batch =>
      tx.card.findMany({ select: shareCardCatalogSelect, where: { id: { in: batch } } })
    );
  }, { timeout: 30_000 });
}

// The nested card → images query otherwise binds every selected ID at once.
export function loadSharePublication(id: string): Promise<ShareCollectionWithItems | null> {
  return prisma.$transaction(async tx => {
    const { sections, items: { orderBy, include } } = sharePublicationInclude;
    const share = await tx.shareCollection.findUnique({ where: { id }, include: { sections, items: { orderBy } } });
    if (!share) return null;
    const cards = await orderedCards(share.items.map(item => item.cardId), batch =>
      tx.card.findMany({ select: include.card.select, where: { id: { in: batch } } })
    );
    return { ...share, items: share.items.map((item, index) => ({ ...item, card: cards[index] })) };
  }, { timeout: 30_000 });
}
