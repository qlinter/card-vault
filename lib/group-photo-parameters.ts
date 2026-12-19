import type { Box } from "./group-photo-geometry.ts";

export const photoBatchSize = 100;

export type PhotoAsset = {
  studio: string | null;
  thumb: string | null;
  crop: Box | null;
  version: string | null;
  revision: string;
};
