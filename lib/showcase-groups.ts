export const showcaseGroupPageSize = 48;
export type ShowcaseGroup = { name: string; count: number };
export type ShowcaseGroupPage = { groups: ShowcaseGroup[]; total: number; page: number };

export function normalizeGroupName(value: string | null): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

const hanCharacter = /\p{Script=Han}/u;
const englishGroupCollator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const chineseGroupCollator = new Intl.Collator("zh-CN", { numeric: true, sensitivity: "base" });

export function compareShowcaseGroupNames(left: string, right: string): number {
  const leftHasHan = hanCharacter.test(left);
  const rightHasHan = hanCharacter.test(right);
  if (leftHasHan !== rightHasHan) return leftHasHan ? 1 : -1;
  const compared = (leftHasHan ? chineseGroupCollator : englishGroupCollator).compare(left, right);
  return compared || (left < right ? -1 : left > right ? 1 : 0);
}

type GroupRow = { playerName: string; _count: { _all: number } };

// SQLite's default order is different from the wall's numeric and Chinese name order.
// Sort the grouped names before slicing, so no boundary changes with the page size.
export function orderedGroups(rows: GroupRow[]): ShowcaseGroup[] {
  const groups: ShowcaseGroup[] = [];
  for (const row of rows) {
    const name = normalizeGroupName(row.playerName);
    if (name) groups.push({ name, count: row._count._all });
  }
  return groups.sort((a, b) => compareShowcaseGroupNames(a.name, b.name));
}

export function groupPage(ordered: readonly ShowcaseGroup[], active?: string, search = "", page?: number): ShowcaseGroupPage {
  const filter = search.trim().toLowerCase();
  let groups = filter ? ordered.filter(group => group.name.toLowerCase().includes(filter)) : ordered;
  let activeIndex = active ? groups.findIndex(group => group.name === active) : -1;
  if (active && !filter && activeIndex === -1) {
    // A filter may leave the selected group empty. Never write it into the cached list.
    activeIndex = groups.findIndex(group => compareShowcaseGroupNames(group.name, active) > 0);
    if (activeIndex === -1) activeIndex = groups.length;
    groups = [...groups.slice(0, activeIndex), { name: active, count: 0 }, ...groups.slice(activeIndex)];
  }
  const target = page ?? Math.floor(Math.max(activeIndex, 0) / showcaseGroupPageSize) + 1;
  const current = Math.max(1, Math.min(target, Math.ceil(groups.length / showcaseGroupPageSize)));
  const offset = (current - 1) * showcaseGroupPageSize;
  return { groups: groups.slice(offset, offset + showcaseGroupPageSize), total: groups.length, page: current };
}
