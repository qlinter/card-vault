import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { followUpTask, taskIsVisible, type TaskCard } from "./collection-tasks";
import { cardPages } from "./card-batches";

export const taskCardSelect = {
  id: true, playerName: true, cardTitle: true, collectionStatus: true, createdAt: true, updatedAt: true, tracking: true,
  _count: { select: { images: true, transactions: { where: { kind: {in:["purchase","gift_in"]}, amountKnown: true } } } },
  transactions: { where: { kind: "purchase", amountKnown: false }, take: 1, select: { id: true } }
} as const satisfies Prisma.CardSelect;

export async function taskCardsWithValuations(cards: Array<Prisma.CardGetPayload<{ select: typeof taskCardSelect }>>, asOf: Date, reportingCurrency: string): Promise<TaskCard[]> {
  if (!cards.length) return [];
  const latest = await prisma.$queryRaw<Array<{ cardId: string; valuedAt: bigint }>>(Prisma.sql`
    WITH dates AS (SELECT cardId, currency, CASE WHEN typeof(valuedAt)='integer' THEN valuedAt
      ELSE CAST(strftime('%s',valuedAt) AS INTEGER)*1000+CAST(substr(strftime('%f',valuedAt),4,3) AS INTEGER) END stamp
      FROM CardValuation WHERE cardId IN (${Prisma.join(cards.map(card => card.id))}))
    SELECT cardId,COALESCE(MAX(CASE WHEN currency = ${reportingCurrency} THEN stamp END), MAX(stamp)) valuedAt FROM dates WHERE stamp <= ${asOf.getTime()} GROUP BY cardId`);
  const dates = new Map(latest.map(row => [row.cardId, new Date(Number(row.valuedAt))]));
  return cards.map(card => ({ ...card, reportingCurrency, hasUnknownPurchase: card.transactions.length > 0, valuations: dates.has(card.id) ? [{ valuedAt: dates.get(card.id)! }] : [] }));
}

export async function countOpenFollowUps(filter: Prisma.CardWhereInput, now: Date) {
  const where = { AND: [filter, { collectionStatus: { in: ["grading", "listed"] } }] };
  const pages = cardPages(page => prisma.card.findMany({ ...page, select: {
    id: true, collectionStatus: true, updatedAt: true,
    tracking: { select: { statusStartedAt: true, statusRevision: true, statusDateEstimated: true } }
  } }), where);
  let count = 0;
  for await (const cards of pages) {
    const tasks = cards.map(card => followUpTask(card, now)).filter(task => task !== undefined);
    if (!tasks.length) continue;
    const states = await prisma.collectionTaskState.findMany({ where: { id: { in: tasks.map(task => task.id) } } });
    const byId = new Map(states.map(state => [state.id, state]));
    for (const task of tasks) if (taskIsVisible(task, byId.get(task.id), now)) count++;
  }
  return count;
}
