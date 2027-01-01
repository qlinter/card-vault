import Link from "next/link";
import { GroupPhotoEditor } from "@/components/group-photo-editor";
import { ShowcaseIcon } from "@/components/showcase-icon";
import { UiText } from "@/components/ui-text";
import { requireAccount } from "@/lib/account-server";
import { getStudioAiSettings } from "@/lib/ai-settings";
import { groupPhotoService } from "@/lib/group-photo-ai-server";
import { photoCatalog } from "@/lib/group-photo-catalog";
import { toScalar } from "@/lib/query-params";
import { buildShowcaseHref, parseShowcasePage } from "@/lib/showcase";

export default async function GroupPhotoPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAccount();
  const p = await searchParams;
  const query = { q: toScalar(p.q)?.trim(), group: toScalar(p.group)?.trim(), page: parseShowcasePage(toScalar(p.page)) };
  const catalog = await photoCatalog({ group: query.group, q:query.q });
  return <div className="page showcase-page showcase-backdrop group-photo-page">
    <header className="page-heading title-row">
      <h1 className="h1"><UiText text="导出合影" /></h1>
      <Link href={buildShowcaseHref(query)} className="showcase-tool showcase-return"><ShowcaseIcon name="previous" /><span><UiText text="返回展墙" /></span></Link>
    </header>
    <GroupPhotoEditor key={JSON.stringify([query.group, query.q, catalog.revision])} catalog={catalog} service={groupPhotoService(getStudioAiSettings())} />
  </div>;
}
