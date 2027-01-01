import { cardImageOrder } from "./card-image-order.ts";
import "server-only";
import { dataRevision, prisma } from "./prisma";
import { createRevisionCache } from "./revision-cache";
import { scoutIdentity } from "./scout-identity";
import { buildCardFilters, buildCardSorting, splitTagString } from "./card-helpers";
import { ensureCardReports } from "./card-report-index";
import { homeThumbnailPublicPath } from "./card-thumbnail-core.js";
import { buildQueryHref } from "./query-params";
import { OperationError, operationMessages } from "./operation-errors";

export const homePageSize = 24;
export const optionFields = ["sport", "team", "year", "brand", "productLine", "subsetName", "parallel", "gradingCompany", "grade", "autoType", "patchType"] as const;
type Query = Parameters<typeof buildCardFilters>[0];

export async function loadHomeData(query: Query, page = 0, attempt = 0): Promise<{ cards: Array<{ id: string; playerName: string; cardTitle: string; details: string; tags: string[]; imagePath: string | null; imageRotation: number; href: string }>; totalCount: number; activeCount: number; statusCounts: Record<string, number>; currency: string; totalValue: string | null; valuedCount: number }> {
  await ensureCardReports();
  const where = buildCardFilters(query);
  const orderBy = buildCardSorting(query.sort);
  const reportScope = Object.keys(where).length ? { card: where } : {};
  const statusQuery = prisma.card.groupBy({ by: ["collectionStatus"], where, _count: { _all: true } });
  const [cards, summary, settings, meta, statuses, activeCount] = await prisma.$transaction([
    prisma.card.findMany({ where, take: homePageSize, skip: Math.max(0, Math.trunc(page)) * homePageSize, orderBy, select: { id: true, playerName: true, cardTitle: true, year: true, team: true, productLine: true, tags: true, images: { take: 1, orderBy: cardImageOrder, select: { path: true, rotation: true } } } }),
    prisma.cardReport.aggregate({ where: reportScope, _sum: { valueMinor: true }, _count: { valueMinor: true } }),
    prisma.financialSettings.findUnique({ where: { id: "default" } }),
    prisma.dataRevision.findUniqueOrThrow({ where: { id: 1 } }),
    statusQuery,
    prisma.cardReport.count({ where: { ...reportScope, quantity: { gt: 0 } } })
  ]);
  if (meta.revision !== meta.projectionRevision) {
    if (attempt >= 2) throw new OperationError("data_changed", operationMessages.dataChanged);
    return loadHomeData(query, page, attempt + 1);
  }
  const returnTo = buildQueryHref("/", query);
  return {
    cards: cards.map(card => ({ id: card.id, playerName: card.playerName, cardTitle: card.cardTitle, details: [card.year, card.team, card.productLine].filter(Boolean).join(" / "), tags: splitTagString(card.tags).slice(0, 4), imagePath: card.images[0] ? homeThumbnailPublicPath(card.images[0].path) : null, imageRotation: card.images[0]?.rotation ?? 0, href: `/cards/${card.id}?returnTo=${encodeURIComponent(returnTo)}` })),
    totalCount: statuses.reduce((sum, row) => sum + row._count._all, 0), statusCounts: Object.fromEntries(statuses.map(row => [row.collectionStatus, row._count._all])), currency: settings?.reportingCurrency ?? "CNY",
    totalValue: summary._sum.valueMinor?.toString() ?? null, valuedCount: summary._count.valueMinor, activeCount
  };
}

async function readHomeOptions() {
  const entries = await Promise.all(optionFields.map(async field => {
    const rows = await prisma.card.groupBy({ by: [field] });
    return [field, rows.flatMap(row => { const value = row[field]; return value ? [value] : []; }).sort((a, b) => a.localeCompare(b))];
  }));
  return Object.fromEntries(entries) as Record<typeof optionFields[number], string[]>;
}

// Only reuse option labels. The page of cards, valuation and counts are always read together.
const optionCache = createRevisionCache<Awaited<ReturnType<typeof readHomeOptions>>>({ maxEntries: 1, maxBytes: 2 * 1024 * 1024 });

export async function loadHomeOptions() {
  const revision = await dataRevision();
  const options = await optionCache.get(scoutIdentity(), String(revision), async () => {
    const createdAt = Date.now();
    const value = await readHomeOptions();
    return { value, createdAt, expiresAt: createdAt + 60_000, weight: Buffer.byteLength(JSON.stringify(value)) };
  });
  return await dataRevision() === revision ? options : readHomeOptions();
}
