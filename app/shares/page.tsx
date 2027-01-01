import { PageHeading, PageBack } from "@/components/page-heading";
import { ShowcaseIcon } from "@/components/showcase-icon";
import { UiText } from "@/components/ui-text";
import Link from "next/link";
import { ShareDelete } from "@/components/share-delete";
import { shareEditVersion } from "@/lib/share-write-guards";
import { prisma } from "@/lib/prisma";
import { toScalar } from "@/lib/query-params";
import { resolveSuccessMessage, shareListSuccessMessages } from "@/lib/feedback-messages";
import { ShareSaveConfirmation } from "@/components/share-save-confirmation";

type SharesPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function SharesPage({ searchParams }: SharesPageProps) {
  const params = await searchParams;
  const shares = await prisma.shareCollection.findMany({
    include: { items: true, sections: true },
    orderBy: { updatedAt: "desc" }
  });
  const success = resolveSuccessMessage(toScalar(params.success), shareListSuccessMessages);
  const error = toScalar(params.error);

  return (
    <div className="page shares-page">
      {success && toScalar(params.savedDraft) && toScalar(params.submission) ? <ShareSaveConfirmation draftId={toScalar(params.savedDraft)!} token={toScalar(params.submission)!} /> : null}
      <PageHeading title="分享集" count={shares.length} actions={<>
        <PageBack href="/showcase" label="返回展墙" />
        <Link className="btn btn-primary" href="/shares/new"><ShowcaseIcon name="plus" /><UiText text="新建分享集" /></Link>
      </>} />

      {success ? <p className="note-ok"><UiText text={success} /></p> : null}
      {error ? <p className="note-error"><UiText text={error} /></p> : null}

      <section className="share-list">
        {shares.map((share) => (
          <article className="panel share-list-item" key={share.id}>
            <div>
              <h2>{share.title}</h2>
              {share.subtitle || share.description ? <p className="muted">{share.subtitle || share.description}</p> : null}
              <p className="muted">
                {share.items.length}<UiText text=" 张卡牌" />
              </p>
            </div>
            <div className="share-list-actions">
              <Link className="btn btn-secondary" href={`/shares/${share.id}/preview`}><UiText text={"预览"} /></Link>
              <Link className="btn btn-secondary" href={`/shares/${share.id}/edit`}><UiText text={"编辑"} /></Link>
              <Link className="btn btn-secondary" href={`/shares/${share.id}/export`}><UiText text={"导出"} /></Link>
              <ShareDelete id={share.id} title={share.title} count={share.items.length} version={shareEditVersion(share)} />
            </div>
          </article>
        ))}
      </section>

      {shares.length === 0 ? (
        <div className="panel workspace-empty">
          <p><UiText text={"还没有分享集。先新建一个主题展馆，手动挑选要展示的卡牌。"} /></p>
        </div>
      ) : null}
    </div>
  );
}
