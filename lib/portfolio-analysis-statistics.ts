import { valuationAgeDays } from "./financial-business-day.ts";
import { isOwnedCollectionStatus } from "./card-stats.ts";
import { normalizeCurrency, selectLatestValuation } from "./financial-history.ts";
import { portfolioMoneyAmount as moneyAmount, roundPortfolioValue as money } from "./portfolio-number.ts";
import type {
  PortfolioAllocation,
  PortfolioAllocationBreakdown,
  PortfolioBreakdown,
  PortfolioCardRecord,
  PortfolioConcentration,
  PortfolioConcentrationDimension,
  PortfolioMoneyRecord,
  PortfolioTimeSeriesPoint,
  PortfolioTopPosition,
  PortfolioValuationRecord
} from "./portfolio-analysis-types.ts";
import {
  calculatePositions,
  resolvePositionQuantity,
  type CurrencyPosition
} from "./position-accounting.ts";

export type PortfolioCardFacts = ReadonlyMap<PortfolioCardRecord, {
  positions: CurrencyPosition[];
  valuation: PortfolioValuationRecord | null;
  quantity: number;
  value: number;
}>;

/** Request-local facts shared by summaries, allocations and rankings. */
export function createPortfolioCardFacts(cards: PortfolioCardRecord[], asOf?: Date): PortfolioCardFacts {
  return new Map(cards.map(card => {
    const valuations = asOf ? card.valuations.filter(row => row.valuedAt <= asOf) : card.valuations;
    const positions = calculatePositions({ ...card, valuations });
    const valuation = selectLatestValuation(valuations);
    const quantity = isOwnedCollectionStatus(card.collectionStatus)
      ? resolvePositionQuantity(positions[0], card.holdingQuantity ?? 1) : 0;
    return [card, { positions, valuation, quantity, value: valuation ? money(moneyAmount(valuation) * quantity) : 0 }];
  }));
}

export function allocationBreakdown(
  cards: PortfolioCardRecord[],
  key: (card: PortfolioCardRecord) => string,
  facts: PortfolioCardFacts
): PortfolioAllocationBreakdown[] {
  const groups = new Map<string, PortfolioAllocationBreakdown>();
  const totalCount = cards.length || 1;
  const totals: Record<string, number> = {};
  for (const card of cards) {
    const name = key(card).trim() || "未填写";
    const current = groups.get(name) ?? { name, count: 0, values: {}, countShare: 0, valueShare: {}, averageValue: {}, valuedCount: 0 };
    current.count += 1;
    const { valuation, quantity, value } = facts.get(card)!;
    if (valuation && quantity > 0) {
      const currency = normalizeCurrency(valuation.currency);
      current.values[currency] = (current.values[currency] ?? 0) + value;
      totals[currency] = (totals[currency] ?? 0) + value;
      current.valuedCount += 1;
    }
    groups.set(name, current);
  }
  return [...groups.values()].map((item) => {
    const valueShare: Record<string, number> = {};
    const averageValue: Record<string, number> = {};
    for (const [currency, value] of Object.entries(item.values)) {
      valueShare[currency] = totals[currency] > 0 ? money(value / totals[currency] * 100) : 0;
      averageValue[currency] = item.valuedCount > 0 ? money(value / item.valuedCount) : 0;
      item.values[currency] = money(value);
    }
    return { ...item, countShare: money(item.count / totalCount * 100), valueShare, averageValue };
  }).sort((left, right) => right.count - left.count || (right.valueShare.CNY ?? 0) - (left.valueShare.CNY ?? 0) || left.name.localeCompare(right.name));
}

export function concentrationDimension(items: PortfolioAllocationBreakdown[]): PortfolioConcentrationDimension {
  const top1ValueShare: Record<string, number> = {};
  const top3ValueShare: Record<string, number> = {};
  const hhiByCurrency: Record<string, number> = {};
  for (const currency of new Set(items.flatMap(item => Object.keys(item.valueShare)))) {
    const shares = items.map(item => item.valueShare[currency] ?? 0);
    // Keep the original accumulation order before ranking by value.
    hhiByCurrency[currency] = money(shares.reduce((sum, share) => sum + Math.pow(share / 100, 2), 0) * 10000);
    shares.sort((a, b) => b - a);
    top1ValueShare[currency] = money(shares[0]);
    top3ValueShare[currency] = money(shares.slice(0, 3).reduce((sum, share) => sum + share, 0));
  }
  const totalCount = items.reduce((sum, item) => sum + item.count, 0);
  return {
    top1CountShare: money(items.length > 0 ? items[0].count / totalCount * 100 : 0),
    top3CountShare: money(items.length > 0 ? items.slice(0, 3).reduce((sum, item) => sum + item.count, 0) / totalCount * 100 : 0),
    top1ValueShare,
    top3ValueShare,
    hhiByCurrency
  };
}

export function portfolioConcentration(allocation: PortfolioAllocation): PortfolioConcentration {
  return {
    player: concentrationDimension(allocation.byPlayer),
    sport: concentrationDimension(allocation.bySport),
    team: concentrationDimension(allocation.byTeam),
    brand: concentrationDimension(allocation.byBrand),
    productLine: concentrationDimension(allocation.byProductLine)
  };
}

export function comparePortfolioGroups(a: PortfolioBreakdown, b: PortfolioBreakdown) {
  return b.count - a.count || (b.values.CNY ?? 0) - (a.values.CNY ?? 0)
    || (b.values.USD ?? 0) - (a.values.USD ?? 0) || a.name.localeCompare(b.name);
}

export function emptyAllocation(): PortfolioAllocation {
  return Object.fromEntries([
    "bySport", "byPlayer", "byTeam", "byYear", "byBrand", "byProductLine", "bySubsetName", "byParallel", "byStatus", "byGradingCompany", "byGrade", "byAutoType", "byPatchType", "byTag"
  ].map((key) => [key, []])) as unknown as PortfolioAllocation;
}

export function normalizeConcentration(value: unknown, currencies: readonly string[]): PortfolioConcentration {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const normalize = (item: unknown): PortfolioConcentrationDimension => {
    const record = item && typeof item === "object" && !Array.isArray(item) ? item as Record<string, unknown> : {};
    const currencyValues = (input: unknown) => {
      const sourceValues = input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : {};
      return Object.fromEntries(Object.entries(sourceValues).filter(([key]) => currencies.includes(key)).map(([key, entry]) => [key, money(Math.max(0, Math.min(10000, typeof entry === "number" && Number.isFinite(entry) ? entry : 0)))]));
    };
    return { top1CountShare: money(Math.max(0, Math.min(100, Number(record.top1CountShare) || 0))), top3CountShare: money(Math.max(0, Math.min(100, Number(record.top3CountShare) || 0))), top1ValueShare: currencyValues(record.top1ValueShare), top3ValueShare: currencyValues(record.top3ValueShare), hhiByCurrency: currencyValues(record.hhiByCurrency) };
  };
  return { player: normalize(source.player), sport: normalize(source.sport), team: normalize(source.team), brand: normalize(source.brand), productLine: normalize(source.productLine) };
}

function addMonthlyAmount(point: PortfolioTimeSeriesPoint, record: PortfolioMoneyRecord, sign = 1) {
  const currency = normalizeCurrency(record.currency);
  if (record.amountKnown === false) {
    point.missingCurrencies = [...new Set([...(point.missingCurrencies ?? []), currency])];
    delete point.values[currency];
  } else if (!point.missingCurrencies?.includes(currency)) {
    point.values[currency] = money((point.values[currency] ?? 0) + moneyAmount(record) * sign);
  }
}

type MonthlyGroup = Map<string, PortfolioTimeSeriesPoint>;

function addMonthly(group: MonthlyGroup, record: PortfolioMoneyRecord, date: Date | undefined, count = 1, sign = 1) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return;
  const month = date.toISOString().slice(0, 7);
  const point = group.get(month) ?? { month, count: 0, values: {} };
  point.count += count;
  addMonthlyAmount(point, record, sign);
  group.set(month, point);
}

export function monthlyPortfolioSeries(cards: PortfolioCardRecord[]) {
  const group = (): MonthlyGroup => new Map();
  const purchases = group(), sales = group(), expenses = group(), valuations = group();
  const activity = { purchases: group(), sales: group(), grading: group() };
  // Time series count dated records. Activity counts physical cards and includes related fees.
  const activityDate = (row: PortfolioMoneyRecord) => row.occurredAt instanceof Date ? row.occurredAt : row.createdAt;
  for (const card of cards) {
    for (const row of card.transactions) {
      if (row.kind !== "purchase" && row.kind !== "sale") continue;
      const purchase = row.kind === "purchase";
      addMonthly(purchase ? purchases : sales, row, row.occurredAt);
      addMonthly(purchase ? activity.purchases : activity.sales, row, activityDate(row), row.quantity ?? 1);
    }
    for (const row of card.expenses) {
      addMonthly(expenses, row, row.occurredAt);
      const date = activityDate(row);
      if (row.context === "purchase") addMonthly(activity.purchases, row, date, 0);
      else if (row.context === "sale") addMonthly(activity.sales, row, date, 0, -1);
      else addMonthly(activity.grading, row, date);
    }
    for (const row of card.valuations) {
      if (row.available !== false) addMonthly(valuations, row, row.valuedAt);
    }
  }
  const sorted = (series: MonthlyGroup) => [...series.values()].sort((a, b) => a.month.localeCompare(b.month));
  return {
    timeSeries: { purchases: sorted(purchases), sales: sorted(sales), expenses: sorted(expenses), valuations: sorted(valuations) },
    activitySeries: { purchases: sorted(activity.purchases), grading: sorted(activity.grading), sales: sorted(activity.sales) }
  };
}

export function topPositions(
  cards: PortfolioCardRecord[],
  asOf: Date,
  facts: PortfolioCardFacts
): PortfolioTopPosition[] {
  return cards.filter((card) => facts.get(card)!.valuation !== null).map((card) => {
    const { valuation, value } = facts.get(card)!;
    const fields = [card.playerName, card.cardTitle, card.sport, card.team, card.year, card.brand, card.productLine, card.subsetName, card.parallel, card.cardNumber];
    const fieldCompleteness = money(fields.filter((field) => Boolean(String(field ?? "").trim())).length / fields.length * 100);
    return {
      playerName: card.playerName,
      cardTitle: card.cardTitle ?? "",
      sport: card.sport,
      team: card.team ?? null,
      year: card.year ?? null,
      brand: card.brand ?? null,
      productLine: card.productLine ?? null,
      subsetName: card.subsetName ?? null,
      parallel: card.parallel ?? null,
      collectionStatus: card.collectionStatus,
      gradingCompany: card.gradingCompany,
      grade: card.grade,
      isRookie: card.isRookie,
      isAutograph: card.isAutograph,
      isPatch: card.isPatch,
      isSerialNumbered: Boolean(card.isSerialNumbered),
      currency: valuation ? normalizeCurrency(valuation.currency) : "CNY",
      latestValue: value,
      valuedAt: valuation?.valuedAt.toISOString() ?? "",
      valuationAgeDays: valuation ? valuationAgeDays(valuation.valuedAt, asOf) : 99999,
      fieldCompleteness
    };
  }).sort((left, right) => right.latestValue - left.latestValue).slice(0, 10);
}
