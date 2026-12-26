import test from "node:test";
import assert from "node:assert/strict";
import { shareCardCatalogSelect, shareSearchSelect, shareSearchText } from "../lib/share-card-catalog.ts";
import { addSharePick, parseShareEditorDraft } from "../lib/share-editor-state.ts";
import { groupCounts, prioritizeSavedCards, shareImageSource, type SharePickerCard } from "../lib/share-picker.ts";

test("share matching retains literal and cross-field substring search without exposing the index", () => {
  const row = {
    id: "internal-123", playerName: "Jordan Lee", cardTitle: "Foil", sport: "Soccer", team: "Arctic",
    year: "2026", brand: "新卡", productLine: "Chrome", subsetName: null, parallel: "Gold 1%",
    cardNumber: "C4", serialNumber: "3", serialRange: "4", gradingCompany: "PSA", grade: "10",
    certNumber: "000918", tags: "My 私人分类"
  };
  for (const query of ["lee foil", "新卡 chrome", "gold 1%", "c4", "psa 10", "000918", "私人分类"]) {
    assert.equal(shareSearchText(row).includes(query), true, query);
  }
  for (const query of ["internal-123", "wrong tag", "1_"]) assert.equal(shareSearchText(row).includes(query), false, query);
  for (const field of ["notes", "transactions", "purchasePrice", "images", "publicDescription"]) assert.ok(!(field in shareSearchSelect));
  assert.ok(!("tags" in shareCardCatalogSelect));
});

test("the selected cards stay in saved order within each sport, and group counts merge equivalent labels", () => {
  const counts = groupCounts(["A", " A ", "B", ""].map(sport => ({ sport, _count: { _all: 2 } })));
  assert.equal(counts.find(item => item.sport === "A")?.count, 4);
  assert.equal(counts.find(item => item.sport === "未分类")?.count, 2);
  const groups = [{ sport: "A", ids: ["1", "2", "3", "4"] }, { sport: "B", ids: ["5"] }];
  const selected = [{ id: "5" }, { id: "4" }, { id: "2" }] as SharePickerCard[];
  assert.deepEqual(prioritizeSavedCards(groups, selected)[0].ids, ["4", "2", "1", "3"]);
  assert.deepEqual(groups[0].ids, ["1", "2", "3", "4"]);
});

test("switching share image sources preserves original rotation and handles missing studio images", () => {
  const card = { id: "photo", hasStudio: true, imagePath: "/media/a.jpg", imageRotation: 90 } as SharePickerCard;
  assert.equal(shareImageSource(card, true).imageRotation, 0);
  assert.match(shareImageSource(card, true).thumbnailPath!, /studio=thumbnail&id=photo/);
  assert.equal(shareImageSource(card, false).imageRotation, 90);
  assert.equal(shareImageSource({ ...card, hasStudio: false }, true).imagePath, "/media/a.jpg");
});

test("legacy drafts drop untouched entries and retain custom order and unsaved text across 10,000 cards", () => {
  const ids = Array.from({ length: 10000 }, (_, i) => "card-" + i);
  const drafts = Object.fromEntries(ids.map(id => [id, { sortOrder: "0", displayTitle: "", displayDescription: "" }]));
  drafts[ids[9999]].displayTitle = "Last";
  drafts[ids[9999]].sortOrder = "21";
  drafts[ids[4]].sortOrder = "3";
  drafts[ids[5]].displayDescription = "Not selected yet";
  const stored = JSON.stringify({ version: 1, snapshot: { selectedIds: [ids[9999], ids[4]], drafts } });
  const recovered = parseShareEditorDraft(stored, ids)!.snapshot;
  assert.deepEqual(Object.keys(recovered.drafts).sort(), [ids[4], ids[5], ids[9999]]);
  assert.equal(recovered.drafts[ids[9999]].sortOrder, "21");
  assert.equal(recovered.drafts[ids[5]].displayDescription, "Not selected yet");
  assert.equal(parseShareEditorDraft(stored, ids.slice(0,-1))!.snapshot.drafts[ids[4]].sortOrder, "1");
});

test("selecting another sport leaves hand-entered order and preselection overrides intact", () => {
  const original = {
    a: { sortOrder: "9", displayTitle: "Card A", displayDescription: "" },
    b: { sortOrder: "3", displayTitle: "Card B", displayDescription: "" },
    c: { sortOrder: "0", displayTitle: "Card C", displayDescription: "Before picking" }
  };
  const next = addSharePick(["a","b"], "c", original);
  assert.equal(next.a.sortOrder, "9");
  assert.equal(next.b.sortOrder, "3");
  assert.deepEqual(next.c, { ...original.c, sortOrder: "10" });
  assert.equal(original.c.sortOrder, "0");
  assert.deepEqual(addSharePick(["a"], "b", original), original);
});
