import assert from "node:assert/strict";
import test from "node:test";
import { toShareThemeCard } from "../lib/share-theme-domain.ts";
import { previewCover, previewImage, toPublicExportCard } from "../lib/share-export-data.ts";
import { shareCardCatalogSelect, sharePublicationInclude } from "../lib/share-card-catalog.ts";
import { storedShareSections } from "../lib/share-sections.ts";

test("share export mapping keeps only public card fields", () => {
  const input = {
    href: "cards/example.html",
    images: [previewImage("assets/images/example.jpg", 90)],
    item: {
      displayTitle: null,
      displayDescription: null,
      card: {
        id: "card-example",
        playerName: "Player",
        cardTitle: "Card",
        sport: "Basketball",
        team: "Team",
        year: "2024",
        brand: "Brand",
        productLine: "Line",
        subsetName: null,
        parallel: null,
        cardNumber: "1",
        serialNumber: null,
        serialRange: null,
        isRookie: true,
        isAutograph: false,
        autoType: null,
        isPatch: false,
        patchType: null,
        gradingCompany: null,
        grade: null,
        certNumber: null,
        publicDescription: "Public",
        purchasePrice: 999,
        currentValue: 1200,
        purchaseSource: "Private source",
        notes: "Private note",
        visibility: "private",
        tags: "Personal sorting",
        imagePath: "/media/local-file.png"
      }
    }
  };

  const themeCard = toShareThemeCard(input.item.card);
  assert.equal(themeCard.isRookie, true);
  const selected = sharePublicationInclude.items.include.card.select;
  assert.deepEqual(Object.keys(themeCard).sort(), Object.keys(selected).filter(key => key !== "images").sort());
  for (const [key, value] of Object.entries(themeCard)) assert.equal(value, Reflect.get(input.item.card, key), key);
  for (const key of ["notes","purchasePrice","visibility","tags","imagePath"]) assert.equal(key in themeCard, false, key);
  const exported = toPublicExportCard(input);
  assert.deepEqual(previewCover(null, [{ ...exported, images: [] }, exported]), { coverImage: "assets/images/example.jpg", coverRotation: 90 });
  assert.deepEqual(previewCover("/share-covers/custom.jpg", [exported]), { coverImage: "/share-covers/custom.jpg", coverRotation: 0 });
  assert.equal(exported.isRookie, true);
  assert.equal("publicDescription" in exported, false);
  const exportedRecord = exported as unknown as Record<string, unknown>;

  assert.equal(exported.description, "Public");
  assert.equal(exported.id, "card-example");
  assert.equal("purchasePrice" in exportedRecord, false);
  assert.equal("currentValue" in exportedRecord, false);
  assert.equal("purchaseSource" in exportedRecord, false);
  assert.equal("notes" in exportedRecord, false);
});

test("share publication loads ordered photos without picker or private financial fields", () => {
  const query = sharePublicationInclude.items.include.card.select;
  assert.equal(shareCardCatalogSelect.images.take, 1);
  assert.equal("take" in query.images, false);
  assert.deepEqual(query.images.orderBy, shareCardCatalogSelect.images.orderBy);
  for (const key of ["tags", "visibility", "notes", "purchasePrice", "transactions", "valuations", "expenses"]) {
    assert.equal(key in query, false, key);
  }
});

test("stored share sections preserve empty sections and the selected card order", () => {
  const sections = [
    { id: "b", title: "Empty", description: null, layout: "legacy" },
    { id: "a", title: "Group", description: "Story", layout: "rail" }
  ];
  const items = [
    { sectionId: "a", cardId: "second" }, { sectionId: null, cardId: "loose" },
    { sectionId: "missing", cardId: "other" }, { sectionId: "a", cardId: "first" }
  ];
  assert.deepEqual(storedShareSections(sections, items), [
    { ...sections[0], description: "", layout: "editorial", cardIds: [] },
    { ...sections[1], cardIds: ["second", "first"] }
  ]);
});
