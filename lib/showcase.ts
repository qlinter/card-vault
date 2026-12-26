import { Prisma } from "@prisma/client";
import { buildQueryHref } from "./query-params.ts";

export type ShowcaseQuery = {
  q?: string;
  group?: string;
  page?: number;
};

export const SHOWCASE_PAGE_SIZE = 48;
export const showcaseOrderBy: Prisma.CardOrderByWithRelationInput[] = [
  { playerName: "asc" }, { createdAt: "desc" }, { id: "asc" }
];

export function parseShowcasePage(value: string | undefined): number {
  if (!value || !/^[1-9]\d*$/.test(value)) return 1;
  const page = Number(value);
  return Number.isSafeInteger(page) ? page : 1;
}

export function showcasePageForIndex(index: number): number {
  return Math.floor(index / SHOWCASE_PAGE_SIZE) + 1;
}

const guestSearchableColumns = ["playerName", "cardTitle", "brand", "productLine", "parallel", "cardNumber", "grade", "year"] as const;
const searchableColumns = [...guestSearchableColumns, "team", "tags", "sport"] as const;
export const guestShowcaseVisibility = "public";

export function toShowcaseWhere(input: ShowcaseQuery, guest = false): Prisma.CardWhereInput {
  const andParts: Prisma.CardWhereInput[] = [];

  if (guest) andParts.push({ visibility: guestShowcaseVisibility });
  if (input.group) {
    andParts.push({ playerName: input.group });
  }

  if (input.q) {
    andParts.push({
      OR: (guest ? guestSearchableColumns : searchableColumns).map(column => ({ [column]: { contains: input.q } }))
    });
  }

  return andParts.length > 0 ? { AND: andParts } : {};
}

export function buildShowcaseHref({ group, q, page }: ShowcaseQuery, basePath = "/showcase"): string {
  return buildQueryHref(basePath, { group, q, page: page && page > 1 ? String(page) : undefined });
}

export function buildShowcaseCardHref(cardId: string, query: ShowcaseQuery, basePath = "/showcase/cards"): string {
  return buildShowcaseHref(query, basePath + "/" + cardId);
}

/** Mirrors toShowcaseWhere for bounded rank/neighbor queries against raw SQLite timestamps. */
export function showcaseSqlScope(query: ShowcaseQuery, guest = false): Prisma.Sql {
  const clauses: Prisma.Sql[] = [Prisma.sql`1=1`];
  if (guest) clauses.push(Prisma.sql`candidate.visibility = ${guestShowcaseVisibility}`);
  if (query.group) clauses.push(Prisma.sql`candidate.playerName = ${query.group}`);
  if (query.q) {
    const pattern = `%${query.q}%`;
    const columns = guest ? guestSearchableColumns : searchableColumns;
    clauses.push(Prisma.sql`(${Prisma.join(columns.map(column => Prisma.sql`${Prisma.raw(`candidate.${column}`)} LIKE ${pattern}`), " OR ")})`);
  }
  return Prisma.sql`${Prisma.join(clauses, " AND ")}`;
}

