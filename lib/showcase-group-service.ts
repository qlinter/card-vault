import "server-only";
import { prisma, dataRevision } from "./prisma";
import { scoutIdentity } from "./scout-identity";
import { createRevisionCache } from "./revision-cache";
import { toShowcaseWhere, type ShowcaseQuery } from "./showcase";
import { groupPage, orderedGroups, type ShowcaseGroup } from "./showcase-groups";

const names = createRevisionCache<ShowcaseGroup[]>({ maxEntries: 4, maxBytes: 8 * 1024 * 1024 });

async function readGroups(q: string | undefined, guest: boolean) {
  const rows = await prisma.card.groupBy({
    by: ["playerName"], where: toShowcaseWhere({ q }, guest), _count: { _all: true }
  });
  return orderedGroups(rows);
}

export async function loadShowcaseGroups(scope: ShowcaseQuery, guest: boolean, name?: string, page?: number) {
  // Cache only the ordered counts, never page selections. A visibility change also
  // increments the data revision. Keep owners, guests and collections separate.
  const key = JSON.stringify([scoutIdentity(), guest, scope.q]);
  const revision = (await dataRevision()).toString();
  const cached = await names.get(key, revision, async () => {
    const createdAt = Date.now();
    const value = await readGroups(scope.q, guest);
    const weight = value.reduce((bytes, group) => bytes + group.name.length * 2 + 96, key.length * 2);
    return { value, createdAt, expiresAt: createdAt + 60_000, weight };
  });
  const current = (await dataRevision()).toString() === revision ? cached : await readGroups(scope.q, guest);
  return groupPage(current, scope.group, name, page);
}
