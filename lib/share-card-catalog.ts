import { cardImageOrder } from "./card-image-order.ts";
import type { Prisma } from "@prisma/client";
import type { ShareThemeCard } from "./share-theme-domain.ts";

const publicFields = {
  id: true, playerName: true, cardTitle: true, sport: true, team: true,
  year: true, brand: true, productLine: true, subsetName: true, parallel: true,
  cardNumber: true, serialNumber: true, serialRange: true, gradingCompany: true,
  grade: true, certNumber: true, publicDescription: true,
  isRookie: true, isAutograph: true, autoType: true,
  isPatch: true, patchType: true
} satisfies Record<keyof ShareThemeCard, true>;

const orderedImages = { orderBy: cardImageOrder, select: { id: true, path: true, rotation: true } } as const;

// The private picker needs search tags and visibility but only the front image.
export const shareCardCatalogSelect = {
  ...publicFields, visibility: true, tags: true, images: { ...orderedImages, take: 1 }
} satisfies Prisma.CardSelect;

// The saved preview and static export both need all images in display order.
export const sharePublicationInclude = {
  sections: { orderBy: { sortOrder: "asc" } },
  items: {
    orderBy: { sortOrder: "asc" },
    include: { card: { select: { ...publicFields, images: orderedImages } } }
  }
} satisfies Prisma.ShareCollectionInclude;

export type ShareCatalogCard = Prisma.CardGetPayload<{ select: typeof shareCardCatalogSelect }>;
