import { parseSharePresentation } from "@/lib/share-presentation";
import { albumPreviewUrl } from "@/lib/studio-album";
import { loadSharePublication } from "@/lib/share-catalog-service";
import { UiText, UiElement } from "@/components/ui-text";
import { prefersStudioImages } from "@/lib/showcase-source-server";
import { showcasePhotos } from "@/lib/studio-images";
import { ShowcaseSourceSwitch } from "@/components/showcase-source-switch";
import Link from "next/link";
import { notFound } from "next/navigation";
import { mapCardAssets } from "@/lib/card-batches";
import { previewCover, previewImage, publicationContent, toPublicExportCard } from "@/lib/share-export-data";
import { renderPreviewDocument } from "@/lib/share-export-render";
import type { ExportData } from "@/lib/share-export-types";
import { sharePreviewSandboxPolicy } from "@/lib/share-preview-policy";
import { shareThemeBackgroundPath } from "@/lib/share-themes";

type PreviewSharePageProps = {
  params: Promise<{ id: string }>;
};

export default async function PreviewSharePage({ params }: PreviewSharePageProps) {
  const { id } = await params;
  const share = await loadSharePublication(id);

  if (!share) {
    notFound();
  }

  const studio = await prefersStudioImages();
  const albums=new Map(parseSharePresentation(share.presentationConfig).albums?.map(album=>[album.cardId,album]));
  const imagesByItem = await mapCardAssets(share.items, async ({ card }) => {
    const album=albums.get(card.id);
    return album ? [{path:albumPreviewUrl(album),rotation:0,id:card.id}] : showcasePhotos(card,studio);
  });
  const content = publicationContent(share);
  const customCover = share.coverImagePath?.startsWith("/share-covers/") ? share.coverImagePath : null;
  const customBackground = share.backgroundImagePath?.startsWith("/share-backgrounds/")
    ? share.backgroundImagePath
    : null;
  const cards = share.items.map((item, index) =>
    toPublicExportCard({
      item,
      href: `#card-${item.cardId}`,
      images: imagesByItem[index].map(image => ({...previewImage(image.path, image.rotation),album:albums.has(item.cardId)}))
    })
  );
  const data: ExportData = {
    ...content,
    ...previewCover(customCover, cards),
    backgroundImage: customBackground ?? shareThemeBackgroundPath(content.theme),
    generatedAt: new Date().toISOString(),
    mode: "static",
    cards
  };

  return (
    <div className="page share-unified-preview-page">
      <div className="title-row">
        <div>
          <h1 className="h1">{share.title}</h1>
        </div>
        <div className="title-actions">
          <ShowcaseSourceSwitch studio={studio} guest={false} />
          <Link className="btn btn-secondary" href="/shares"><UiText text={"返回分享"} /></Link>
          <Link className="btn btn-secondary" href={`/shares/${share.id}/edit`}><UiText text={"编辑"} /></Link>
          <Link className="btn btn-secondary" href={`/shares/${share.id}/export`}><UiText text={"导出"} /></Link>
        </div>
      </div>
      <div className="share-preview-frame-shell">
        <UiElement as="iframe" title="Gallery preview" uiMessages={{"title": {text:"{0} 展馆预览",values:[share.title],translateValues:[]}}}  srcDoc={renderPreviewDocument(data)} sandbox={sharePreviewSandboxPolicy} />
      </div>
    </div>
  );
}
