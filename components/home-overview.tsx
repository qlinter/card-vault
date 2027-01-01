"use client";
import Link from "next/link";
import { useLanguage } from "./language-provider";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { ActivityCadence, ActivityCounts } from "@/lib/portfolio-activity";
import styles from "./portfolio-data.module.css";

type Props = {
  activity: Record<ActivityCadence, ActivityCounts>;
  monthly: boolean;
  reviewHref: string;
  qualityCount: number;
  followupOpenCount: number;
};

export function HomeOverview({ activity, monthly, reviewHref, qualityCount, followupOpenCount }: Props) {
  const { locale } = useLanguage();
  const l = (zh: string, en: string) => locale === "en" ? en : zh;
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);
  const cadence = monthly ? "monthly" : "weekly";
  const digest = activity[cadence];

  function changePeriod(value: string) {
    setFailed(false);
    startTransition(async () => {
      try {
        const response = await fetch("/api/collection-management", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "settings", digestCadence: value }) });
        if (!response.ok) throw new Error();
        router.refresh();
      } catch { setFailed(true); }
    });
  }

  return <div className="home-overview-grid" aria-busy={busy}>
    <div className="summary-grid home-summary-grid">
      <section className="panel overview-digest">
        <div className="title-row home-summary-head"><h2 className="overview-title">{l("收藏概览", "Collection overview")}</h2><label><span className="sr-only">{l("统计周期", "Period")}</span><select aria-label={l("统计周期", "Period")} disabled={busy} value={cadence} onChange={event => changePeriod(event.target.value)}><option value="weekly">{l("最近 7 天", "Last 7 days")}</option><option value="monthly">{l("最近 30 天", "Last 30 days")}</option></select></label></div>
        <div className="overview-metrics">{[[l("新增", "New cards"), digest.newCards, l("统计周期内新增的卡牌档案数", "Card archives created in this period")], [l("出售", "Sales"), digest.sales, l("统计周期内的出售记录数", "Sale records in this period")], [l("估值", "Valuations"), digest.valuations, l("统计周期内的估值记录数", "Valuation records in this period")]].map(([label, value, title]) => <div key={label} title={String(title)}><span>{label}</span><strong>{value ?? "–"}</strong></div>)}</div>
      </section>
    </div>
    {failed && <p className="note-error" role="alert">{l("统计周期未保存，请重试。", "Could not save the period. Please try again.")}</p>}
    <Link className={styles.attention} href={reviewHref}><span>{l("待完善数据", "Data to complete")} · {qualityCount} {l("项", "items")}{followupOpenCount ? <small> · {l("待跟进", "Follow-ups")} {followupOpenCount}</small> : null}</span><span>{l("整理", "Review")} →</span></Link>
  </div>;
}
