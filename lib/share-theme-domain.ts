import type { Card } from "@prisma/client";

// Keep database reads and in-memory publication on the same explicit allowlist.
export const publicShareFields = {
  id: true, playerName: true, cardTitle: true, sport: true, team: true,
  year: true, brand: true, productLine: true, subsetName: true, parallel: true,
  cardNumber: true, serialNumber: true, serialRange: true,
  gradingCompany: true, grade: true, certNumber: true,
  isRookie: true, isAutograph: true, autoType: true, isPatch: true, patchType: true,
  publicDescription: true
} as const;

export type ShareThemeCard = Pick<Card, keyof typeof publicShareFields>;
const publicKeys = Object.keys(publicShareFields) as (keyof ShareThemeCard)[];

export function toShareThemeCard(card: ShareThemeCard): ShareThemeCard {
  return Object.fromEntries(publicKeys.map(key => [key, card[key]])) as ShareThemeCard;
}

export const shareThemeFields = ["title", "subtitle", "description", "themeNarrative", "themeHighlights", "groupNotes"] as const;

export type ShareThemeField = (typeof shareThemeFields)[number];
export type ShareThemeValues = Record<ShareThemeField, string>;
