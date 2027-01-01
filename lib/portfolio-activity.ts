import type { PortfolioCardRecord } from "./portfolio-analysis-types.ts";

const day = 86_400_000;
const counts = () => ({ newCards: 0, sales: 0, valuations: 0 });
export type ActivityCounts = ReturnType<typeof counts>;
export type ActivityCadence = "weekly" | "monthly";

// Count original events, before currency conversion or filtering for active holdings.
// Both ends of the rolling date range are inclusive, just like the task-list digest.
export function createPortfolioActivity(now: Date) {
  const end = now.getTime();
  const totals = { weekly: counts(), monthly: counts() };
  let until = Infinity;
  function record(key: keyof ActivityCounts, date?: Date) {
    if (!date) return;
    const time = date.getTime();
    if (time > end) {
      until = Math.min(until, time);
      return;
    }
    if (time >= end - 30 * day) {
      totals.monthly[key]++;
      until = Math.min(until, time + 30 * day + 1);
      if (time >= end - 7 * day) {
        totals.weekly[key]++;
        until = Math.min(until, time + 7 * day + 1);
      }
    }
  }
  function add(cards: PortfolioCardRecord[]) {
    for (const card of cards) {
      record("newCards", card.createdAt);
      for (const row of card.transactions) if (row.kind === "sale") record("sales", row.occurredAt);
      for (const row of card.valuations) record("valuations", row.valuedAt);
    }
  }
  return { totals, add, expiresAt: () => until };
}
