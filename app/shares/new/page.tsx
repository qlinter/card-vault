import { ShowcaseSourceSwitch } from "@/components/showcase-source-switch";
import { prefersStudioImages } from "@/lib/showcase-source-server";
import { PageHeading, PageBack } from "@/components/page-heading";
import { createShareCollectionAction } from "@/app/actions/shares";
import { ShareCollectionForm } from "@/components/share-collection-form";
import { toScalar } from "@/lib/query-params";
import { loadShareCatalog } from "@/lib/share-catalog-service";

type NewSharePageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function NewSharePage({ searchParams }: NewSharePageProps) {
  const params = await searchParams;
  const studio = await prefersStudioImages();
  const { catalog } = await loadShareCatalog();

  return (
    <div className="page shares-page share-create-page">
      <PageHeading title="新建分享集" actions={<><PageBack href="/shares" label="返回分享集" /><ShowcaseSourceSwitch studio={studio} guest={false} /></>} />
      <ShareCollectionForm studio={studio} action={createShareCollectionAction} catalog={catalog} error={toScalar(params.error)} />
    </div>
  );
}
