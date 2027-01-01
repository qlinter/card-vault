import "server-only";
import { PrismaClient, type Prisma, type Card } from "@prisma/client";
import path from "node:path";
import { importFields } from "./data-center-fields";
import { buildCardFilters } from "./card-helpers";
import { encodeCsv, encodeCsvRow } from "./tabular-data.js";
import { formatMinorMoney } from "./financial-history";
import { bufferedFile, writeStreamingXlsx } from "./streaming-xlsx.js";
import { cardBatches, cardPages, cardPageSize as pageSize } from "./card-batches";
import { exportFromSnapshot } from "./export-workspace";

const initialFinancialFields = new Set(["acquisitionMethod", "initialQuantity", "purchasePrice", "purchaseDate", "currentValue", "historyCurrency", "valuationDate", "valuationSource"]);
const ledgerHeaders = ["cardId", "recordId", "type", "kind", "amount", "currency", "quantity", "date", "source", "amountKnown", "secondaryPayments", "context", "notes", "amountMinor", "transactionId", "provenance", "externalKey", "createdAt", "updatedAt"];
type ExportScope = { where: Prisma.CardWhereInput; ids?: string[] };

// A large IN combined with take is split into multiple independently limited
// queries by Prisma. Resolve the exact intersection once in the read-only snapshot.
async function exportScope(client: PrismaClient, where: Prisma.CardWhereInput, selected: string[] | undefined, signal: AbortSignal): Promise<ExportScope> {
  if (!selected) return { where };
  const ids: string[] = [];
  for (const batch of cardBatches(selected)) {
    signal.throwIfAborted();
    const rows = await client.card.findMany({ where: { AND: [where, { id: { in: batch } }] }, select: { id: true } });
    ids.push(...rows.map(row => row.id));
  }
  ids.sort();
  return { where, ids };
}

async function* cardRows(client: PrismaClient, { where, ids }: ExportScope, fields: string[], signal: AbortSignal) {
  const row = (card: Card) => fields.map(field => String(card[field as keyof Card] ?? ""));
  if (ids) {
    for (const batch of cardBatches(ids)) {
      signal.throwIfAborted();
      const cards = await client.card.findMany({ where: { id: { in: batch } }, orderBy: { id: "asc" } });
      if (cards.length !== batch.length) throw new Error("导出档案数量不一致，请重试。");
      for (const card of cards) yield row(card);
    }
    return;
  }
  const pages = cardPages(page => {
    signal.throwIfAborted();
    return client.card.findMany(page);
  }, where);
  for await (const cards of pages) {
    for (const card of cards) yield row(card);
  }
}

type LedgerRecord = Prisma.CardTransactionGetPayload<object> | Prisma.CardExpenseGetPayload<object> | Prisma.CardValuationGetPayload<object>;
async function* ledgerRecords(client: PrismaClient, where: Prisma.CardWhereInput, type: "transactions" | "expenses" | "valuations", signal: AbortSignal): AsyncGenerator<{ type: typeof type; record: LedgerRecord }> {
  let cursor: { cardId: string; id: string } | undefined;
  for (;;) {
    signal.throwIfAborted();
    const args = { where: { card: where, ...(cursor ? { cardId: { gte: cursor.cardId }, OR: [{ cardId: { gt: cursor.cardId } }, { cardId: cursor.cardId, id: { gt: cursor.id } }] } : {}) }, orderBy: [{ cardId: "asc" as const }, { id: "asc" as const }], take: pageSize };
    const records: LedgerRecord[] = type === "transactions" ? await client.cardTransaction.findMany(args) : type === "expenses" ? await client.cardExpense.findMany(args) : await client.cardValuation.findMany(args);
    for (const record of records) yield { type, record };
    if (records.length < pageSize) return;
    cursor = records.at(-1)!;
  }
}
async function* ledgerRows(client: PrismaClient, { where, ids }: ExportScope, signal: AbortSignal) {
  if (!ids) return yield* ledgerBatch(client, where, signal);
  for (const batch of cardBatches(ids)) yield* ledgerBatch(client, { id: { in: batch } }, signal);
}

async function* ledgerBatch(client: PrismaClient, where: Prisma.CardWhereInput, signal: AbortSignal) {
  const streams = (["transactions", "expenses", "valuations"] as const).map(type => ledgerRecords(client, where, type, signal));
  const heads = await Promise.all(streams.map(stream => stream.next()));
  try {
    for (;;) {
      let chosen = -1;
      for (let i = 0; i < heads.length; i++) {
        if (!heads[i].done && (chosen < 0 || heads[i].value!.record.cardId < heads[chosen].value!.record.cardId)) chosen = i;
      }
      if (chosen < 0) return;
      const { type, record } = heads[chosen].value!;
      yield [record.cardId, record.id, type, "kind" in record ? record.kind : "valuation",
        formatMinorMoney(record.amountMinor, record.currency), record.currency, "quantity" in record ? record.quantity : "",
        ("occurredAt" in record ? record.occurredAt : record.valuedAt).toISOString(), "source" in record ? record.source : record.vendor,
        "amountKnown" in record ? record.amountKnown : "", "paymentsJson" in record ? record.paymentsJson : "", "context" in record ? record.context : "",
        record.notes, record.amountMinor.toString(), "transactionId" in record ? record.transactionId : "", record.provenance, record.externalKey,
        record.createdAt.toISOString(), record.updatedAt.toISOString()];
      heads[chosen] = await streams[chosen].next();
    }
  } finally { await Promise.all(streams.map(stream => stream.return(undefined))); }
}

export async function exportCards(query: Parameters<typeof buildCardFilters>[0], format: string, publicOnly: boolean, selectedIds?: string[], requestSignal?: AbortSignal) {
  if (format !== "csv" && format !== "xlsx") throw new Error("请选择 CSV 或 XLSX 导出格式。");
  const result = await exportFromSnapshot(async ({ directory, snapshot, signal }) => {
    const client = new PrismaClient({ datasources: { db: { url: `file:${snapshot.replaceAll("\\", "/")}` } } });
    try {
      const where: Prisma.CardWhereInput = { AND: [buildCardFilters(query), ...(publicOnly ? [{ visibility: "public" }] : [])] };
      const scope = await exportScope(client, where, selectedIds, signal);
      const fields = Object.keys(importFields).filter(field => !initialFinancialFields.has(field) && !(publicOnly && field === "notes"));
      let output: string;
      if (format === "csv") {
        output = path.join(directory, "export.csv");
        const file = await bufferedFile(output, signal);
        try {
          await file.append(encodeCsv([fields]));
          for await (const row of cardRows(client, scope, fields, signal)) await file.append("\r\n" + encodeCsvRow(row));
          await file.close();
        } catch (error) { await file.abort().catch(() => {}); throw error; }
      } else {
        const sheets: Array<{ name: string; headers: string[]; rows: AsyncIterable<unknown[]> }> = [{ name: "Cards", headers: fields, rows: cardRows(client, scope, fields, signal) }];
        if (!publicOnly) sheets.push({ name: "Financial history", headers: ledgerHeaders, rows: ledgerRows(client, scope, signal) });
        output = await writeStreamingXlsx(directory, sheets, signal);
      }
      return output;
    } finally { await client.$disconnect(); }
  }, requestSignal);
  return { ...result, type: format === "csv" ? "text/csv; charset=utf-8" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", extension: format };
}
