import "server-only";
import { dataRevision, prisma } from "./prisma";
import type { Prisma } from "@prisma/client";
import { cardPages } from "./card-batches";
import { financialCardSelect } from "./card-query-shapes";
import { currentFinancialCutoff } from "./financial-business-day";
import { rateVersion, reportingHistory, type FinancialConfig } from "./financial-reporting.ts";

export async function loadFinancialSettings(db: Prisma.TransactionClient = prisma): Promise<FinancialConfig> {
  const [settings, rates] = await Promise.all([
    db.financialSettings.findUnique({ where: { id: "default" } }),
    db.exchangeRate.findMany({ orderBy: [{ effectiveDate: "desc" }, { revision: "desc" }] })
  ]);
  return { reportingCurrency: settings?.reportingCurrency ?? "CNY", rates };
}

// Count the actual nonzero conversions in the active interval. This also handles
// split payments, historical quotes and direct-currency precedence.
export async function rateUsage(tx: Prisma.TransactionClient, id: string) {
  const { reportingCurrency, rates } = await loadFinancialSettings(tx);
  const index = rates.findIndex(rate => rate.id === id);
  if (index < 0) return null;
  const rate = rates[index], next = rates[index - 1];
  const historical = next?.effectiveDate === rate.effectiveDate;
  const until = next && new Date(Date.parse(next.effectiveDate) - 1);
  const cutoff = currentFinancialCutoff();
  const asOf = until && until < cutoff ? until : cutoff;
  const result = {
    version: rateVersion(rate), historical, through: until?.toISOString().slice(0,10) ?? null,
    cards: 0, records: 0, reportingCurrency,
    revision: (await dataRevision(tx)).toString()
  };
  if (historical || Date.parse(rate.effectiveDate) > asOf.getTime()) return result;

  // Within the cutoff only this rate is relevant. Earlier conversions are excluded.
  const config = { reportingCurrency, rates: [rate] };
  const pages = cardPages(page => tx.card.findMany({ ...page, select: financialCardSelect }));
  for await (const batch of pages) {
    for (const card of batch) {
      const before = result.records;
      reportingHistory(card, config, asOf, () => { result.records++; });
      if (result.records > before) result.cards++;
    }
  }
  return result;
}
