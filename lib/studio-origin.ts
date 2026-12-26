import { rename, readFile, lstat, unlink } from "node:fs/promises";
import { writeJsonAtomic } from "./atomic-json.js";
import { studioAssetVersion, studioDigest } from "./studio-crop.ts";
import type { StudioJob } from "./studio-jobs.ts";
import { angles,parseFrame,type StudioFrame } from "./studio-framing.ts";
import { normalizeReading,type StudioProof } from "./studio-assessment.ts";

type SourceBinding={photo:{id:string;version:string};frame:StudioFrame;proof:StudioProof};
function sourceBinding(value?:Pick<StudioJob,"photo"|"frame"|"proof">):SourceBinding | undefined {
  const photo=value?.photo,proof=value?.proof;
  const frame=parseFrame(value?.frame ?? {});
  if (!photo || typeof photo.id!=="string" || photo.id.length>128 || typeof photo.version!=="string" ||
      !/^[a-f0-9]{64}$/.test(photo.version) || !frame || !proof?.reading || !/^[a-f0-9]{64}$/.test(proof.stamp) ||
      !angles.some(value=>value===proof.angle)) return;
  const reading=normalizeReading(proof.reading);
  if (reading.presence!=="present") return;
  return {photo:{id:photo.id,version:photo.version},frame,
    proof:{stamp:proof.stamp,angle:proof.angle,reading,confirmed:proof.confirmed===true}};
}

type Origin = { kind: "upload" } | {
  kind: "ai";
  token: string;
  provider: StudioJob["provider"];
  imageModel: string;
  style: StudioJob["style"];
  archive: StudioJob["archive"];
  album: StudioJob["album"];
};

export function generatedOrigin(job: StudioJob): Origin {
  const { token, provider, imageModel, style, archive, album } = job;
  return { kind: "ai", token, provider, imageModel, style, archive, album };
}

// Bind origin to the bytes, so it survives backup/restore while an external
// replacement cannot inherit an old job. Never persist keys, prompts or endpoints.
export async function recordOrigin(file:string,origin:Origin | null,source?:Pick<StudioJob,"photo"|"frame"|"proof">) {
  const target = file + ".source.json";
  try {
    if (origin) {
      const version = studioAssetVersion(file, await lstat(file));
      writeJsonAtomic(target, { origin, binding:origin.kind==="ai" ? sourceBinding(source) : undefined, digest: await studioDigest(file, version) });
      return;
    }
  } catch { /* Keep a usable picture even when the optional record cannot be saved. */ }
  await unlink(target).catch(() => {});
}

export async function readOrigin(file:string) {
  return (await studioRecord(file))?.origin ?? null;
}

// Keep the source selection with the accepted image even when its old job is
// pruned, or a later experiment on this card is discarded.
export async function studioRecord(file:string):Promise<{origin:Origin;binding?:SourceBinding}|null> {
  try {
    const target = file + ".source.json";
    const meta = await lstat(target);
    if (!meta.isFile() || meta.size > 8192) return null;
    const { origin, digest, binding } = JSON.parse(await readFile(target, "utf8"));
    const stats = await lstat(file);
    if (!stats.isFile() || !origin || !/^[0-9a-f]{64}$/.test(digest) ||
        digest !== await studioDigest(file, studioAssetVersion(file, stats))) return null;
    if (origin.kind === "upload") return {origin:{kind:"upload"}};
    if (origin.kind !== "ai" || typeof origin.token !== "string" || typeof origin.imageModel !== "string" ||
        !["classic","album","archive","match"].includes(origin.style) || !["ivory","slate"].includes(origin.album) ||
        !["navy","wine","olive"].includes(origin.archive) || !["openai","minimax"].includes(origin.provider)) return null;
    return {origin:generatedOrigin(origin),binding:sourceBinding(binding)};
  } catch { return null; }
}

export function ownsPreview(job: StudioJob, candidate: string, origin: Origin | null) {
  if (origin) return origin.kind === "ai" && origin.token === job.token;
  return job.candidate === candidate;
}

// A restarted worker must not assign its current model or job to a prior returned image.
export async function finishStudioCheck(checking: string, destination: string) {
  await rename(checking, destination);
  const target = destination + ".source.json";
  try { await rename(checking + ".source.json", target); }
  catch { await unlink(target).catch(() => {}); }
}
