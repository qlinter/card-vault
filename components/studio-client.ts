"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { StudioEntry, StudioFrame } from "@/lib/studio-framing";
import type { singleStudioStatus, studioInventory } from "@/lib/studio-images";

export type StudioStatus = NonNullable<Awaited<ReturnType<typeof singleStudioStatus>>>;
export type Inventory = Omit<Awaited<ReturnType<typeof studioInventory>>, "versions" | "batch">;
export type Batch = NonNullable<Awaited<ReturnType<typeof studioInventory>>["batch"]>;
export type ReviewAction = "adopt" | "discard" | "recheck";

async function read<T>(query: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch("/api/studio" + query, { signal, cache: "no-store" });
  if (!response.ok) throw new Error();
  return response.json();
}

export const fetchBatch = (signal?: AbortSignal) => read<Batch>("?batch=1", signal);
export const fetchCardStatus = (id: string, signal?: AbortSignal) =>
  read<StudioStatus | null>("?id=" + encodeURIComponent(id), signal);

// A newer read or a local edit invalidates both the result and errors from an older request.
export function useStudioPolling<T>(
  fetchData: (signal: AbortSignal) => Promise<T>, apply: (data: T) => void, intervalMs: number,
  settings?: { hasKey: boolean; revision: number }
) {
  const [loadFailed, setLoadFailed] = useState(false);
  const request = useRef<AbortController | null>(null);
  const invalidate = useCallback(() => {
    request.current?.abort();
    request.current = null;
  }, []);
  const refresh = useCallback(async () => {
    invalidate();
    const controller = new AbortController();
    request.current = controller;
    try {
      const data = await fetchData(controller.signal);
      if (!controller.signal.aborted) { apply(data); setLoadFailed(false); }
    } catch {
      if (!controller.signal.aborted) setLoadFailed(true);
    } finally {
      if (request.current === controller) request.current = null;
    }
  }, [apply, fetchData, invalidate]);

  const { hasKey, revision } = settings ?? {};
  useEffect(() => {
    const onFocus = () => { if (revision !== undefined || !document.hidden) void refresh(); };
    onFocus();
    // A slow inventory request must be allowed to finish before the next timer tick.
    const poll = () => { if (!document.hidden && !request.current) void refresh(); };
    const timer = intervalMs ? setInterval(poll, intervalMs) : undefined;
    window.addEventListener("focus", onFocus);
    return () => { invalidate(); clearInterval(timer); window.removeEventListener("focus", onFocus); };
  }, [refresh, intervalMs, invalidate, hasKey, revision]);
  return { refresh, invalidate, loadFailed };
}

export const fetchInventory = (signal: AbortSignal) => read<Inventory>("", signal);

export type StudioOptions={revision?:string;frame?:StudioFrame;style?:StudioEntry["style"];photo?:{id:string;version:string}};
type StudioCommand =
  | ({id:string;action:"confirm"|"second-look"|"recheck";version:string;token:string;inputToken?:string;candidate?:string|null;acceptCost?:boolean} & StudioOptions)
  | { action: "selected"; revision: string; ids: string[]; limit?: number; requireConfidentFront?: boolean }
  | { action: "pause" | "resume" | "clear" | "missing" | "cancel"; token?: string; revision?: string }
  | { id: string; action?: "redo" | "adopt" | "discard" } & StudioOptions & Pick<StudioStatus, "version" | "candidate" | "assetVersion">;

export function postStudio(body: StudioCommand) {
  return fetch("/api/studio", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

export function updateStudioCard(id: string, { version, candidate, assetVersion, jobToken }: StudioStatus, action?: "redo" | ReviewAction, options?:StudioOptions) {
  if (action==="recheck") return postStudio({action,id,token:jobToken ?? "",version,candidate,acceptCost:true});
  return postStudio({ id, action, version, candidate, assetVersion, ...options });
}
