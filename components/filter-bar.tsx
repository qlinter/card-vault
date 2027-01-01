"use client";

import { DisclosureIcon } from "./disclosure-icon";
import { ClearHomeFilters, useHomeFilters } from "./clear-home-filters";
import { CollectionViewToggle } from "./view-mode-toggle";
import { cardCollectionStatuses, collectionStatusText } from "@/lib/card-domain";
import { UiText, UiElement } from "@/components/ui-text";
import type { loadHomeOptions } from "@/lib/home-data";
import { buildPortfolioScope, portfolioFilterFields, portfolioFilterDefinitions } from "@/lib/portfolio-analysis-scope";
import { buildQueryHref } from "@/lib/query-params";
import { PortfolioCriterion } from "./portfolio-criterion";
type FilterBarProps = {
  query: Record<string, string | undefined>;
  exportMode?: boolean;
  options: Awaited<ReturnType<typeof loadHomeOptions>>;
};

const advancedFilterFields = portfolioFilterFields.filter(field => field !== "q" && field !== "collectionStatus");

export function FilterBar({ query, exportMode = false, options }: FilterBarProps) {
  const { bind, change, events, pending } = useHomeFilters();
  const advancedOpen = advancedFilterFields.some(field => query[field]?.trim());
  const portfolioScope = buildPortfolioScope(query);
  function optionFilter(field: keyof typeof options) {
    return (
      <UiElement as="select" name={field} uiAttributes={["aria-label"]} aria-label={portfolioFilterDefinitions[field]} {...bind(field)}>
        <option value=""><UiText text={portfolioFilterDefinitions[field]} /></option>
        {options[field].map(value => <option key={value} value={value}>{value}</option>)}
      </UiElement>
    );
  }
  function flagFilter(field: "isSerialNumbered" | "isJerseyMatch" | "isOneOfOne" | "isRookie" | "isAutograph" | "isPatch" | "isGraded") {
    return (
      <UiElement as="select" name={field} uiAttributes={["aria-label"]} aria-label={portfolioFilterDefinitions[field]} {...bind(field)}>
        <option value=""><UiText text={portfolioFilterDefinitions[field]} /></option>
        <option value="true">{field === "isJerseyMatch" ? <UiText text="同背" /> : <><UiText text={portfolioFilterDefinitions[field]} /> · <UiText text="是" /></>}</option>
        <option value="false">{field === "isJerseyMatch" ? <UiText text="非同背" /> : <><UiText text={portfolioFilterDefinitions[field]} /> · <UiText text="否" /></>}</option>
      </UiElement>
    );
  }
  const portfolioHref = buildQueryHref("/portfolio", {
    ...Object.fromEntries(portfolioScope.criteria.map(({ field }) => [field, query[field]])),
    sort: query.sort
  });

  return (
    <form className="panel home-filter-form" method="get" aria-busy={pending} {...events}>
      {exportMode ? <input type="hidden" name="export" value="1" /> : null}
      <div className="filters">
        <UiElement as="input" uiAttributes={["placeholder", "aria-label"]}
          aria-label="搜索收藏"
          name="q"
          placeholder="搜索收藏"
          type="search" maxLength={160} {...bind("q")}
        />

          <UiElement as="select" uiAttributes={["aria-label"]} aria-label="收藏状态" name="collectionStatus" {...bind("collectionStatus")}>
            <option value=""><UiText text="收藏状态" /></option>
            {cardCollectionStatuses.map(status => <option key={status} value={status}><UiText text={collectionStatusText(status)} /></option>)}
          </UiElement>

        <UiElement as="select" uiAttributes={["aria-label"]} aria-label="排序" name="sort" {...bind("sort")}>
          <option value="" disabled hidden><UiText text={"排序"} /></option>
          <option value="newest"><UiText text="最新录入" /></option>
          <option value="yearAsc"><UiText text="年份升序" /></option>
          <option value="yearDesc"><UiText text="年份降序" /></option>
          <option value="costCnyAsc"><UiText text="成本升序" /></option>
          <option value="costCnyDesc"><UiText text="成本降序" /></option>
          <option value="valueCnyAsc"><UiText text="估值升序" /></option>
          <option value="valueCnyDesc"><UiText text="估值降序" /></option>
        </UiElement>
      </div>

      <details className="filter-details" open={advancedOpen}>
        <UiElement as="summary" uiAttributes={["aria-label", "title"]} aria-label="更多筛选" title="更多筛选"><UiText text="更多筛选" /><DisclosureIcon expanded={false} /></UiElement>
        <div className="filters filter-details-grid">
          {optionFilter("sport")}
          {optionFilter("team")}
          {optionFilter("year")}
          {optionFilter("productLine")}
          {optionFilter("brand")}
          {optionFilter("subsetName")}
          {optionFilter("parallel")}
          <UiElement as="input" uiAttributes={["placeholder", "aria-label"]} maxLength={160} name="cardNumber" aria-label="卡号" placeholder="卡号" {...bind("cardNumber")} />
          {flagFilter("isSerialNumbered")}
          {flagFilter("isJerseyMatch")}
          {flagFilter("isOneOfOne")}
          {flagFilter("isRookie")}
          {flagFilter("isAutograph")}
          {optionFilter("autoType")}
          {flagFilter("isPatch")}
          {optionFilter("patchType")}
          {flagFilter("isGraded")}
          {optionFilter("gradingCompany")}
          {optionFilter("grade")}
          <UiElement as="input" uiAttributes={["placeholder", "aria-label"]} maxLength={160} name="certNumber" aria-label="证书号" placeholder="证书号" {...bind("certNumber")} />

          <UiElement as="select" uiAttributes={["aria-label"]} aria-label="公开状态" name="visibility" {...bind("visibility")}>
            <option value=""><UiText text="公开状态" /></option>
            <option value="private"><UiText text="私密" /></option>
            <option value="public"><UiText text="公开" /></option>
            <option value="linkOnly"><UiText text="仅链接可见" /></option>
          </UiElement>
        </div>
      </details>

      {portfolioScope.isFiltered || query.sort ? <div className="collection-filter-chips">{portfolioScope.criteria.map(item => <a key={item.field} onClick={event => {
        if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
        event.preventDefault();
        change(item.field, "", true);
      }} href={buildQueryHref("/", { ...query, [item.field]: undefined, export: exportMode ? "1" : undefined })}><PortfolioCriterion item={item} /> ×</a>)}
        <a href={portfolioHref} inert={pending} className="scope-navigation-link filter-portfolio-link">
          <UiText text={portfolioScope.isFiltered ? "查看筛选组合统计" : "查看组合统计"} />
        </a>
      </div> : null}

      <div className="filter-actions" data-testid="home-filter-actions">
        <div className="filter-main-actions"><ClearHomeFilters /></div>
        <div className="filter-display-actions">
          {!exportMode && <a inert={pending} className="scope-navigation-link" href={buildQueryHref("/", { ...query, export: "1" })}><UiText text="导出" /></a>}
          <CollectionViewToggle />
        </div>
      </div>
      <span className="sr-only" role="status">{pending && <UiText text="正在筛选…" />}</span>
    </form>
  );
}
