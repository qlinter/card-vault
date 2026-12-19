import "server-only";
import { Prisma } from "@prisma/client";
import type { CertificateLookup } from "./certificate-lookup";
import { prisma } from "./prisma";
import { importMatchKey, type ImportMatch } from "./import-matching";

function matchQuery(match: Exclude<ImportMatch, { kind: "certificate" }>) {
  const where = match.kind === "id" ? Prisma.sql`id=${match.id}`
    : Prisma.sql`playerName=${match.playerName} AND cardTitle=${match.cardTitle} AND sport=${match.sport} AND year IS ${match.year} AND parallel IS ${match.parallel} AND serialNumber IS ${match.serialNumber}`;
  // Each branch is bounded even when an archive identity is ambiguous.
  return Prisma.sql`SELECT ${importMatchKey(match)} AS matchKey, id FROM (SELECT id FROM Card WHERE ${where} ORDER BY id LIMIT 2)`;
}

/** Bound SQL variables and return at most two IDs per descriptor. */
export async function loadImportMatchIds(matches: ImportMatch[], certificates: CertificateLookup): Promise<Map<string, string[]>> {
  const distinct = [...new Map(matches.map(match => [importMatchKey(match), match])).values()];
  if (distinct.length > 100) throw new Error("导入匹配批次超过限制。");
  const grouped = new Map<string, string[]>();
  const queries = [];
  const lookup = distinct.some(match => match.kind === "certificate") ? await certificates.read(prisma) : null;
  for (const match of distinct) {
    if (match.kind === "certificate") grouped.set(importMatchKey(match), lookup!(match.certNumber).slice(0, 2));
    else queries.push(matchQuery(match));
  }
  if (!queries.length) return grouped;
  const rows = await prisma.$queryRaw<Array<{ matchKey: string; id: string }>>(Prisma.join(queries, " UNION ALL "));
  for (const row of rows) grouped.set(row.matchKey, [...(grouped.get(row.matchKey) || []), row.id]);
  return grouped;
}
