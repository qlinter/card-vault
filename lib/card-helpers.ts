import type { Prisma } from "@prisma/client";
import type { PortfolioFilterField } from "./portfolio-analysis-types.ts";
import { searchTerms } from "./search-terms.ts";

type CardFilterInput = Partial<Record<PortfolioFilterField | "sort", string>>;

const textFilters = [
  "sport", "team", "year", "brand", "productLine", "subsetName", "parallel", "cardNumber",
  "autoType", "patchType", "gradingCompany", "grade", "certNumber", "visibility", "collectionStatus"
] as const satisfies readonly (keyof Prisma.CardWhereInput)[];
const flags = ["isRookie", "isSerialNumbered", "isJerseyMatch", "isAutograph", "isPatch"] as const;
const searchFields = [
  "playerName", "cardTitle", "sport", "team", "year", "brand", "productLine", "subsetName",
  "parallel", "cardNumber", "serialNumber", "serialRange", "gradingCompany", "grade",
  "certNumber", "autoType", "patchType"
] as const satisfies readonly (keyof Prisma.CardWhereInput)[];

export function stringifyTags(tags: string[] | null | undefined): string {
  return (tags ?? []).join(", ");
}

export function splitTagString(value: string | null): string[] {
  return (value ?? "").split(",").map(tag => tag.trim()).filter(Boolean);
}

export function buildCardFilters(input: CardFilterInput): Prisma.CardWhereInput {
  const andParts: Prisma.CardWhereInput[] = [];

  for (const term of searchTerms(input.q)) {
    andParts.push({
      OR: [
        ...searchFields.map(field => ({ [field]: { contains: term } })),
        { transactions: { some: { kind: {in:["purchase","gift_in"]}, source: { contains: term } } } },
        { tags: { contains: term } },
        { publicDescription: { contains: term } },
        { notes: { contains: term } }
      ]
    });
  }

  for (const field of textFilters) {
    const value = input[field];
    if (value) andParts.push({ [field]: field === "cardNumber" || field === "certNumber" ? { contains: value } : value });
  }
  for (const field of flags) {
    const value = input[field];
    if (value === "true" || value === "false") andParts.push({ [field]: value === "true" });
  }

  const oneOfOneRanges = ["1", "/1", "1/1"];
  if (input.isOneOfOne === "true") {
    andParts.push({ serialRange: { in: oneOfOneRanges } });
  } else if (input.isOneOfOne === "false") {
    andParts.push({ OR: [{ serialRange: null }, { serialRange: { notIn: oneOfOneRanges } }] });
  }

  if (input.isGraded === "true") {
    andParts.push({ grade: { not: null } });
  } else if (input.isGraded === "false") {
    andParts.push({ grade: null });
  }

  return andParts.length ? { AND: andParts } : {};
}

export function buildCardSorting(sort?: string): Prisma.CardOrderByWithRelationInput[] {
  switch (sort) {
    case "yearAsc":
      return [{ year: "asc" }, { createdAt: "desc" }, { id: "asc" }];
    case "yearDesc":
      return [{ year: "desc" }, { createdAt: "desc" }, { id: "asc" }];
    case "costCnyAsc":
      return [{ report: { remainingCostMinor: { sort: "asc", nulls: "last" } } }, { id: "asc" }];
    case "costCnyDesc":
      return [{ report: { remainingCostMinor: { sort: "desc", nulls: "last" } } }, { id: "asc" }];
    case "valueCnyAsc":
      return [{ report: { valueMinor: { sort: "asc", nulls: "last" } } }, { id: "asc" }];
    case "valueCnyDesc":
      return [{ report: { valueMinor: { sort: "desc", nulls: "last" } } }, { id: "asc" }];
    default:
      return [{ createdAt: "desc" }, { id: "asc" }];
  }
}
