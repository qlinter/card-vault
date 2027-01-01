"use client";

import { useLanguage } from "./language-provider";
import { CountUnit, UiText, UiElement } from "@/components/ui-text";
import { useEffect, useRef, useState } from "react";
import { PortfolioCriterion } from "./portfolio-criterion";
import { portfolioAnalysisDimensions, type PortfolioAnalysis, type PortfolioFilterInput, type PortfolioScope, type PortfolioSnapshot } from "@/lib/portfolio-analysis";
import { errorMessage } from "@/lib/feedback-messages";
import {
  formatPortfolioCountPercent,
  formatPortfolioDate as date,
  formatPortfolioMoney as currency
} from "@/lib/portfolio-presentation";
import { FinancialReportNote } from "./financial-report-note";
import { ShowcaseIcon } from "./showcase-icon";
import styles from "./portfolio-analysis.module.css";

type AnalysisResponse = { local?: boolean; analysis?: PortfolioAnalysis; snapshot?: PortfolioSnapshot; provider?: string; fallback?: boolean; warning?: string; error?: string };

type PortfolioAnalysisButtonProps = {
  destination: { label: string; version: string };
  cardCount: number;
  query: PortfolioFilterInput;
  scope: PortfolioScope;
};

export function PortfolioAnalysisButton({ cardCount, query, scope, destination }: PortfolioAnalysisButtonProps) {
  const en = useLanguage().locale === "en";
  const [local, setLocal] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [analysis, setAnalysis] = useState<PortfolioAnalysis | null>(null);
  const [snapshot, setSnapshot] = useState<PortfolioSnapshot | null>(null);
  const [provider, setProvider] = useState("");
  const [warning, setWarning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);
  const activeRequest = useRef<AbortController | null>(null);
  useEffect(() => () => activeRequest.current?.abort(), []);
  const fingerprint = JSON.stringify([query, destination.version, en]);

  useEffect(() => { activeRequest.current?.abort(); requestId.current++; setLoading(false); setAnalysis(null); setSnapshot(null); setWarning(null); setError(null); setOpen(false); }, [fingerprint]);
  useEffect(() => { if (!open) { activeRequest.current?.abort(); requestId.current++; setLoading(false); } }, [open]);
  useEffect(() => {
    const node = dialog.current;
    if (!open || !node) return;
    const button = trigger.current;
    node.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
      node.close();
      button?.focus({ preventScroll: true });
    };
  }, [open]);

  async function analyze(mode: "local" | "remote") {
    if (activeRequest.current && !activeRequest.current.signal.aborted) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    const id = ++requestId.current;
    setLocal(mode === "local");
    setLoading(true); setWarning(null); setError(null);
    try {
      const response = await fetch("/api/ai/portfolio-analysis", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query, mode, locale: en ? "en" : "zh", destination: destination.version }), signal: controller.signal });
      const data = await response.json() as AnalysisResponse;
      if (data.snapshot && id === requestId.current) setSnapshot(data.snapshot);
      if (!response.ok || !data.analysis || !data.snapshot) throw new Error(data.error ?? "AI 暂时无法完成分析，请稍后重试。");
      if (id !== requestId.current) return;
      setLocal(Boolean(data.local)); setAnalysis(data.analysis); setSnapshot(data.snapshot); setProvider(data.provider ?? "统一 AI"); setWarning(data.warning ?? null);
    } catch (requestError) {
      if (id === requestId.current) setError(controller.signal.aborted ? "已取消分析，可以重新开始。" : errorMessage(requestError, "组合分析失败，请稍后重试。"));
    } finally { if (id === requestId.current) { activeRequest.current = null; setLoading(false); } }
  }

  function openReport() { setError(null); setOpen(true); }
  const levels = { high: "高", medium: "中", low: "低", sufficient: "充分", partial: "部分", insufficient: "不足" };
  const level = (value: keyof typeof levels) => en ? value : levels[value];
  const dimensions = analysis ? portfolioAnalysisDimensions.map((dimension) => ({
    ...dimension,
    score: analysis.scorecard[dimension.scorecardKey],
    detail: analysis.sections[dimension.sectionKey]
  })) : [];
  const scopeText = scope.isFiltered ? scope.criteria.map(item => <span key={item.field}><PortfolioCriterion item={item} /></span>)
    : <span>{en ? "All cards" : "全部卡牌"}</span>;
  const displayCardCount = snapshot?.cardCount ?? cardCount;

  return <>
    <button ref={trigger} type="button" aria-haspopup="dialog" className={`btn btn-secondary ${styles.trigger}`} onClick={openReport} disabled={cardCount === 0}>{cardCount === 0 ? <UiText text={"暂无卡牌"} /> : loading ? <UiText text={"分析中…"} /> : <UiText text={"组合分析"} />}</button>
    {open && <dialog ref={dialog} className={styles.modal} aria-busy={loading} aria-labelledby="portfolio-analysis-title"
      onCancel={() => setOpen(false)}
      onPointerDown={event => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) setOpen(false);
      }}>
        <header className={styles.modalHeader}><div><h2 id="portfolio-analysis-title"><UiText text={"组合分析"} /></h2><p>{en ? `${displayCardCount} card${displayCardCount === 1 ? "" : "s"} in the current scope` : `当前范围共 ${displayCardCount} 张卡牌`}</p></div><UiElement as="button" uiAttributes={["aria-label"]} type="button" className={styles.close} onClick={() => setOpen(false)} aria-label="关闭组合分析"><ShowcaseIcon name="close" /></UiElement></header>
        {snapshot ? <><div className={styles.snapshotStrip}><span><small><UiText text={"活跃收藏"} /></small><strong>{snapshot.activeCount} <CountUnit count={snapshot.activeCount} unit="张" /></strong></span><span><small><UiText text={"已售 / 待送评"} /></small><strong>{snapshot.soldCount} / {snapshot.pendingGradingCount} <CountUnit count={snapshot.pendingGradingCount} unit="张" /></strong></span><span><small><UiText text={"估值覆盖"} /></small><strong>{formatPortfolioCountPercent(snapshot.financials.valuationCoverageCount, snapshot.financials.valuationEligibleCount, "--")}</strong></span><span><small><UiText text={"90 天内估值"} /></small><strong>{snapshot.financials.freshValuationCount} <CountUnit count={snapshot.financials.freshValuationCount} unit="张" /></strong></span></div>
        <FinancialReportNote accounting={snapshot.accounting} showBasis={false} /><UiElement as="section" uiAttributes={["aria-label"]} className={styles.financialOverview} aria-label="财务摘要">{snapshot.financials.currencies.map((item) => <article key={item.currency}><header><strong>{item.currency}</strong><span>{en ? "Valued cards · " + item.valuedCardCount : item.valuedCardCount + " 张有最新估值"}</span></header><dl><div><dt><UiText text={"持仓估值"} /></dt><dd>{currency(item.latestValue, item.currency)}</dd></div><div><dt><UiText text={"剩余成本"} /></dt><dd>{currency(item.activeCostBasis, item.currency)}</dd></div><div><dt><UiText text={"已实现盈亏"} /></dt><dd>{currency(item.realizedProfit, item.currency)}</dd></div><div><dt><UiText text={"未实现盈亏"} /></dt><dd>{currency(item.unrealizedDifference, item.currency)}</dd></div></dl></article>)}</UiElement>
        <div className={styles.dataFreshness}><span><UiText text={"最新估值日期："} /><strong>{date(snapshot.financials.latestValuationAt)}</strong></span><span><UiText text={"超过 180 天："} /><strong>{snapshot.financials.staleValuationCount} <CountUnit count={snapshot.financials.staleValuationCount} unit="张" /></strong></span><span><UiText text={"交易记录覆盖："} /><strong>{snapshot.financials.transactionCoverageCount}/{snapshot.cardCount}</strong></span></div></> : null}<div className={styles.scope}><strong><UiText text={"本次分析范围"} /></strong>{scopeText}</div>
        {!loading && !analysis && <div className={styles.consent}>
          <h3>{en ? "Choose how to analyze" : "选择分析方式"}</h3>
          <p>{en ? "Local analysis runs on this device. AI analysis sends counts, percentages, record coverage and filter status to " :
            "本机分析无需联网。选择 AI 分析时，仅把数量、占比、记录覆盖率和是否筛选发送至 "}<strong>{destination.label}</strong>{en ? "." : "。"}</p>
          <p>{en ? "Private cards count toward totals. Names, amounts, images, tags, notes, certificates and filter values stay on this device. The provider may charge for this request." :
            "汇总包含私密卡。卡名、金额、图片、标签、备注、证书号和筛选值均留在本机。服务商可能对本次请求计费。"}</p>
          <div className="title-actions">
            <button type="button" className="btn btn-primary" onClick={() => void analyze("local")}>{en ? "Analyze locally" : "本机分析"}</button>
            <button type="button" className="btn btn-secondary" onClick={() => void analyze("remote")}>{en ? "Send summary to AI" : "发送汇总并分析"}</button>
          </div>
        </div>}
        {loading && <div className={styles.loading} role="status">
          <span />
          <strong>{local ? (en ? "Analyzing on this device…" : "正在本机分析…")
            : (en ? "Analyzing summary…" : "正在分析汇总数据…")}</strong>
          <button type="button" className="btn btn-secondary" onClick={() => activeRequest.current?.abort()}><UiText text="取消分析" /></button>
        </div>}
        {!loading && error && <div className={styles.error} role="alert">
          <strong><UiText text="暂时无法完成分析" /></strong><p><UiText text={error} /></p>
          <a className="btn btn-secondary" href="/settings?section=ai"><UiText text="前往 AI 设置" /></a>
        </div>}
        {!loading && analysis && <div className={styles.report}>
          {warning && <div className={styles.fallbackNotice} role="status"><UiText text={warning} /></div>}
          <section className={styles.verdict}>
            <div className={styles.score}>
              <strong>{analysis.executiveSummary.overallScore}</strong>
              <span><UiText text="综合评分" /></span>
            </div>
            <div>
              <span className={styles.positioning}>{analysis.executiveSummary.positioning}</span>
              <p>{analysis.executiveSummary.summary}</p>
              <small className={styles.confidence}>
                <UiText text="置信度：" />{level(analysis.executiveSummary.confidence)}
                {" · "}<UiText text="数据充分度：" />{level(analysis.executiveSummary.dataSufficiency)}
              </small>
            </div>
          </section>
          <UiElement as="section" uiAttributes={["aria-label"]} className={styles.dimensions} aria-label="五维组合概览">
            <header className={styles.dimensionsIntro}><h3><UiText text="五维组合概览" /></h3></header>
            {dimensions.map(dimension => <article key={dimension.id} className={styles.dimension}>
              <header className={styles.dimensionHeader}>
                <div>
                  <h3><UiText text={dimension.label} /></h3>
                  <span><UiText text={dimension.subtitle} /></span>
                </div>
                <div className={styles.dimensionScore}>
                  <strong>{dimension.score.score}</strong>
                  <span><UiText text="数据充分度：" />{level(dimension.detail.dataSufficiency)}</span>
                </div>
              </header>
              <p className={styles.dimensionSummary}>{dimension.score.explanation}</p>
              <details className={styles.evidence}>
                <summary>{en ? "View details" : "查看依据"}</summary>
                {dimension.score.evidence.length > 0 && <div className={styles.dimensionEvidence}>
                  {dimension.score.evidence.map((item, index) => <span key={index}>{item.label} · {item.value}</span>)}
                </div>}
                <div className={styles.dimensionFindings}>
                  {dimension.detail.findings.map((finding, index) => <div key={index} className={styles.finding}>
                    <div><strong>{finding.title}</strong><span><UiText text="置信度：" />{level(finding.confidence)}</span></div>
                    <p>{finding.content}</p>
                    {!!finding.evidence.length && <small>{finding.evidence.map(item => `${item.label} · ${item.value}`).join(" / ")}</small>}
                  </div>)}
                </div>
              </details>
            </article>)}
          </UiElement>
          {analysis.attentionItems.length > 0 && <section className={`${styles.actions} ${styles.attention}`}>
            <h3><UiText text="待完善数据" /></h3>
            <ul>{analysis.attentionItems.map((item, index) => <li key={index}>
              <strong>{item.title}</strong> · {en ? `${item.affectedCount} affected` : `影响 ${item.affectedCount} 项`}
              <small>{item.reason}</small>
            </li>)}</ul>
          </section>}
          <section className={styles.actions}>
            <h3><UiText text="后续整理建议" /></h3>
            {analysis.actionItems.length ? <ol>{analysis.actionItems.map((item, index) => <li key={index}>
              <strong>{item.action}</strong> · {item.reason}<small>{item.expectedBenefit}</small>
            </li>)}</ol> : <p className={styles.empty}><UiText text="暂无可执行建议。" /></p>}
          </section>
          <footer className={styles.reportFooter}>
            <span>{local ? (en ? "Analyzed on this device. Nothing sent." : "本机分析，未发送数据")
              : warning ? (en ? "Local report after an AI request" : "已尝试联网，报告由本机生成")
              : (en ? `Summary analyzed by ${provider}` : `${provider} 根据汇总生成`)}</span>
            <span><UiText text="结果仅供收藏整理参考，不构成投资或交易建议。" /></span>
            <button type="button" className="btn btn-secondary" onClick={() => { setAnalysis(null); setSnapshot(null); setError(null); dialog.current?.scrollTo(0, 0); }}>
              <UiText text="重新分析" />
            </button>
          </footer>
        </div>}
    </dialog>}
  </>;
}
