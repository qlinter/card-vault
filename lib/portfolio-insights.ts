import { accountingDate } from "./financial-business-day.ts";
import { createPortfolioHistoryCursor } from "./portfolio-history-cursor.ts";
import { isOwnedCollectionStatus } from "./card-stats.ts";
import { isOutgoing, minorMoneyToNumber, normalizeCurrency, selectLatestValuation } from "./financial-history.ts";
import { roundPortfolioValue as money } from "./portfolio-number.ts";
import type { PortfolioCardRecord } from "./portfolio-analysis-types.ts";
import { calculatePositions } from "./position-accounting.ts";
import type { PortfolioCardFacts } from "./portfolio-analysis-statistics.ts";

const DAY_MS = 86_400_000;

function recordDate(record: { occurredAt?: Date; createdAt?: Date }): Date {
  return accountingDate(record.occurredAt, record.createdAt);
}

function historicalQuantity(card: PortfolioCardRecord, at: Date): number {
  if (!card.transactions.length) {
    return isOwnedCollectionStatus(card.collectionStatus) ? Math.max(0, card.holdingQuantity ?? 1) : 0;
  }
  let quantity = 0;
  for (const row of card.transactions) {
    if (recordDate(row) <= at) quantity += (isOutgoing(row.kind) ? -1 : 1) * (row.quantity ?? 1);
  }
  return Math.max(0, quantity);
}

type PortfolioValuationTotal = {
  currency: string;
  value: number;
  valuedCardCount: number;
};

export function portfolioValuationTotalsAt(cards: PortfolioCardRecord[], at: Date): PortfolioValuationTotal[] {
  const totals = new Map<string, PortfolioValuationTotal>();
  for (const card of cards) {
    const valuation = selectLatestValuation(card.valuations.filter((item) => item.valuedAt.getTime() <= at.getTime()));
    if (!valuation) continue;
    const currency = normalizeCurrency(valuation.currency);
    const quantity = historicalQuantity(card, at);
    if (quantity <= 0) continue;
    const current = totals.get(currency) ?? { currency, value: 0, valuedCardCount: 0 };
    current.value = money(current.value + minorMoneyToNumber(valuation.amountMinor, currency) * quantity);
    current.valuedCardCount += 1;
    totals.set(currency, current);
  }
  return [...totals.values()].sort((left, right) => left.currency.localeCompare(right.currency));
}

type PortfolioValuationChangeCurrency = {
  currency: string;
  currentValue: number;
  baselineValue: number;
  changeAmount: number;
  changeRate: number | null;
  currentValuedCardCount: number;
  baselineValuedCardCount: number;
};

export type PortfolioValuationChange = {
  days: 30 | 90 | 180;
  baselineAt: string;
  currencies: PortfolioValuationChangeCurrency[];
};

export type PortfolioFinancialHistoryCurrency = {
  currency: string;
  portfolioValue: number | null;
  remainingCost: number | null;
  realizedProfit: number | null;
  unrealizedProfit: number | null;
};

export type PortfolioFinancialHistoryPoint = {
  month: string;
  capturedAt: string;
  currencies: PortfolioFinancialHistoryCurrency[];
  coverage: Array<{ currency: string; active: number; valued: number; costKnown: number }>;
};

function nextMonth(month: string): string {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNumber, 1)).toISOString().slice(0, 7);
}

function monthCutoff(month: string, asOf: Date): Date {
  if (month === asOf.toISOString().slice(0, 7)) return asOf;
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNumber, 1) - 1);
}

export function firstHistoryMonth(cards: PortfolioCardRecord[], asOf: Date): string | null {
  let earliest = Infinity;
  const includeDate = (date: Date) => {
    const time = date.getTime();
    if (time <= asOf.getTime() && time < earliest) earliest = time;
  };
  for (const card of cards) {
    for (const row of card.transactions) includeDate(recordDate(row));
    for (const row of card.expenses) includeDate(recordDate(row));
    for (const row of card.valuations) includeDate(row.valuedAt);
  }
  return earliest === Infinity ? null : new Date(earliest).toISOString().slice(0, 7);
}

export function buildPortfolioFinancialHistory(
  cards: PortfolioCardRecord[],
  asOf = new Date(),
  startMonth?: string
): PortfolioFinancialHistoryPoint[] {
  const firstMonth = startMonth ?? firstHistoryMonth(cards, asOf);
  if (!firstMonth) return [];
  const lastMonth = asOf.toISOString().slice(0, 7);
  const months: string[] = [];
  for (let month = firstMonth; month <= lastMonth; month = nextMonth(month)) months.push(month);

  const cursors = cards.map(createPortfolioHistoryCursor);
  return months.map((month) => {
    const at = monthCutoff(month, asOf);
    const totals = new Map<string, PortfolioFinancialHistoryCurrency>();
    const coverage = new Map<string, { currency: string; active: number; valued: number; costKnown: number }>();
    for (const [index, card] of cards.entries()) {
      // An empty cursor has no position until a trade, expense or quote reaches this cutoff.
      const { positions, valuations } = cursors[index](at);
      for (const position of positions) {
        const fallbackQuantity = card.transactions.length === 0 && isOwnedCollectionStatus(card.collectionStatus)
          ? Math.max(0, card.holdingQuantity ?? 1)
          : 0;
        const quantity = position.purchasedQuantity > 0 || position.soldQuantity > 0 || position.remainingQuantity > 0
          ? position.remainingQuantity
          : fallbackQuantity;
        const latestValuation = selectLatestValuation(valuations, position.currency);
        const portfolioValue = latestValuation && quantity > 0
          ? minorMoneyToNumber(latestValuation.amountMinor * BigInt(quantity), position.currency)
          : 0;
        const remainingCost = quantity > 0
          ? minorMoneyToNumber(position.remainingCostMinor, position.currency)
          : 0;
        const realizedProfit = minorMoneyToNumber(position.realizedProfitMinor, position.currency);
        const unrealizedProfit = latestValuation && quantity > 0
          ? money(portfolioValue - remainingCost)
          : 0;
        const current = totals.get(position.currency) ?? {
          currency: position.currency,
          portfolioValue: 0,
          remainingCost: 0,
          realizedProfit: 0,
          unrealizedProfit: 0
        };
        current.portfolioValue = money((current.portfolioValue ?? 0) + portfolioValue);
        current.remainingCost = current.remainingCost === null || !position.costComplete ? null : money(current.remainingCost + remainingCost);
        current.realizedProfit = current.realizedProfit === null || !position.profitComplete ? null : money(current.realizedProfit + realizedProfit);
        // Only quoted holdings contribute to this historical, potentially partial return.
        if (quantity > 0 && latestValuation) current.unrealizedProfit = current.unrealizedProfit === null || !position.profitComplete ? null : money(current.unrealizedProfit + unrealizedProfit);
        totals.set(position.currency, current);
        const counts = coverage.get(position.currency) ?? { currency: position.currency, active: 0, valued: 0, costKnown: 0 };
        if (quantity > 0) { counts.active++; if (latestValuation) counts.valued++; if (position.costComplete) counts.costKnown++; }
        coverage.set(position.currency, counts);
      }
    }
    for (const [currency, counts] of coverage) {
      if (counts.active > 0 && counts.valued === 0) {
        const total = totals.get(currency)!;
        total.portfolioValue = total.unrealizedProfit = null;
      }
    }
    return {
      month,
      capturedAt: at.toISOString(),
      coverage: [...coverage.values()],
      currencies: [...totals.values()].sort((left, right) => left.currency.localeCompare(right.currency))
    };
  });
}

export function buildPortfolioValuationChanges(
  cards: PortfolioCardRecord[],
  asOf = new Date()
): PortfolioValuationChange[] {
  const current = portfolioValuationTotalsAt(cards, asOf);
  return ([30, 90, 180] as const).map((days) => {
    const baselineAt = new Date(asOf.getTime() - days * DAY_MS);
    const baseline = portfolioValuationTotalsAt(cards, baselineAt);
    const currencies = new Set([...current, ...baseline].map((item) => item.currency));
    return {
      days,
      baselineAt: baselineAt.toISOString(),
      currencies: [...currencies].sort().map((currency) => {
        const currentItem = current.find((item) => item.currency === currency);
        const baselineItem = baseline.find((item) => item.currency === currency);
        const currentValue = currentItem?.value ?? 0;
        const baselineValue = baselineItem?.value ?? 0;
        const changeAmount = money(currentValue - baselineValue);
        return {
          currency,
          currentValue,
          baselineValue,
          changeAmount,
          changeRate: baselineValue > 0 ? money(changeAmount / baselineValue * 100) : null,
          currentValuedCardCount: currentItem?.valuedCardCount ?? 0,
          baselineValuedCardCount: baselineItem?.valuedCardCount ?? 0
        };
      })
    };
  });
}

export type PortfolioCostPosition = {
  cardId: string;
  playerName: string;
  cardTitle: string;
  currency: string;
  quantity: number;
  remainingCost: number;
  averageCost: number;
  currentValue: number | null;
};

export type PortfolioSoldReview = {
  cardId: string;
  playerName: string;
  cardTitle: string;
  currency: string;
  soldQuantity: number;
  soldAt: string | null;
  netSaleAmount: number;
  realizedCost: number;
  realizedProfit: number;
  realizedReturnRate: number | null;
  needsSaleRecord: boolean;
};

type PositionReviews = { highCostPositions: PortfolioCostPosition[]; soldReviews: PortfolioSoldReview[] };

function topByCurrency<T extends { currency: string }>(items: T[], limit: number, compare: (a: T, b: T) => number) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(item.currency);
    if (group) group.push(item);
    else groups.set(item.currency, [item]);
  }
  return [...groups.keys()].sort().flatMap(currency => groups.get(currency)!.sort(compare).slice(0, limit));
}

export function buildPortfolioPositionReviews(
  cards: PortfolioCardRecord[], cardFacts?: PortfolioCardFacts, previous?: PositionReviews
): PositionReviews {
  // Previous batches retain only the top entries. Stable sorting preserves ties across batches.
  const highCostPositions = [...(previous?.highCostPositions ?? [])];
  const soldReviews = [...(previous?.soldReviews ?? [])];
  for (const card of cards) {
    const positions = cardFacts?.get(card)?.positions ?? calculatePositions(card);
    if (isOwnedCollectionStatus(card.collectionStatus)) {
      for (const position of positions) {
        if (!position.costComplete || position.remainingQuantity <= 0 || position.remainingCostMinor <= BigInt(0)) continue;
        highCostPositions.push({
          cardId: card.id ?? "",
          playerName: card.playerName,
          cardTitle: card.cardTitle ?? "",
          currency: position.currency,
          quantity: position.remainingQuantity,
          remainingCost: minorMoneyToNumber(position.remainingCostMinor, position.currency),
          averageCost: minorMoneyToNumber(position.averageCostMinor ?? BigInt(0), position.currency),
          currentValue: position.currentValueMinor === null
            ? null
            : minorMoneyToNumber(position.currentValueMinor, position.currency)
        });
      }
    }
    if (card.collectionStatus !== "sold") continue;
    const saleTransactions = card.transactions.filter((transaction) => transaction.kind === "sale");
    const soldPositions = positions.filter((position) => position.soldQuantity > 0);
    if (soldPositions.length === 0) {
      soldReviews.push({
        cardId: card.id ?? "",
        playerName: card.playerName,
        cardTitle: card.cardTitle ?? "",
        currency: "CNY",
        soldQuantity: 0,
        soldAt: null,
        netSaleAmount: 0,
        realizedCost: 0,
        realizedProfit: 0,
        realizedReturnRate: null,
        needsSaleRecord: true
      });
      continue;
    }
    for (const position of soldPositions) {
      if (!position.profitComplete) continue;
      const soldAt = saleTransactions
        .filter((transaction) => normalizeCurrency(transaction.currency) === position.currency)
        .map(recordDate)
        .sort((left, right) => right.getTime() - left.getTime())[0];
      const realizedCost = minorMoneyToNumber(position.realizedCostMinor, position.currency);
      const realizedProfit = minorMoneyToNumber(position.realizedProfitMinor, position.currency);
      soldReviews.push({
        cardId: card.id ?? "",
        playerName: card.playerName,
        cardTitle: card.cardTitle ?? "",
        currency: position.currency,
        soldQuantity: position.soldQuantity,
        soldAt: soldAt?.toISOString() ?? null,
        netSaleAmount: minorMoneyToNumber(position.netSaleAmountMinor, position.currency),
        realizedCost,
        realizedProfit,
        realizedReturnRate: realizedCost > 0 ? money(realizedProfit / realizedCost * 100) : null,
        needsSaleRecord: false
      });
    }
  }
  return {
    highCostPositions: topByCurrency(highCostPositions, 10, (a, b) => b.remainingCost - a.remainingCost),
    soldReviews: topByCurrency(soldReviews, 20, (a, b) =>
      Number(a.needsSaleRecord) - Number(b.needsSaleRecord)
      || (b.soldAt ?? "").localeCompare(a.soldAt ?? "")
      || b.netSaleAmount - a.netSaleAmount)
  };
}
