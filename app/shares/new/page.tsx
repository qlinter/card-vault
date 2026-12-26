import { UiText } from "@/components/ui-text";
import { createShareCollectionAction } from "@/app/actions/shares";
import { ShareCollectionForm } from "@/components/share-collection-form";
import { toScalar } from "@/lib/query-params";
import { loadShareCatalog } from "@/lib/share-catalog-service";

type NewSharePageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function NewSharePage({ searchParams }: NewSharePageProps) {
  const params = await searchParams;
  const { catalog } = await loadShareCatalog();

  return (
    <div className="page shares-page share-create-page">
      <div className="title-row">
        <div>
          <h1 className="h1"><UiText text={"新建分享集"} /></h1>
        </div>
      </div>
      <ShareCollectionForm action={createShareCollectionAction} catalog={catalog} error={toScalar(params.error)} />
    </div>
  );
}
