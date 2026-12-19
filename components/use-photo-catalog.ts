"use client";

import { useEffect, useMemo, useState } from "react";
import type { PhotoCandidate, PhotoCatalog } from "@/lib/group-photo-catalog";
import { photoBatchSize } from "@/lib/group-photo-parameters";
import { searchTerms } from "@/lib/search-terms";

async function request<T>(catalog: PhotoCatalog, input: string | string[], signal: AbortSignal): Promise<T[]> {
  const response = await fetch("/api/studio/group-cards", {
    method:"POST", headers:{"Content-Type":"application/json"}, signal,
    body:JSON.stringify({scope:catalog.scope, revision:catalog.revision, input})
  });
  if (!response.ok) throw new Error("Photo selection changed");
  return response.json();
}

export function usePhotoCatalog(catalog: PhotoCatalog, query: string, shown: number) {
  const [ordered, setOrdered] = useState(() => catalog.order.map(([id]) => id));
  const index = useMemo(() => new Map(catalog.order.map(row => [row[0],row])), [catalog]);
  const [details, setDetails] = useState(() => new Map(catalog.cards.map(card => [card.id,card])));
  const [result, setResult] = useState<{text:string; ids:Set<string>; failed?:boolean}>();
  const [loadFailure, setLoadFailure] = useState("");
  const text = query.trim();
  const searching = Boolean(text);
  const remote = searching && catalog.order.length > photoBatchSize;
  useEffect(() => {
    if (!remote) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const ids = await request<string>(catalog, text, controller.signal);
        if (!controller.signal.aborted) setResult({text,ids:new Set(ids)});
      } catch {
        if (!controller.signal.aborted) setResult({text,ids:new Set(),failed:true});
      }
    }, 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [catalog, remote, text]);

  const pending = remote && result?.text !== text;
  const terms = searchTerms(text);
  const visible = !searching ? ordered : pending ? [] : remote ? ordered.filter(id => result?.ids.has(id)) :
    ordered.filter(id => terms.every(term => details.get(id)?.searchText.includes(term)));
  const page = visible.slice(0,shown);
  const next = page.filter(id => !details.has(id)).slice(0,photoBatchSize);
  const key = next.length ? JSON.stringify(next) : "";
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    request<PhotoCandidate>(catalog,JSON.parse(key),controller.signal).then(cards => {
      if (controller.signal.aborted) return;
      setLoadFailure("");
      setDetails(previous => {
        const updated = new Map(previous);
        for (const card of cards) updated.set(card.id,card);
        return updated;
      });
    }).catch(() => { if (!controller.signal.aborted) setLoadFailure(key); });
    return () => controller.abort();
  },[catalog,key]);

  const failed = (remote && result?.text===text && result.failed) || Boolean(key && key===loadFailure);
  const shownCards = page.flatMap(id => details.get(id) ?? []);
  const available = (id: string) => details.has(id) ? Boolean(details.get(id)?.studio) : index.get(id)?.[2];
  const restricted = (id: string) => details.has(id) ? details.get(id)?.visibility!=="public" : index.get(id)?.[1];
  function updateCard(id:string, patch: Partial<PhotoCandidate>) {
    setDetails(previous => {
      const card = previous.get(id);
      return card ? new Map(previous).set(id,{ ...card, ...patch }) : previous;
    });
  }
  // Large mosaics can include cards that the owner never scrolled into view.
  async function materialize(ids:string[], signal:AbortSignal) {
    const all = new Map(details);
    const unseen = ids.filter(id => !all.has(id));
    for (let i=0; i<unseen.length; i+=photoBatchSize) {
      const cards = await request<PhotoCandidate>(catalog, unseen.slice(i,i+photoBatchSize),signal);
      for (const card of cards) all.set(card.id,card);
    }
    return ids.map(id => all.get(id)!);
  }
  return { ordered, setOrdered, visible, shownCards, searching, pending, failed, loading:Boolean(key),
    available, restricted, updateCard, materialize };
}
