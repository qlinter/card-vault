import { studioStyles, type StudioStyle } from "./ai-settings-core.js";
import type { CardImageRotation } from "./card-image-rotation.ts";

export const angles = [0, 90, 180, 270] as const;
export type Quad = [number, number, number, number, number, number, number, number];
export type Box = [number, number, number, number];
export type StudioFrame = { points?: Quad; rotation?: CardImageRotation | null };
export type StudioPhoto = { id: string; url: string; rotation: number };
export type StudioEntry = {
  mode: "follow" | "skip" | "generate";
  style?: StudioStyle["style"];
  source?: string;
  frame?: StudioFrame;
};
export type EntryDefaults = StudioStyle & {
  automatic: boolean;
  available: StudioStyle["style"][];
  services: Partial<Record<StudioStyle["style"], string>>;
  revisions: Partial<Record<StudioStyle["style"], string>>;
};
export const fullFrame: Quad = [0, 0, 1, 0, 1, 1, 0, 1];

export function isBox(value: unknown): value is Box {
  return Array.isArray(value) && value.length === 4 && value.every(n => Number.isFinite(n) && n >= 0 && n <= 1)
    && value[2] - value[0] >= .01 && value[3] - value[1] >= .01;
}

export function boxPoints([x, y, r, b]: Box): Quad {
  return [x, y, r, y, r, b, x, b];
}

// Coordinates are always in the EXIF-corrected original, before any manual turn.
export function validQuad(value: unknown): value is Quad {
  if (!Array.isArray(value) || value.length !== 8 || !value.every(n => Number.isFinite(n) && n >= 0 && n <= 1)) return false;
  for (let i = 0; i < 8; i += 2) {
    const next = (i + 2) % 8, end = (i + 4) % 8;
    const ux = value[next] - value[i], uy = value[next + 1] - value[i + 1];
    const vx = value[end] - value[next], vy = value[end + 1] - value[next + 1];
    if (ux * vy - uy * vx < .003 || Math.hypot(ux, uy) < .035) return false;
  }
  return value[0] < value[2] && value[6] < value[4] && value[1] < value[7] && value[3] < value[5];
}

export function parseFrame(value: unknown): StudioFrame | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { rotation, points } = value as StudioFrame;
  if (rotation !== undefined && rotation !== null && !angles.includes(rotation)) return null;
  if (points !== undefined && !validQuad(points)) return null;
  return { rotation, points };
}

export function parseStudioEntry(value: unknown): StudioEntry | undefined {
  if (typeof value === "string") {
    if (value.length > 2048) return;
    try { value = JSON.parse(value); } catch { return; }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const { mode, source, style, frame } = value as StudioEntry;
  if (!["follow","skip","generate"].includes(mode) || (style !== undefined && !studioStyles.includes(style))) return;
  if (source !== undefined && (typeof source !== "string" || !/^(?:new:[0-4]|queued:[^\s/]{1,128})$/.test(source))) return;
  if (frame !== undefined && !parseFrame(frame)) return;
  return { mode, source, style, frame: frame ? parseFrame(frame)! : undefined };
}

export function turnPoint(x: number, y: number, angle: number): [number, number] {
  if (angle === 90) return [1 - y, x];
  if (angle === 180) return [1 - x, 1 - y];
  if (angle === 270) return [y, 1 - x];
  return [x, y];
}

export function selectedAngle(frame: StudioFrame, original: number) {
  return frame.rotation === undefined ? (original || null) : frame.rotation;
}

// Intersect a unit-square ray with the source plane. The same homography is used
// for original pixels and for mapping detected boxes back into the crop editor.
export function quadTransform(p: Quad) {
  const [ax,ay,bx,by,cx,cy,dx,dy] = p;
  const ex = bx-cx, ey = by-cy, fx = dx-cx, fy = dy-cy;
  const sx = ax-bx+cx-dx, sy = ay-by+cy-dy, det = ex*fy-fx*ey;
  const g = (sx*fy-fx*sy)/det, h = (ex*sy-sx*ey)/det;
  const a = bx-ax+g*bx, b = dx-ax+h*dx, c = by-ay+g*by, d = dy-ay+h*dy;
  return (u: number, v: number): [number, number] => {
    const scale = 1 / (1 + g*u + h*v);
    return [(a*u + b*v + ax)*scale, (c*u + d*v + ay)*scale];
  };
}

export function regionWithin(box: Box, outer?: Quad): Quad | undefined {
  const quad = boxPoints(box);
  if (!outer) return validQuad(quad) ? quad : undefined;
  const project = quadTransform(outer);
  const mapped = [0,2,4,6].flatMap(i => project(quad[i],quad[i+1]).map(n=>Math.min(1, Math.max(0, n))));
  return validQuad(mapped) ? mapped : undefined;
}
