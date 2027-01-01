import { PageBack, PageHeading } from "@/components/page-heading";
import { ShowcaseSourceSwitch } from "@/components/showcase-source-switch";
import { prefersStudioImages } from "@/lib/showcase-source-server";
import { UiText } from "@/components/ui-text";
import { exportShareCollectionAction } from "@/app/actions/shares";
import { reviewShareExport } from "@/lib/share-export-review";
import { formatBytes } from "@/lib/share-export-validation";
import { notFound } from "next/navigation";
import { toScalar } from "@/lib/query-params";

type ExportSharePageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function ExportSharePage({ params, searchParams }: ExportSharePageProps) {
  const { id } = await params;
  const query = await searchParams;
  const studio = await prefersStudioImages();
  const review = await reviewShareExport(id, studio);
  if (!review) notFound();
  const { collection: share, sources, privateCount, version } = review;
  const imageCount = sources.reduce((total, item) => total + item.count, 0);
  const multiple = sources.filter(item => !item.album && item.count > 1).length;

  const success = toScalar(query.success);
  const error = toScalar(query.error);
  const folderPath = toScalar(query.path);
  const zipPath = toScalar(query.zip);
  const reportPath = toScalar(query.report);
  const diffPath = toScalar(query.diff);
  const fileCount = Number.parseInt(toScalar(query.files) ?? "", 10);
  const totalBytes = Number.parseInt(toScalar(query.bytes) ?? "", 10);
  const warningCount = Number.parseInt(toScalar(query.warnings) ?? "", 10);
  const isFirstExport = toScalar(query.first) === "1";
  const addedCount = Number.parseInt(toScalar(query.added) ?? "", 10);
  const removedCount = Number.parseInt(toScalar(query.removed) ?? "", 10);
  const changedCount = Number.parseInt(toScalar(query.changed) ?? "", 10);

  return (
    <div className="page shares-page">
      <PageHeading title="导出分享集" subtitle={<>{share.title} · {share.items.length}<UiText text=" 张卡牌" /></>}
        actions={<>
          <PageBack href="/shares" label="返回分享集" />
          <ShowcaseSourceSwitch studio={studio} guest={false} />
          <a className="btn btn-secondary" href={`/shares/${share.id}/edit`}><UiText text="编辑" /></a>
          <a className="btn btn-secondary" href={`/shares/${share.id}/preview`}><UiText text="预览" /></a>
        </>} />

      <p className="muted export-privacy-note"><UiText text={"导出仅包含卡牌主体、卡牌和公开展示信息，不包含价格、成本、购买渠道、备注、AI Key 或本地数据库路径。"} /></p>
      {error ? <p className="note-error"><UiText text={error} /></p> : null}
      {success ? (
        <div className="panel export-result">
          <h2>{success === "drop" ? <UiText text={"Cloudflare Drop 临时发布包已生成"} /> : <UiText text={"静态分享包已生成"} />}</h2>
          <p><UiText text={"文件夹："} />{folderPath}</p>
          <p><UiText text={"压缩包："} />{zipPath}</p>
          <p><UiText text={"检查报告："} />{reportPath}</p>
          <p><UiText text="本机差异报告（请勿上传）" /> {diffPath}</p>
          {isFirstExport ? (
            <p><UiText text={"这是该模式的首次导出，已建立后续版本比较基准。"} /></p>
          ) : Number.isFinite(addedCount) && Number.isFinite(removedCount) && Number.isFinite(changedCount) ? (
            <p><UiText text={"相对上次同模式导出：新增 "} />{addedCount}<UiText text={" 张、移除 "} />{removedCount}<UiText text={" 张、修改 "} />{changedCount}<UiText text={" 张。"} /></p>
          ) : null}
          {Number.isFinite(fileCount) && Number.isFinite(totalBytes) ? (
            <p><UiText text={"发布前检查已通过："} />{fileCount}<UiText text={" 个文件，合计 "} />{formatBytes(totalBytes)}。</p>
          ) : null}
          {Number.isFinite(warningCount) && warningCount > 0 ? (
            <p className="note-error"><UiText text={"另有 "} />{warningCount}<UiText text={" 项非阻断提醒，请在上传前查看检查报告。"} /></p>
          ) : null}
          {success === "drop" ? (
            <p className="muted"><UiText text={"Cloudflare Drop 临时地址约一小时后失效；Card Vault 不记录发布 URL 或认领链接。"} /></p>
          ) : null}
          <p className="muted"><UiText text={"导出包使用相对路径，不包含价格、成本、购买渠道、备注、AI Key 或本地数据库路径。"} /></p>
        </div>
      ) : null}

      <section>
        <form action={exportShareCollectionAction.bind(null, share.id)} className="panel share-export-card" key={version}>
          <input type="hidden" name="editVersion" value={version} />
          <div>
            <h2><UiText text={"生成分享包"} /></h2>
            <p className="muted"><UiText text="将公开 {0} 张展示图，含卡牌编号和已填写的证书号。请预览核对照片和背面信息。" values={[imageCount]} /></p>
            {multiple > 0 && <p><UiText text="{0} 张卡将展示多张原照。" values={[multiple]} /></p>}
          </div>
          {privateCount > 0 && <div className="share-private-review">
            <p><UiText text="已选 {0} 张私密卡" values={[privateCount]} /></p>
            <ul>{share.items.map(({ card }, index) => sources[index].private &&
              <li key={card.id}>{card.playerName} · {card.cardTitle}</li>)}</ul>
            <label><input type="checkbox" name="includePrivate" value="yes" required /> <UiText text="我确认本次公开以上私密卡及其展示图" /></label>
          </div>}

          <fieldset className="share-export-options">
            <legend className="sr-only"><UiText text={"分享包类型"} /></legend>
            <label className="share-export-option">
              <input type="radio" name="exportMode" value="static" />
              <span>
                <strong><UiText text={"通用静态包"} /></strong>
                <small><UiText text={"用于本地浏览、发送、归档，也可以上传到任意静态托管服务。"} /></small>
              </span>
            </label>
            <label className="share-export-option">
              <input type="radio" name="exportMode" value="drop" defaultChecked />
              <span>
                <strong><UiText text={"Cloudflare Drop 临时预览包"} /></strong>
                <small><UiText text={"在相同网页基础上增加 noindex、安全响应头、404 页面和一小时临时发布说明。"} /></small>
              </span>
            </label>
          </fieldset>

          <button className="btn btn-primary" type="submit"><UiText text={"生成分享包"} /></button>
        </form>
      </section>
    </div>
  );
}
