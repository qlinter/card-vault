import { canonicalCardField } from "./card-entry-duplicate-domain.ts";

export type ImportValues = Record<string, string | boolean>;
export type ImportMatch = { kind: "id"; id: string } | { kind: "certificate"; certNumber: string } | {
  kind: "archive"; playerName: string; cardTitle: string; sport: string; year: string | null; parallel: string | null; serialNumber: string | null;
};

export function importMatch(values: ImportValues): ImportMatch {
  const text = (key: string) => String(values[key] ?? "").trim();
  const id = text("id");
  if (id) return { kind: "id", id };
  const certNumber = canonicalCardField(values.certNumber);
  if (certNumber) return { kind: "certificate", certNumber };
  return {
    kind: "archive", playerName: text("playerName"), cardTitle: text("cardTitle"), sport: text("sport"),
    year: text("year") || null, parallel: text("parallel") || null, serialNumber: text("serialNumber") || null
  };
}
export function importMatchKey(value: ImportMatch): string { return JSON.stringify(value); }
export function cardMatchesImport(card: { id: string; certNumber: string | null; playerName: string; cardTitle: string; sport: string; year: string | null; parallel: string | null; serialNumber: string | null }, match: ImportMatch): boolean {
  if (match.kind === "id") return card.id === match.id;
  if (match.kind === "certificate") return canonicalCardField(card.certNumber) === match.certNumber;
  return card.playerName === match.playerName && card.cardTitle === match.cardTitle && card.sport === match.sport && card.year === match.year && card.parallel === match.parallel && card.serialNumber === match.serialNumber;
}
