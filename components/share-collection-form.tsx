import type { ShareCatalog } from "@/lib/share-picker";
import { ShareCollectionWizard } from "@/components/share-collection-wizard";
import { normalizeShareTheme } from "@/lib/share-themes";
import { parseSharePresentation, sanitizeSharePresentationCards } from "@/lib/share-presentation";
import { storedShareSections } from "@/lib/share-sections";
import { scoutIdentity } from "@/lib/scout-identity";
import { shareEditVersion, type EditableShare } from "@/lib/share-write-guards";
import type { PersistentFormAction } from "./persistent-form";

type ShareCollectionFormProps = {
  action: PersistentFormAction;
  catalog: ShareCatalog;
  studio: boolean;
  share?: EditableShare | null;
  error?: string;
};

function value(input: string | null | undefined, fallback = ""): string {
  return input ?? fallback;
}

export function ShareCollectionForm({ action, catalog, share, error, studio }: ShareCollectionFormProps) {
  const presentation = sanitizeSharePresentationCards(
    parseSharePresentation(share?.presentationConfig),
    share?.items.map((item) => item.cardId) ?? []
  );

  return (
    <ShareCollectionWizard
      action={action}
      editVersion={share ? shareEditVersion(share) : ""}
      draftId={`${scoutIdentity()}:${share?.id ?? "new"}`}
      catalog={catalog}
      studio={studio}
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
    />
  );
}
