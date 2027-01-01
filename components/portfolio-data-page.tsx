import Link from "next/link";
import { Suspense } from "react";
import { RefreshPageButton } from "@/components/page-recovery";
import { UiText } from "@/components/ui-text";
import { portfolioDestination } from "@/lib/portfolio-analysis-destination";
import { PortfolioAnalysisButton } from "@/components/portfolio-analysis";
import { PortfolioOverview } from "@/components/portfolio-overview";
import { PortfolioDataDetails } from "@/components/portfolio-data-details";
import { PortfolioStructureView } from "@/components/portfolio-structure-view";
import { PortfolioFinancialHistorySection, PortfolioActivityTrendSection } from "@/components/portfolio-center-trends";
import { PortfolioValuationChanges } from "@/components/portfolio-valuation-changes";
import { PortfolioDataTabs } from "@/components/portfolio-data-tabs";
import { PortfolioCriterion } from "@/components/portfolio-criterion";
import { HomeOverview } from "@/components/home-overview";
import { errorMessage } from "@/lib/feedback-messages";
import { buildPortfolioScope, normalizePortfolioFilterInput, type PortfolioFilterInput } from "@/lib/portfolio-analysis";
import { loadPortfolioData } from "@/lib/portfolio-data-service";
import { dataHref, dataTab } from "@/lib/portfolio-navigation";
import { normalizePortfolioWorkspaceState } from "@/lib/portfolio-workspace-state";
import { buildQueryHref, toScalar } from "@/lib/query-params";
import styles from "@/components/portfolio-data.module.css";

type State = Record<string, string | undefined>;
type Loaded = Awaited<ReturnType<typeof loadPortfolioData>>;

async function renderData(query: PortfolioFilterInput, state: State) {
  let loaded: Loaded | undefined, failure = "";
  try { loaded = await loadPortfolioData(query, state); } catch (error) { failure = errorMessage(error, "数据加载失败，请重试。"); }
  if (!loaded) return <section className={styles.panel}><p role="alert" className="note-error"><UiText text={failure} /></p><RefreshPageButton /></section>;
  const { result, workspace } = loaded;
  const tab = dataTab(state.tab), returnTo = dataHref(query, state);
  if (result.snapshot.cardCount === 0) return <section className={styles.panel}><h2><UiText text="还没有可汇总的收藏" /></h2><Link href={buildQueryHref("/cards/new", { returnTo })}><UiText text="新增卡牌" /></Link></section>;
  if (tab === "details") return <PortfolioDataDetails workspace={workspace} query={query} state={state} returnTo={returnTo} />;
  if (tab === "structure") return <PortfolioStructureView snapshot={result.snapshot} physical={workspace.physical} closed={workspace.closed} attributes={workspace.attributes} query={query} state={state} />;
  if (tab === "trends") return <div className={styles.stack} data-testid="data-trends">
    <PortfolioFinancialHistorySection points={result.financialHistory} currencies={[workspace.currency]} rangeValue={state.financialRange || state.range} />
    <PortfolioActivityTrendSection snapshot={result.snapshot} currencies={[workspace.currency]} asOfMonth={new Date().toISOString().slice(0, 7)} rangeValue={state.activityRange || state.range} />
    <PortfolioValuationChanges changes={result.valuationChanges} />
  </div>;
  const listState = { ...state, page: undefined, search: undefined, dimension: undefined, item: undefined, closed: undefined, issue: undefined, order: undefined };
  const qualityHref = dataHref(query, listState, { tab: "details", kind: "quality" });
  return <>
    <header className={styles.overviewHeading}><h2><UiText text="组合总览" /></h2><PortfolioAnalysisButton destination={portfolioDestination()} cardCount={result.snapshot.cardCount} query={query} scope={result.snapshot.scope} /></header>
    <PortfolioOverview result={result} workspace={workspace} returnTo={returnTo} detailsHref={dataHref(query, listState, { tab: "details", kind: "holdings" })} qualityHref={qualityHref} />
    <HomeOverview activity={loaded.activity} monthly={loaded.monthly} followupOpenCount={loaded.followupOpenCount} reviewHref={qualityHref} qualityCount={workspace.qualityCount} />
  </>;
}
// A cached response can finish in the first render. Avoid committing a transient
// loading panel, but still stream navigation and tabs on a long computation.
async function renderWorkspace(query: PortfolioFilterInput, state: State) {
  const body = renderData(query, state);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      body,
      new Promise<React.ReactNode>(resolve => {
        timer = setTimeout(() => resolve(
          <Suspense fallback={<div className={styles.panel} role="status"><UiText text="正在计算数据…" /></div>}>
            {body}
          </Suspense>
        ), 45);
      })
    ]);
  } finally { clearTimeout(timer); }
}

export default async function PortfolioPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = Object.fromEntries(Object.entries(await searchParams).map(([key, value]) => [key, toScalar(value)]));
  const query = normalizePortfolioFilterInput(params);
  const state = normalizePortfolioWorkspaceState(params);
  if (state.kind === "quality") for (const key of ["detailStatus", "issue", "search", "order", "page", "dimension", "item", "closed"]) delete state[key];
  state.tab = dataTab(state.tab);
  const scope = buildPortfolioScope(query);
  const workspace = await renderWorkspace(query, state);
  const homeHref = buildQueryHref("/", { ...query, sort: state.sort });
  return <div className={`page portfolio-page ${styles.stack}`}>
    {params.success ? <p role="status" className="note-ok"><UiText text={params.success} /></p> : null}
    {params.error ? <p role="alert" className="note-error"><UiText text={params.error} /></p> : null}
    <header className={`page-heading ${styles.toolbar}`}>
      <h1 className="h1"><UiText text="统计" /></h1>
      <p id="portfolio-current-title" className={styles.scopeStatus}><UiText text="当前范围" /> · <span><UiText text={scope.isFiltered ? "已筛选" : "全部收藏"} /></span></p>
      <div className={styles.pageActions}>
        <Link href={buildQueryHref("/portfolio/recap", query)} className="btn btn-secondary btn-compact"><UiText text="收藏回顾" /></Link>
        <Link href={homeHref} className="btn btn-secondary btn-compact"><UiText text={scope.isFiltered ? "返回筛选结果" : "查看卡牌"} /></Link>
      </div>
      {scope.criteria.length ? <div className={styles.scope}>{scope.criteria.map(item => <Link key={item.field} href={dataHref({ ...query, [item.field]: undefined }, state, { page: undefined })}><PortfolioCriterion item={item} /> ×</Link>)}<Link href="/portfolio"><UiText text="清空条件" /></Link></div> : null}
    </header>
    <div className={styles.navigation}><PortfolioDataTabs query={query} state={state} /></div>
    {workspace}
  </div>;
}
