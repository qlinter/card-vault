import { cardImageOrder } from "./card-image-order.ts";
import type { Prisma } from "@prisma/client";
import { publicShareFields } from "./share-theme-domain.ts";

const orderedImages = { orderBy: cardImageOrder, select: { id: true, path: true, rotation: true } } as const;

// Evaluate the original substring search on the server. Tags never enter a card payload.
export const shareSearchSelect = {
  id: true, playerName: true, cardTitle: true, sport: true, team: true, year: true, brand: true,
  productLine: true, subsetName: true, parallel: true, cardNumber: true, serialNumber: true, serialRange: true,
  gradingCompany: true, grade: true, certNumber: true, tags: true
} satisfies Prisma.CardSelect;
type ShareSearchRow = Prisma.CardGetPayload<{ select: typeof shareSearchSelect }>;
const searchFields = (Object.keys(shareSearchSelect) as (keyof ShareSearchRow)[]).filter(key => key !== "id");
export function shareSearchText(row: ShareSearchRow) {
  return searchFields.map(key => row[key]).filter(Boolean).join(" ").toLowerCase();
}

export const shareCardCatalogSelect = {
  ...publicShareFields, visibility: true, images: { ...orderedImages, take: 1 }
} satisfies Prisma.CardSelect;

// The saved preview and static export both need all images in display order.
export const sharePublicationInclude = {
  sections: { orderBy: { sortOrder: "asc" } },
  items: {
    orderBy: { sortOrder: "asc" },
    include: { card: { select: { ...publicShareFields, images: orderedImages } } }
  }
} satisfies Prisma.ShareCollectionInclude;

export type ShareCatalogCard = Prisma.CardGetPayload<{ select: typeof shareCardCatalogSelect }>;
