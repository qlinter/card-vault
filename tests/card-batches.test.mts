import test from "node:test";
import assert from "node:assert/strict";
import { cardPages, cardPageSize, orderedCards } from "../lib/card-batches.ts";

test("card pages retain the original filter if a previous page ends in a deleted card", async () => {
  const filter = { id: { startsWith: "card-" } };
  const rows = Array.from({ length: cardPageSize * 2 }, (_, i) => ({ id: "card-" + String(i).padStart(5, "0") }));
  const expected = rows.map(row => row.id);
  const actual: string[] = [];
  const pages = cardPages(async ({ where, orderBy, take }) => {
    assert.deepEqual(orderBy, { id: "asc" });
    assert.equal(take, cardPageSize);
    const after = actual.at(-1);
    assert.deepEqual(where, after ? { AND: [filter, { id: { gt: after } }] } : filter);
    return rows.filter(row => !after || row.id > after).slice(0, take);
  }, filter);
  for await (const batch of pages) {
    assert.equal(batch.length, cardPageSize);
    actual.push(...batch.map(row => row.id));
    rows.splice(rows.indexOf(batch.at(-1)!), 1);
  }
  assert.deepEqual(actual, expected);
});

test("share pages restore selection order and reject a missing archive", async () => {
  const ids = Array.from({ length: cardPageSize + 1 }, (_, i) => String(i));
  const result = await orderedCards(ids, async batch => batch.reverse().map(id => ({ id })));
  assert.deepEqual(result.map(card => card.id), ids);
  await assert.rejects(orderedCards(ids, async batch => batch.slice(1).map(id => ({ id }))), /收藏数据/);
});
