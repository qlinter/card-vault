import type { CardFormValues } from "./card-form-values.ts";

const duplicateFields = [
  ["year", "年份", 1],
  ["brand", "品牌", 1],
  ["productLine", "产品线", 2],
  ["subsetName", "子系列", 1],
  ["cardNumber", "卡号", 3],
  ["parallel", "平行版本", 2],
  ["serialNumber", "编号", 3],
  ["serialRange", "编号范围", 1],
  ["gradingCompany", "评级机构", 1],
  ["grade", "评级", 1]
] as const satisfies readonly (readonly [keyof CardFormValues, string, number])[];

export type CardEntryDuplicateCandidate = {
  id: string;
  playerName: string;
  cardTitle: string;
  level: "high" | "possible";
  score: number;
  matches: string[];
  imageUrl?: string;
};

export function canonicalCardField(value: unknown): string {
  return typeof value === "string"
    ? value.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, "")
    : "";
}

export function scoreCardEntryDuplicate(
  input: CardFormValues,
  card: Partial<Record<keyof CardFormValues, unknown>>
): Pick<CardEntryDuplicateCandidate, "level" | "score" | "matches"> | null {
  const inputPlayer = canonicalCardField(input.playerName);
  const cardPlayer = canonicalCardField(card.playerName);
  const certMatches = Boolean(
    canonicalCardField(input.certNumber) && canonicalCardField(input.certNumber) === canonicalCardField(card.certNumber)
  );
  if (!certMatches && (!inputPlayer || inputPlayer !== cardPlayer)) return null;

  let score = certMatches ? 6 : 3;
  const matches = certMatches ? ["证书号"] : ["卡牌主体"];
  for (const [field, label, weight] of duplicateFields) {
    const inputValue = canonicalCardField(input[field]);
    if (inputValue && inputValue === canonicalCardField(card[field])) {
      score += weight;
      matches.push(label);
    }
  }
  if (!certMatches && matches.length < 2) return null;
  if (score < 5) return null;
  return {
    level: certMatches || score >= 8 ? "high" : "possible",
    score,
    matches
  };
}
