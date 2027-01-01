import { isStaleValuation, valuationAgeDays } from "./financial-business-day.ts";
import { isOwnedCollectionStatus } from "./card-stats.ts";

export type TaskCard = {
  id: string; playerName: string; cardTitle: string; collectionStatus: string;
  updatedAt: Date; createdAt: Date; _count: { images: number; transactions: number };
  valuations: Array<{ valuedAt: Date; currency?: string }>; reportingCurrency?: string; hasUnknownPurchase?: boolean;
  tracking?: { statusStartedAt: Date; statusDateEstimated: boolean; statusRevision: number; imagesRevision: number; purchaseRevision: number; valuationRevision: number } | null;
};
export type CollectionTask = { id: string; cardId: string; playerName: string; cardTitle: string; kind: "images" | "purchase" | "valuation" | "stale" | "grading" | "listed"; fingerprint: string; days: number; state?: string; dateEstimated?: boolean };
type FollowUpCard = Pick<TaskCard, "id" | "collectionStatus" | "updatedAt"> & {
  tracking?: Pick<NonNullable<TaskCard["tracking"]>, "statusStartedAt" | "statusRevision" | "statusDateEstimated"> | null;
};

function taskKey(id: string, kind: CollectionTask["kind"], date: Date, revision: number) {
  return { id: id + ":" + kind, fingerprint: kind + ":" + date.toISOString() + (revision ? ":" + revision : "") };
}

// The overview needs only status changes and snooze state, never image or finance history.
export function followUpTask(card: FollowUpCard, now: Date) {
  const kind = card.collectionStatus;
  if (kind !== "grading" && kind !== "listed") return;
  const date = card.tracking?.statusStartedAt ?? card.updatedAt;
  const days = Math.floor((now.getTime() - date.getTime()) / 86400000);
  if (days < 180) return;
  return { ...taskKey(card.id, kind, date, card.tracking?.statusRevision ?? 0), kind, days, dateEstimated: card.tracking?.statusDateEstimated ?? true } as const;
}

export function deriveCollectionTasks(cards: TaskCard[], now = new Date(), asOf = now): CollectionTask[] {
  const tasks: CollectionTask[] = [];
  const nowTime = now.getTime();
  const age = (date: Date) => Math.max(0, Math.floor((nowTime - date.getTime()) / 86400000));
  for (const card of cards) {
    const add = (kind: Exclude<CollectionTask["kind"], "grading" | "listed">, date: Date) => {
      const revisionKey = kind === "images" ? "imagesRevision" : kind === "purchase" ? "purchaseRevision" : "valuationRevision";
      const revision = card.tracking?.[revisionKey] ?? 0;
      tasks.push({ ...taskKey(card.id, kind, date, revision), cardId: card.id, playerName: card.playerName, cardTitle: card.cardTitle,
        kind, days: kind === "stale" ? valuationAgeDays(date,asOf) : age(date) });
    };
    if (!card._count.images) add("images", card.createdAt);
    if (isOwnedCollectionStatus(card.collectionStatus)) {
      if (!card._count.transactions || card.hasUnknownPurchase) add("purchase", card.createdAt);
      // Reporting prefers a direct quote, even when a newer foreign one exists.
      let direct: Date | undefined, other: Date | undefined;
      for (const { valuedAt, currency } of card.valuations) {
        if (valuedAt > asOf || !Number.isFinite(valuedAt.getTime())) continue;
        if ((currency ?? "CNY") === (card.reportingCurrency ?? "CNY")) {
          if (!direct || valuedAt > direct) direct = valuedAt;
        } else if (!other || valuedAt > other) other = valuedAt;
      }
      const latest = direct ?? other;
      if (!latest) add("valuation", card.createdAt);
      else if (isStaleValuation(latest, asOf)) add("stale", latest);
    }
    const followup = followUpTask(card, now);
    if (followup) tasks.push({ ...followup, cardId: card.id, playerName: card.playerName, cardTitle: card.cardTitle });
  }
  return tasks.sort((a, b) => b.days - a.days || a.id.localeCompare(b.id));
}
export function taskIsVisible(task: Pick<CollectionTask, "fingerprint">, state: { fingerprint: string; status: string; snoozedUntil: Date | null } | undefined, now = new Date()) {
  if (!state || state.fingerprint !== task.fingerprint || state.status === "open") return true;
  return state.status === "snoozed" && (!state.snoozedUntil || state.snoozedUntil <= now);
}
