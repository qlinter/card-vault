import "server-only";
import { mapCardAssets } from "./card-batches";
import { photoBatchSize } from "./group-photo-parameters";
import { Prisma } from "@prisma/client";
import { dataRevision, prisma } from "./prisma";
import { groupPhotoAsset, studioCardSelect, studioFile, studioFileIndex } from "./studio-images";
import { showcaseOrderBy, showcaseSqlScope, toShowcaseWhere, type ShowcaseQuery } from "./showcase";
import { searchTerms } from "./search-terms";

const searchFields = { playerName: true, cardTitle: true, team: true, year: true, brand: true,
  productLine: true, subsetName: true, parallel: true, cardNumber: true, tags: true } as const;
type SearchRow = Prisma.CardGetPayload<{select:typeof searchFields}>;
const searchText = (card: SearchRow) => Object.keys(searchFields).map(key => card[key as keyof SearchRow]).filter(Boolean).join(" ").toLowerCase();

export type PhotoEntry = [id: string, restricted: boolean, available: boolean];
export type PhotoCandidate = Awaited<ReturnType<typeof photoDetails>>[number];
export type PhotoCatalog = Awaited<ReturnType<typeof photoCatalog>>;

// Only IDs, privacy and availability are needed for selection across pages.
async function entries(tx: Prisma.TransactionClient, scope: ShowcaseQuery, files: Awaited<ReturnType<typeof studioFileIndex>>): Promise<PhotoEntry[]> {
  if (!files.hasImages) {
    const rows = await tx.card.findMany({ where: toShowcaseWhere(scope), select: { id: true, visibility: true }, orderBy: showcaseOrderBy });
    return rows.map(card => [card.id,card.visibility !== "public",false]);
  }
  type Front = { id: string; visibility: string; imageId: string | null; path: string; rotation: number };
  const rows = await tx.$queryRaw<Front[]>(Prisma.sql`
    SELECT candidate.id, candidate.visibility, f.id AS imageId, f.path, f.rotation
    FROM Card candidate LEFT JOIN CardImage f ON f.id = (
      SELECT id FROM CardImage WHERE cardId=candidate.id ORDER BY sortOrder,createdAt,id LIMIT 1
    )
    WHERE ${showcaseSqlScope(scope)}
    ORDER BY candidate.playerName, candidate.createdAt DESC, candidate.id`);
  return rows.map(row => [row.id, row.visibility !== "public", !!row.imageId && files.ready({
    id:row.id, images:[{id:row.imageId,path:row.path,rotation:Number(row.rotation)}]
  })]);
}

function photoRows(tx: Prisma.TransactionClient, ids: string[], scope: ShowcaseQuery) {
  return tx.card.findMany({ where: { AND: [toShowcaseWhere(scope), { id: { in: ids } }] }, select: {
    ...studioCardSelect, ...searchFields, visibility: true, gradingCompany: true, grade: true
  } });
}

function photoDetails(rows: Awaited<ReturnType<typeof photoRows>>) {
  return mapCardAssets(rows, async card => ({
    id:card.id, name:card.playerName, title:card.cardTitle, searchText:searchText(card), visibility:card.visibility,
    graded:Boolean(card.gradingCompany || card.grade), ...await groupPhotoAsset(card.id, studioFile(card))
  }));
}

export async function photoCatalog(scope: ShowcaseQuery) {
  const files = await studioFileIndex();
  const { order, rows, version } = await prisma.$transaction(async tx => {
    const order = await entries(tx,scope,files);
    const rows = await photoRows(tx, order.slice(0, photoBatchSize).map(([id]) => id), scope);
    return { order, rows, version: (await dataRevision(tx)).toString() };
  }, { timeout: 30_000 });
  return { order, cards: await photoDetails(rows), revision: version, scope };
}

export async function readPhotoBatch(expected: string, scope: ShowcaseQuery, input: string[] | string) {
  const data = await prisma.$transaction(async tx => {
    if ((await dataRevision(tx)).toString() !== expected) return null;
    if (Array.isArray(input)) return { rows: await photoRows(tx, input, scope) };
    const terms = searchTerms(input);
    const rows = await tx.card.findMany({ where: toShowcaseWhere(scope), select: { id:true, ...searchFields } });
    const ids = rows.flatMap(card => {
      const text = searchText(card);
      return terms.every(term => text.includes(term)) ? [card.id] : [];
    });
    return { ids };
  }, { timeout: 30_000 });
  if (!data) return null;
  return data.rows ? photoDetails(data.rows) : data.ids;
}
