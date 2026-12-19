import { studioFileIndex } from "@/lib/studio-images";
import { studioImageUrl } from "@/lib/showcase-source";
import { prefersStudioImages } from "@/lib/showcase-source-server";
import { ShowcaseSourceSwitch } from "./showcase-source-switch";
import type { ShareCollectionItem } from "@prisma/client";
import type { ShareCatalogCard } from "@/lib/share-card-catalog";
import { homeThumbnailPublicPath } from "@/lib/card-thumbnail-core.js";
import { SharePickerCard } from "@/components/share-card-picker";
import { ShareCollectionWizard } from "@/components/share-collection-wizard";
import { toShareThemeCard } from "@/lib/share-theme-domain";
import { normalizeShareTheme } from "@/lib/share-themes";
import { parseSharePresentation, sanitizeSharePresentationCards } from "@/lib/share-presentation";
import { storedShareSections } from "@/lib/share-sections";
import { scoutIdentity } from "@/lib/scout-identity";
import { shareEditVersion, type EditableShare } from "@/lib/share-write-guards";
import type { PersistentFormAction } from "./persistent-form";

type ShareCollectionFormProps = {
  action: PersistentFormAction;
  cards: ShareCatalogCard[];
  share?: EditableShare | null;
  error?: string;
};

function value(input: string | null | undefined, fallback = ""): string {
  return input ?? fallback;
}

function toPickerCard(studio: boolean, card: ShareCatalogCard, item?: ShareCollectionItem): SharePickerCard {
  return {
    ...toShareThemeCard(card),
    visibility: card.visibility,
    tags: card.tags,
    imagePath: studio ? studioImageUrl(card.id) : card.images[0]?.path ?? null,
    thumbnailPath: studio ? studioImageUrl(card.id, true) : card.images[0] ? homeThumbnailPublicPath(card.images[0].path) : null,
    imageRotation: studio ? 0 : card.images[0]?.rotation ?? 0,
    selected: Boolean(item),
    sortOrder: item?.sortOrder ?? 0,
    displayTitle: item?.displayTitle ?? "",
    displayDescription: item?.displayDescription ?? ""
  };
}

export async function ShareCollectionForm({ action, cards, share, error }: ShareCollectionFormProps) {
  const selected = new Map((share?.items ?? []).map(item => [item.cardId, item]));
  const studio = await prefersStudioImages();
  const files = studio ? await studioFileIndex() : null;
  const pickerCards = cards.map(card => toPickerCard(files?.ready(card) ?? false, card, selected.get(card.id)));
  const presentation = sanitizeSharePresentationCards(
    parseSharePresentation(share?.presentationConfig),
    share?.items.map((item) => item.cardId) ?? []
  );

  return (
    <><ShowcaseSourceSwitch studio={studio} guest={false} />
    <ShareCollectionWizard
      action={action}
      editVersion={share ? shareEditVersion(share) : ""}
      draftId={`${scoutIdentity()}:${share?.id ?? "new"}`}
      cards={pickerCards}
      initialValues={{
        title: value(share?.title, "我的球星卡展馆"),
        theme: normalizeShareTheme(share?.theme),
        subtitle: value(share?.subtitle),
        description: value(share?.description),
        themeNarrative: value(share?.themeNarrative),
        themeHighlights: value(share?.themeHighlights),
        groupNotes: value(share?.groupNotes),
        coverImagePath: value(share?.coverImagePath),
        backgroundImagePath: value(share?.backgroundImagePath),
        presentation,
        sections: share ? storedShareSections(share.sections, share.items) : []
      }}
      error={error}
    /></>
  );
}
