import { currentFinancialCutoff } from "./financial-business-day.ts";
import "server-only";
import { createRevisionCache } from "./revision-cache";
import { createPortfolioCacheBoundary } from "./portfolio-cache-boundary";
import { createDataCollector } from "./portfolio-workspace";
import type { DataWorkspace } from "./portfolio-workspace-types";
import { createDataRowSelector } from "./portfolio-data-rows";
import { loadPortfolioSnapshot, type PortfolioSnapshotResult } from "./portfolio-snapshot-service";
import { normalizePortfolioFilterInput } from "./portfolio-analysis-scope";
import { OperationError, operationMessages } from "./operation-errors";
import { scoutIdentity } from "./scout-identity";
import { dataRevision, prisma } from "./prisma";
import { createPortfolioActivity } from "./portfolio-activity";
import { countOpenFollowUps } from "./collection-task-service";
import { buildCardFilters } from "./card-helpers";
import { dataTab } from "./portfolio-navigation";

type Loaded = { result: PortfolioSnapshotResult; workspace: DataWorkspace; activity: ReturnType<typeof createPortfolioActivity>["totals"] };
const cache = createRevisionCache<Loaded & { selectRows: ReturnType<typeof createDataRowSelector>; asOf: number; validUntil: number }>();

export async function loadPortfolioData(value: unknown, state: Record<string, string | undefined>) {
  const query = normalizePortfolioFilterInput(value);
  const tab = dataTab(state.tab);
  const includeDetails = tab === "trends";
  const key = JSON.stringify([scoutIdentity(), Object.entries(query).sort(([a], [b]) => a.localeCompare(b)), includeDetails]);
  for (let attempt = 0; attempt < 3; attempt++) {
    const before = (await dataRevision()).toString();
    const load = async () => {
      const asOf = new Date(), boundary = createPortfolioCacheBoundary(asOf);
      const activity = createPortfolioActivity(asOf);
      const cutoff = currentFinancialCutoff(asOf);
      const collector = createDataCollector(cutoff);
      const result = await loadPortfolioSnapshot(query, { asOf: cutoff, allowEmpty: true, includeDetails,
        onReportingBatch: (reporting, originals) => { collector.add(reporting, originals); boundary.add(originals); activity.add(originals); } });
      if ((await dataRevision()).toString() !== before) throw new OperationError("data_changed", operationMessages.dataChanged);
      const validUntil = Math.min(boundary.expiresAt(), activity.expiresAt());
      if (Date.now() >= validUntil || Date.now() < asOf.getTime()) throw new OperationError("data_changed", operationMessages.dataChanged);
      const workspace = collector.finishAll();
      const loaded = { result, workspace, activity: activity.totals, selectRows: createDataRowSelector(workspace.rows), asOf: asOf.getTime(), validUntil };
      return { value: loaded, createdAt: asOf.getTime(), expiresAt: validUntil, weight: Buffer.byteLength(JSON.stringify({ result, workspace })) + workspace.rows.length * 32 };
    };
    try {
      // Preferences and reminder state are not part of the financial revision.
      const [loaded, settings, followupOpenCount] = await Promise.all([
        cache.get(key, before, load),
        tab === "overview" ? prisma.managementSettings.findUnique({ where: { id: "default" } }) : null,
        tab === "overview" ? countOpenFollowUps(buildCardFilters(query), new Date()) : 0
      ]);
      if ((await dataRevision()).toString() !== before || Date.now() >= loaded.validUntil || Date.now() < loaded.asOf) continue;
      return { result: loaded.result, activity: loaded.activity, followupOpenCount,
        monthly: settings?.digestCadence === "monthly", workspace: { ...loaded.workspace,
        ...(tab === "details" ? loaded.selectRows(state) : { rows: [] }) } };
    } catch (error) {
      if (!(error instanceof OperationError && error.code === "data_changed")) throw error;
    }
  }
  throw new OperationError("data_changed", operationMessages.dataChanged);
}
