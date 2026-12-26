import { toShareThemeCard } from "./share-theme-domain.ts";
import { parseSharePresentation, sanitizeSharePresentationCards, publicPresentation } from "./share-presentation.ts";
import { storedShareSections } from "./share-sections.ts";
import { normalizeShareTheme } from "./share-themes.ts";
import type { ExportCard, ExportCardInput, ExportImage, ShareCollectionWithItems } from "./share-export-types.ts";

export function toPublicExportCard({ item, href, images }: ExportCardInput): ExportCard {
  const { publicDescription, ...card } = toShareThemeCard(item.card);
  return { ...card, displayTitle: item.displayTitle || card.cardTitle, description: item.displayDescription || publicDescription || "", href, images };
}

export function previewImage(src: string, rotation: number): ExportImage {
  return { src, thumbnailSrc: src, width: 0, height: 0, rotation, sourceRotation: rotation };
}

export function previewCover(custom: string | null, cards: ExportCard[]) {
  const first = cards.find(card => card.images.length)?.images[0];
  return { coverImage: custom || first?.src || null, coverRotation: custom ? 0 : first?.rotation ?? 0 };
}

/** Project only public fields. Asset paths depend on the preview or export destination. */
export function publicationContent(share: ShareCollectionWithItems) {
  const { title, subtitle, description, themeNarrative, themeHighlights, groupNotes } = share;
  return {
    title, subtitle, description, themeNarrative, themeHighlights, groupNotes,
    theme: normalizeShareTheme(share.theme),
    presentation: publicPresentation(sanitizeSharePresentationCards(parseSharePresentation(share.presentationConfig), share.items.map(item => item.cardId))),
    sections: storedShareSections(share.sections, share.items)
  };
}
