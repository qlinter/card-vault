export type StudioCard = { id: string; cardTitle?: string; images: { id: string; path: string; rotation: number }[] };
export function studioAssetName(card: StudioCard, legacy: boolean): string | null;
export function studioFilename(card: StudioCard, exists?: (name: string) => boolean): string | null;
export function studioFiles(directory: string): Promise<Set<string>>;
export function studioFileStatus(files: ReadonlySet<string>, name: string): "ready" | "review" | "missing";
