export const mediaDirectories: Readonly<Record<"cardImage" | "queueSource" | "shareCover" | "shareBackground", string>>;
type PathResolver = (projectRoot?: string, env?: Record<string, string | undefined>) => string;
export const resolveDataDir: PathResolver;
export const resolveDbPath: PathResolver;
export const resolveUploadsDir: PathResolver;
export const resolveThumbnailsDir: PathResolver;
export const resolveEntryQueueDir: PathResolver;
export const resolveShareCoversDir: PathResolver;
export const resolveShareBackgroundsDir: PathResolver;
