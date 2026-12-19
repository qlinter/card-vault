import type { Stats } from "node:fs";

export function studioAssetVersion(file: string, stats: Stats): string;
export function inspectStudioImage(file: string, mode?: "quick" | "decode" | "verify", damaged?: ReadonlySet<string>): Promise<{version:string; valid:boolean} | null>;
export function knownDamage(dataDir: string): Promise<Set<string>>;
export function saveDamageReport(dataDir: string, versions: Set<string>): void;
