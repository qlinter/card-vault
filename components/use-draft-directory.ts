"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { draftPageSize } from "@/lib/card-entry-domain";
import type { CardEntryDraftSummary, DraftPage } from "@/lib/card-entry-drafts";

// The first page is server-rendered. Load older or matching drafts only when requested.
export function useDraftDirectory(initial: DraftPage) {
  const [listing, setListing] = useState(initial);
  const [total, setTotal] = useState(initial.total);
  const active = useRef<{ q: string; page: number } | null>(null);
  const [request, setRequest] = useState(active.current);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const q = request?.q ?? "";
  const page = request?.page ?? 1;
  const pages = Math.max(1, Math.ceil(listing.total / draftPageSize));

  const browse = useCallback((term: string, number: number) => {
    setFailed(false);
    setBusy(true);
    active.current = { q: term, page: number };
    setRequest(active.current);
  }, []);

  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q: request.q.trim(), page: String(request.page) });
        const result = await fetch("/api/card-entry/drafts?" + params, { signal, cache: "no-store" });
        if (!result.ok) throw new Error();
        const data = await result.json() as DraftPage;
        if (signal.aborted || request !== active.current) return;
        const last = Math.max(1, Math.ceil(data.total / draftPageSize));
        if (request.page > last) {
          browse(request.q, last);
          return;
        }
        if (!request.q.trim()) setTotal(data.total);
        setListing(data);
        setBusy(false);
      } catch {
        if (signal.aborted || request !== active.current) return;
        setBusy(false);
        setFailed(true);
      }
    }, request.q ? 200 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [request, browse]);

  const remember = useCallback((draft: CardEntryDraftSummary, added: boolean) => {
    if (added) setTotal(n => n + 1);
    // An autosave can change the order and which results match an open search.
    if (active.current) {
      browse(active.current.q, active.current.page);
      return;
    }
    setListing(previous => ({
      total: previous.total + Number(added),
      items: [draft, ...previous.items.filter(row => row.id !== draft.id)].slice(0, draftPageSize)
    }));
  }, [browse]);

  function removed(id: string) {
    setTotal(n => n - 1);
    setListing(previous => ({ total: previous.total - 1, items: previous.items.filter(row => row.id !== id) }));
    if (request || total > draftPageSize) browse(q, page);
  }

  function replace(latest: CardEntryDraftSummary) {
    setListing(previous => ({ ...previous, items: previous.items.map(row => row.id === latest.id ? latest : row) }));
  }

  return { items: listing.items, total, q, page, pages, busy, failed, browse, remember, removed, replace };
}
