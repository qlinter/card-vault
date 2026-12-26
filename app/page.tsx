import { CollectionViewProvider } from "@/components/view-mode-toggle";
import { CountUnit, UiText } from "@/components/ui-text";
import { portfolioFilterFields } from "@/lib/portfolio-analysis-scope";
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
  const query = {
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
      <header className="collection-summary">
        <h1><UiText text="收藏" /><span>{totalCount} <CountUnit count={totalCount} unit="项" /></span></h1>
        {valuation !== null && (
          <div className="collection-value">
            <HomeValuation amount={valuation} />
            <small className="valuation-coverage"><UiText text="估值覆盖" /> {home.valuedCount}/{home.activeCount}</small>
          </div>
        )}
        <div className="collection-shortcuts"><a className="btn btn-secondary btn-quiet collection-scout-link" href="/collection?tab=wishlist"><UiText text="目标 & 寻卡" /></a></div>
      </header>

      {successMessage ? <p className="note-ok"><UiText text={successMessage} /></p> : null}
      {errorMessage ? <p className="note-error">{<UiText text={"操作失败："} />}<UiText text={errorMessage} /></p> : null}

      <FilterBar query={query} exportMode={exportMode} options={options} />

      <HomeCardGrid key={cardListReturnHref} cards={home.cards} totalCount={totalCount} historyKey={cardListReturnHref} exportMode={exportMode} query={query} />

      {totalCount === 0 ? (
        <div className="panel" style={{ marginTop: "1rem" }}>
          <p>{<UiText text={"没有找到符合条件的卡牌，试试放宽筛选条件或新增一张卡牌。"} />}</p>
        </div>
      ) : null}
    </div></CollectionViewProvider>
  );
}
