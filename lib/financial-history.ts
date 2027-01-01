import { valuationSources, valuationSourceLabels } from "./valuation-sources.js";
export { valuationSources };

export const defaultHistoryCurrency = "CNY";
export const supportedHistoryCurrencies = ["CNY", "USD"] as const;

export const transactionKinds = ["purchase", "sale", "gift_in", "gift_out"] as const;
export const isGift = (kind: string) => kind === "gift_in" || kind === "gift_out";
export const isOutgoing = (kind: string) => kind === "sale" || kind === "gift_out";
export const isIncoming = (kind: string) => kind === "purchase" || kind === "gift_in";
export const expenseKinds = [
  "grading",
  "shipping",
  "tax",
  "insurance",
  "storage",
  "marketplace_fee",
  "other"
] as const;
export const expenseContexts = ["purchase", "grading", "sale"] as const;

export type TransactionKind = (typeof transactionKinds)[number];
export type ExpenseKind = (typeof expenseKinds)[number];
export type ExpenseContext = (typeof expenseContexts)[number];
export type ValuationSource = (typeof valuationSources)[number];

export type MoneyInput = {
  amount: string | number;
  currency?: string;
};

export type MoneyValue = {
  amountMinor: bigint;
  currency: string;
};

export function normalizeCurrency(value: string | null | undefined): string {
  const currency = (value ?? defaultHistoryCurrency).trim().toUpperCase();
  if (!supportedHistoryCurrencies.includes(currency as (typeof supportedHistoryCurrencies)[number])) {
    throw new Error("币种仅支持 CNY 或 USD。");
  }
  return currency;
}

function currencyMinorUnitDigits(currencyValue: string): number {
  normalizeCurrency(currencyValue);
  return 2;
}

function formatMinorParts(amountMinor: bigint, currencyValue: string, grouped: boolean): string {
  const currency = normalizeCurrency(currencyValue);
  const digits = currencyMinorUnitDigits(currency);
  const negative = amountMinor < BigInt(0);
  const absolute = negative ? -amountMinor : amountMinor;
  const scale = BigInt(`1${"0".repeat(digits)}`);
  const rawWhole = absolute / scale;
  const whole = grouped ? rawWhole.toLocaleString("en-US") : String(rawWhole);
  const fraction = `.${String(absolute % scale).padStart(digits, "0")}`;
  return `${currency} ${negative ? "-" : ""}${whole}${fraction}`;
}

export function parseMoneyToMinor(value: string | number, currencyValue = defaultHistoryCurrency): bigint {
  const currency = normalizeCurrency(currencyValue);
  const digits = currencyMinorUnitDigits(currency);
  const raw = typeof value === "number" ? String(value) : value.trim();
  // Only a prefix may be currency notation. Validate grouping before removing it.
  if ((/^[¥￥]/.test(raw) && currency !== "CNY") || (/^[$＄]/.test(raw) && currency !== "USD")) {
    throw new Error("金额符号与币种不一致，请核对人民币或美元。");
  }
  const numeric = raw.replace(/^[¥￥$＄]\s*/, "");
  if (!/^(?:0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(numeric)) {
    throw new Error(`金额必须是非负数，${currency} 最多保留 ${digits} 位小数。请用小数点，逗号仅用于千位分组。`);
  }
  const [whole, fraction = ""] = numeric.replaceAll(",", "").split(".");
  const scale = BigInt(`1${"0".repeat(digits)}`);
  const minorFraction = digits === 0 ? BigInt(0) : BigInt(fraction.padEnd(digits, "0"));
  if (whole.length > 17) throw new Error("金额超出可保存的范围。");
  const amount = BigInt(whole) * scale + minorFraction;
  if (amount > 9223372036854775807n) throw new Error("金额超出可保存的范围。");
  return amount;
}

export function moneyValue(input: MoneyInput): MoneyValue {
  const currency = normalizeCurrency(input.currency);
  return {
    amountMinor: parseMoneyToMinor(input.amount, currency),
    currency
  };
}

export function assertTransactionKind(value: string): TransactionKind {
  if (!transactionKinds.includes(value as TransactionKind)) {
    throw new Error("不支持的交易类型。");
  }
  return value as TransactionKind;
}

export function assertExpenseKind(value: string): ExpenseKind {
  if (!expenseKinds.includes(value as ExpenseKind)) {
    throw new Error("不支持的费用类型。");
  }
  return value as ExpenseKind;
}

export function assertExpenseContext(value: string): ExpenseContext {
  if (!expenseContexts.includes(value as ExpenseContext)) {
    throw new Error("费用归属必须选择计入买入成本、计入评级成本或计入卖出成本。");
  }
  return value as ExpenseContext;
}

export function assertValuationSource(value: string): ValuationSource {
  const normalized = value === "Personal estimate" ? "个人估计" : value === "Card Auction" ? "卡淘" : value;
  const source = valuationSources.find(key => key === normalized || valuationSourceLabels[key] === normalized);
  if (!source) throw new Error("估值来源必须选择个人估值、卡淘成交、eBay成交或 Others。");
  return source;
}

export function assertHistoryDate(value: Date): Date {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new Error("历史记录日期无效。");
  }
  return value;
}

export function normalizeOptionalHistoryText(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  return trimmed || null;
}

export type DatedValuation = {
  available?: boolean;
  valuedAt: Date;
  createdAt: Date;
  currency: string;
};

export function selectLatestValuation<T extends DatedValuation>(
  valuations: readonly T[],
  currency?: string
): T | null {
  const normalizedCurrency = currency ? normalizeCurrency(currency) : null;
  let latest: T | null = null;

  for (const valuation of valuations) {
    if (normalizedCurrency && normalizeCurrency(valuation.currency) !== normalizedCurrency) continue;
    if (!latest
      || valuation.valuedAt.getTime() > latest.valuedAt.getTime()
      || (valuation.valuedAt.getTime() === latest.valuedAt.getTime()
        && valuation.createdAt.getTime() > latest.createdAt.getTime())) {
      latest = valuation;
    }
  }

  return latest?.available === false ? null : latest;
}

export function formatMinorMoney(amountMinor: bigint, currencyValue: string): string {
  return formatMinorParts(amountMinor, currencyValue, false);
}

export function formatMinorMoneyGrouped(amountMinor: bigint, currencyValue: string): string {
  return formatMinorParts(amountMinor, currencyValue, true);
}

export function minorMoneyToNumber(amountMinor: bigint, currencyValue: string): number {
  const digits = currencyMinorUnitDigits(currencyValue);
  return Number(amountMinor) / 10 ** digits;
}
