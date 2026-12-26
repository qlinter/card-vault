import { cardImageOrder } from "./card-image-order.ts";
import "server-only";
import { cardPages } from "./card-batches";
import { Prisma } from "@prisma/client";
import { setImmediate as yieldToRequests } from "node:timers/promises";
import { prisma } from "./prisma";
import { buildCardFilters } from "./card-helpers";
import { createRecapAccumulator, normalizeRecapSpec, recapActivity, representativeIds, type RecapSpec } from "./collection-recap";

export const recapActivitySelect = (spec: RecapSpec) => ({
  createdAt: true, transactions: { where: { kind: {in:spec.basis === "outgoing" ? ["sale","gift_out"] : ["purchase","gift_in"]} }, select: { occurredAt: true, quantity: true } }
} satisfies Prisma.CardSelect);

const recapCardSelect = { id: true, playerName: true, cardTitle: true, sport: true, productLine: true, isAutograph: true, grade: true, collectionStatus: true, visibility: true, createdAt: true,
  images: { take: 1, orderBy: cardImageOrder, select: { id: true, path: true, rotation: true } } } satisfies Prisma.CardSelect;

export function recapWhere(spec: RecapSpec, includePrivate = true): Prisma.CardWhereInput {
  return { AND: [buildCardFilters(spec.scope), ...(includePrivate ? [] : [{ visibility: { not: "private" } }])] };
}

// Existing supported SQLite files contain both ISO text and epoch timestamps.
// Prisma decodes both to Date; comparing dates after decoding avoids SQLite's
// storage-class ordering excluding one of those formats from a date predicate.
async function* recapBatches(spec: RecapSpec, includePrivate = true, ids?: string[]) {
  const where = recapWhere(spec, includePrivate);
  if (ids) where.id = { in: ids };
  const select = { ...recapCardSelect, ...recapActivitySelect(spec), images: false } as const;
  for await (const batch of cardPages(page => prisma.card.findMany({ ...page, select }), where)) {
    yield batch;
    await yieldToRequests();
  }
}

export async function loadRecapSummary(spec: RecapSpec, includePrivate = true, now = new Date()) {
  const accumulator = createRecapAccumulator(spec, now);
  // A repeat purchase counts its recorded quantity, while each archive is counted once.
  // Read in stable ID batches and select only dates/quantities, never money or private notes.
  let missing = 0;
  for await (const batch of recapBatches(spec, includePrivate)) for (const card of batch) {
    accumulator.add(card, card.transactions);
    if (!card.transactions.length) missing++;
  }
  return accumulator.finish(spec.basis === "purchase" ? missing : 0);
}

export async function recapCards(spec: RecapSpec, options: { includePrivate?: boolean; page?: number; ids?: string[]; q?: string } = {}, now = new Date()) {
  if (options.ids?.length === 0) return [];
  const take = options.ids?.length ?? 24;
  const skip = (options.page ?? 0) * take;
  const query = options.q?.toLocaleLowerCase();
  const ids: string[] = [];
  let matched = 0;
  // Only fetch the requested representatives, keeping the same scope, privacy and date checks.
  pages: for await (const batch of recapBatches(spec, options.includePrivate, options.ids)) {
    for (const card of batch) {
      if (!recapActivity(spec, card, now).length) continue;
      if (query && !`${card.playerName} ${card.cardTitle}`.toLocaleLowerCase().includes(query)) continue;
      if (!options.ids && matched++ < skip) continue;
      ids.push(card.id);
      if (ids.length === take) break pages;
    }
  }
  if (!ids.length) return [];
  const cards = await prisma.card.findMany({
    where: { ...recapWhere(spec, options.includePrivate), id: { in: ids } }, select: recapCardSelect
  });
  const byId = new Map(cards.map(card => [card.id, card]));
  return (options.ids ?? ids).flatMap(id => byId.get(id) ?? []);
}

export function recapDraft(value: Record<string, unknown>, now = new Date()) {
  if (typeof value.title !== "string" || !value.title.trim() || value.title.length > 100) throw new Error("标题限 100 字。");
  return { spec: normalizeRecapSpec(value.spec, now), title: value.title.trim(), ids: representativeIds(value.representativeIds) };
}

