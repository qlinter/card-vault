import assert from "node:assert/strict";
import test from "node:test";
import { groupPage, orderedGroups, showcaseGroupPageSize } from "../lib/showcase-groups.ts";
import { toShowcaseWhere, showcaseSqlScope } from "../lib/showcase.ts";

const row = (playerName: string, count = 1) => ({ playerName, _count: { _all: count } });

test("wall and neighbor search share brand and parallel but keep owner-only fields private", () => {
  for (const guest of [false, true]) {
    const filter = { q: "Card", group: "A" };
    const where = JSON.stringify(toShowcaseWhere(filter, guest));
    const sql = showcaseSqlScope(filter, guest).sql;
    for (const column of ["brand", "parallel", "cardTitle", "productLine"]) {
      assert.ok(where.includes('"' + column + '"'));
      assert.ok(sql.includes("candidate." + column));
    }
    for (const column of ["team", "sport", "tags"]) {
      assert.equal(where.includes('"' + column + '"'), !guest);
      assert.equal(sql.includes("candidate." + column), !guest);
    }
    assert.equal(where.includes('"visibility":"public"'), guest);
    assert.equal(sql.includes("candidate.visibility"), guest);
    assert.ok(!where.includes("notes") && !sql.includes("notes"));
  }
});

test("group pages are bounded and retain numeric and Chinese order with the active group visible", () => {
  const rows = Array.from({ length: 100 }, (_, i) => row("Name " + (100 - i)));
  rows.unshift(row("张三"), row("李四"), row("  "));
  const ordered = orderedGroups(rows);
  const first = groupPage(ordered);
  assert.equal(first.groups.length, showcaseGroupPageSize);
  assert.equal(first.total, 102);
  assert.equal(first.groups[1].name, "Name 2");
  const last = groupPage(ordered, "Name 99");
  assert.equal(last.page, 3);
  assert.deepEqual(last.groups.map(item => item.name), ["Name 97", "Name 98", "Name 99", "Name 100", "李四", "张三"]);
  assert.deepEqual(groupPage(ordered, undefined, "", 999), last);
  const second = groupPage(ordered, undefined, "", 2);
  assert.equal(new Set([...first.groups, ...second.groups, ...last.groups].map(group => group.name)).size, 102);
});

test("group search treats typed characters literally and never inserts unrelated names into results", () => {
  const ordered = orderedGroups([row("Blue 10%", 3), row("Blue _ 2"), row("Blue 10")]);
  assert.deepEqual(groupPage(ordered, "Missing", "  bLUE 10%  ").groups, [{ name: "Blue 10%", count: 3 }]);
  assert.deepEqual(groupPage(ordered, "Missing", "Other"), { groups: [], total: 0, page: 1 });
  assert.deepEqual(groupPage([], "Missing").groups, [{ name: "Missing", count: 0 }]);
  assert.equal(groupPage(ordered, "Missing").total, 4);
  assert.equal(ordered.length, 3);
});
