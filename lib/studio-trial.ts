import { type StudioStyle, type StudioRoute, normalizeStudioRoute, studioStyles, validStudioRoute } from "./ai-settings-core.js";
import { parseFrame, type StudioFrame } from "./studio-framing.ts";
import type { StudioRuntime } from "./ai-settings.ts";

export type TrialRequest = StudioStyle & {
  id:string; photo:{id:string;version:string}; frame:StudioFrame; route:StudioRoute;
};
export type TrialProgress = "quoted"|"reading"|"generating"|"checking"|"done"|"failed";
export type TrialResult = {index:number;ms:number;warning:string|null};
export type TrialView = {
  ticket:string; style:StudioStyle; offer:ReturnType<typeof trialOffer>; stage:TrialProgress; active:number;
  results:TrialResult[]; startedAt?:number; error?:string;
};
export function parseTrial(data:unknown):TrialRequest | null {
  if (!data || typeof data!=="object") return null;
  const {id,photo,style,archive,album,frame,route}=data as TrialRequest;
  if (typeof id!=="string" || !id || id.length>128 || typeof photo?.id!=="string" || !photo.id || photo.id.length>128 ||
    typeof photo.version!=="string" || !/^[a-f0-9]{64}$/.test(photo.version) || !studioStyles.includes(style) ||
    !["navy","wine","olive"].includes(archive) || !["ivory","slate"].includes(album)) return null;
  const region=parseFrame(frame);
  if (!region || !validStudioRoute(route)) return null;
  return {id,photo:{id:photo.id,version:photo.version},style,archive,album,frame:region,route:normalizeStudioRoute(route)};
}

export function trialOffer(settings:[StudioRuntime,StudioRuntime]) {
  const sameReader=settings[0].reader?.model===settings[1].reader?.model &&
    settings[0].reader?.provider===settings[1].reader?.provider &&
    settings[0].reader?.imageBase===settings[1].reader?.imageBase && settings[0].reader?.source===settings[1].reader?.source;
  const lines=settings.map((item,i)=>({
    reader:item.reader?.model,readerProvider:item.reader?.provider,imageProvider:item.provider,image:item.imageModel,
    reads:i===1 && sameReader ? 1 : 2
  }));
  return {lines,sameReader,reads:lines[0].reads+lines[1].reads,images:2};
}
