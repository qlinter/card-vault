import { PageHeading } from "@/components/page-heading";
import { ShowcaseIcon } from "@/components/showcase-icon";
import { CollectionViewProvider } from "@/components/view-mode-toggle";
import { CountUnit, UiText } from "@/components/ui-text";
import { portfolioFilterFields } from "@/lib/portfolio-analysis-scope";
import { HomeFilters } from "@/components/clear-home-filters";
import { FilterBar } from "@/components/filter-bar";
import { HomeCardGrid } from "@/components/home-card-grid";
import { HomeValuation } from "@/components/home-valuation";
import { formatMinorMoneyGrouped } from "@/lib/financial-history";
import { buildQueryHref, toScalar } from "@/lib/query-params";
import { commonSuccessMessages, resolveSuccessMessage } from "@/lib/feedback-messages";

import { loadHomeData, loadHomeOptions } from "@/lib/home-data";

type HomeProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function Home({ searchParams }: HomeProps) {
  const params = await searchParams;
  const query: Record<string, string | undefined> = {
    ...Object.fromEntries(portfolioFilterFields.map(field => [field, toScalar(params[field])])),
    sort: toScalar(params.sort)
  };

  const [home, options] = await Promise.all([loadHomeData(query), loadHomeOptions()]);
  const totalCount = home.totalCount;
  const valuation = home.totalValue === null ? null : formatMinorMoneyGrouped(BigInt(home.totalValue), home.currency);
  const successMessage = resolveSuccessMessage(toScalar(params.success), commonSuccessMessages, { passthroughUnknown: true });
  const errorMessage = toScalar(params.error);
  const exportMode = toScalar(params.export) === "1";
  const cardListReturnHref = buildQueryHref("/", { ...query, export: exportMode ? "1" : undefined });

  return (
    <CollectionViewProvider scope="home"><div className="page home-page">
      <PageHeading className="collection-summary" title="收藏"
        count={<>{totalCount} <CountUnit count={totalCount} unit="项" /></>}
        meta={valuation !== null && <div className="collection-value">
          <HomeValuation amount={valuation} />
          <small className="valuation-coverage"><UiText text="估值覆盖" /> {home.valuedCount}/{home.activeCount}</small>
        </div>}
        actions={<>
          <div className="collection-shortcuts"><a className="btn btn-secondary collection-scout-link" href="/collection?tab=wishlist"><UiText text="目标 & 寻卡" /></a></div>
          <a href="/cards/new" className="btn btn-primary filter-add-card">
            <ShowcaseIcon name="plus" /><UiText text="新增卡牌" />
          </a>
        </>}
      />

      {successMessage ? <p className="note-ok"><UiText text={successMessage} /></p> : null}
      {errorMessage ? <p className="note-error">{<UiText text={"操作失败："} />}<UiText text={errorMessage} /></p> : null}

      <HomeFilters query={query} exportMode={exportMode}>
        <FilterBar query={query} exportMode={exportMode} options={options} />
        <HomeCardGrid key={cardListReturnHref} cards={home.cards} totalCount={totalCount} historyKey={cardListReturnHref} exportMode={exportMode} query={query} />
      </HomeFilters>

      {totalCount === 0 ? (
        <div className="panel workspace-empty">
          <ShowcaseIcon name="search" />
          <p><UiText text={portfolioFilterFields.some(field => query[field]?.trim()) ? "没有匹配的卡牌，请试试其他筛选条件。" : "点击「新增卡牌」，开始记录你的收藏。"} /></p>
        </div>
      ) : null}
    </div></CollectionViewProvider>
  );
}
