import type { Prisma } from "@prisma/client";
import { OperationError, operationMessages } from "./operation-errors.ts";

// Keep IN lists (including Prisma's queries for related images) below SQLite's parameter limit.
export const cardPageSize = 250;

export function* cardBatches<T>(items: readonly T[]) {
  for (let offset = 0; offset < items.length; offset += cardPageSize) {
    yield items.slice(offset, offset + cardPageSize);
  }
}

type CardPage = {
  where: Prisma.CardWhereInput;
  orderBy: { id: "asc" };
  take: number;
};

// Seek by value rather than by a cursor row that another request could delete.
// The caller owns the database client, select shape and transaction lifetime.
export async function* cardPages<T extends { id: string }>(
  read: (page: CardPage) => Promise<T[]>, filter: Prisma.CardWhereInput = {}
) {
  let after: string | undefined;
  for (;;) {
    const where = after === undefined ? filter : { AND: [filter, { id: { gt: after } }] };
    const rows = await read({ where, orderBy: { id: "asc" }, take: cardPageSize });
    if (!rows.length) return;
    after = rows[rows.length - 1].id;
    yield rows;
    if (rows.length < cardPageSize) return;
  }
}

/** Read related rows in a stable order, even if IDs span more than one SQL query. */
export async function orderedCards<T extends { id: string }>(
  ids: string[], read: (ids: string[]) => Promise<T[]>
) {
  const rows: T[] = [];
  for (const batch of cardBatches(ids)) {
    const byId = new Map((await read([...batch])).map(card => [card.id, card]));
    for (const id of batch) {
      const card = byId.get(id);
      if (!card) throw new OperationError("data_changed", operationMessages.dataChanged);
      rows.push(card);
    }
  }
  return rows;
}

// Bound concurrent image decodes without reordering cards or holding a database transaction.
export async function mapCardAssets<T, U>(cards: T[], load: (card: T) => Promise<U>) {
  const results: U[] = [];
  const concurrency = 8;
  for (let i = 0; i < cards.length; i += concurrency) {
    results.push(...await Promise.all(cards.slice(i, i + concurrency).map(load)));
  }
  return results;
}
