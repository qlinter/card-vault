import { cardImageOrder } from "./card-image-order.ts";
import type { Prisma } from "@prisma/client";
import { publicShareFields } from "./share-theme-domain.ts";

const orderedImages = { orderBy: cardImageOrder, select: { id: true, path: true, rotation: true } } as const;

// The private picker needs search tags and visibility but only the front image.
export const shareCardCatalogSelect = {
  ...publicShareFields, visibility: true, tags: true, images: { ...orderedImages, take: 1 }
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
