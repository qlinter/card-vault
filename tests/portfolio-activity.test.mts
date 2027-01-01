import assert from "node:assert/strict";
import test from "node:test";
import { createPortfolioActivity } from "../lib/portfolio-activity.ts";
import { followUpTask, taskIsVisible } from "../lib/collection-tasks.ts";
import type { PortfolioCardRecord } from "../lib/portfolio-analysis-types.ts";

const now = new Date("2026-09-07T04:00:00Z");
const ago = (days: number, delta = 0) => new Date(now.getTime() - days * 86400000 + delta);
const amount = { amountMinor: 100n, currency: "CNY" };
const base: PortfolioCardRecord = {
  playerName: "Fixture", sport: "Golf", collectionStatus: "sold", gradingCompany: null, grade: null,
  isRookie: false, isAutograph: false, isPatch: false, expenses: [], transactions: [], valuations: []
};

test("portfolio activity counts original events across batches and includes both ends of each window", () => {
  const activity = createPortfolioActivity(now);
  activity.add([{ ...base, createdAt: ago(7),
    transactions: ["purchase", "sale"].map(kind => ({ ...amount, kind, occurredAt: now })),
    valuations: [ago(7, -1), ago(30), ago(30, -1), ago(0, 1)].map(valuedAt =>
      ({ ...amount, valuedAt, createdAt: now, source: "manual" }))
  }]);
  activity.add([{ ...base, createdAt: ago(30), transactions: [{ ...amount, kind: "sale", occurredAt: ago(10) }] }]);
  assert.deepEqual(activity.totals, {
    weekly: { newCards: 1, sales: 1, valuations: 0 },
    monthly: { newCards: 2, sales: 2, valuations: 2 }
  });
  assert.equal(activity.expiresAt(), now.getTime() + 1);
});

test("cached activity expires as soon as events enter or leave either window", () => {
  const activity = createPortfolioActivity(now);
  activity.add([{ ...base, createdAt: ago(31) }]);
  assert.equal(activity.expiresAt(), Infinity);
  activity.add([{ ...base, createdAt: ago(28) }]);
  assert.equal(activity.expiresAt(), ago(-2, 1).getTime());
  activity.add([{ ...base, createdAt: ago(6) }]);
  assert.equal(activity.expiresAt(), ago(-1, 1).getTime());
  activity.add([{ ...base, createdAt: ago(0, 7000) }]);
  assert.equal(activity.expiresAt(), ago(0, 7000).getTime());
  assert.equal(activity.totals.weekly.newCards, 1);
});

test("follow-ups honor 180 days, snooze expiry and changes of status revision", () => {
  const card = { id: "test", collectionStatus: "listed", updatedAt: ago(180, 1) };
  assert.equal(followUpTask(card, now), undefined);
  const tracking = { statusStartedAt: ago(180), statusRevision: 2, statusDateEstimated: false };
  const task = followUpTask({ ...card, tracking }, now);
  assert.ok(task);
  assert.equal(task.days, 180);
  assert.equal(task.id, "test:listed");
  assert.equal(taskIsVisible(task, { ...task, status: "snoozed", snoozedUntil: ago(0, 1) }, now), false);
  assert.equal(taskIsVisible(task, { ...task, status: "snoozed", snoozedUntil: now }, now), true);
  const handled = { fingerprint: task.fingerprint, status: "done", snoozedUntil: null };
  assert.equal(taskIsVisible(task, handled, now), false);
  const reopened = followUpTask({ ...card, tracking: { ...tracking, statusRevision: 3 } }, now);
  assert.ok(reopened);
  assert.equal(taskIsVisible(reopened, handled, now), true);
  assert.equal(followUpTask({ ...card, tracking, collectionStatus: "holding" }, now), undefined);
});
