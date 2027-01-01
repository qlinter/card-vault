import { ShowcaseSourceSwitch } from "@/components/showcase-source-switch";
import { prefersStudioImages } from "@/lib/showcase-source-server";
import { PageHeading, PageBack } from "@/components/page-heading";
import { UiText } from "@/components/ui-text";
import { updateShareCollectionAction } from "@/app/actions/shares";
import { ShareCollectionForm } from "@/components/share-collection-form";
import { notFound } from "next/navigation";
import { toScalar } from "@/lib/query-params";
import { resolveSuccessMessage, shareEditSuccessMessages } from "@/lib/feedback-messages";
import { loadShareCatalog } from "@/lib/share-catalog-service";

type EditSharePageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function EditSharePage({ params, searchParams }: EditSharePageProps) {
  const { id } = await params;
  const query = await searchParams;
  const studio = await prefersStudioImages();
  const { share, catalog } = await loadShareCatalog(id);

  if (!share) {
    notFound();
  }

  const success = resolveSuccessMessage(toScalar(query.success), shareEditSuccessMessages);
  const error = toScalar(query.error);

  return (
    <div className="page shares-page">
      <PageHeading title="编辑分享集" actions={<>
        <PageBack href="/shares" label="返回分享集" />
        <ShowcaseSourceSwitch studio={studio} guest={false} />
        <a className="btn btn-secondary" href={`/shares/${share.id}/preview`}><UiText text="预览" /></a>
        <a className="btn btn-secondary" href={`/shares/${share.id}/export`}><UiText text="导出" /></a>
      </>} />
      {success ? <p className="note-ok"><UiText text={success} /></p> : null}
      <ShareCollectionForm studio={studio} action={updateShareCollectionAction.bind(null, share.id)} catalog={catalog} share={share} error={error} />
    </div>
  );
}
