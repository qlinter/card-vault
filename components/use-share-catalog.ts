"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { parseShareEditorDraft } from "@/lib/share-editor-state";
import {
  prioritizeSavedCards, shareImageSource, sharePickerBatchSize, sportName,
  type ShareCatalog, type ShareGroupIds, type SharePickerCard
} from "@/lib/share-picker";

const changed = "收藏数据已变化，请重新打开分享页并核对选卡。";
const unavailable = "数据加载失败，请重试。";

async function readBatch<T>(revision: string, input: string | string[], signal?: AbortSignal): Promise<T[]> {
  const response = await fetch("/api/share-catalog", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ revision, input }), cache: "no-store", signal
  });
  if (!response.ok) throw new Error(response.status === 409 ? changed : unavailable);
  return response.json();
}

function errorMessage(error: unknown) {
  return error instanceof Error && error.message === changed ? changed : unavailable;
}

// Keep the editor's opening snapshot stable when Next refreshes the image source.
// The full ID list is first requested on expansion or when validating a stored draft.
export function useShareCatalog(initial: ShareCatalog, studio: boolean) {
  const [catalog] = useState(initial);
  const [loaded, setLoaded] = useState(() => new Map(catalog.selected.map(card => [card.id, card])));
  const cards = useMemo(() => new Map(Array.from(loaded, ([id, card]) => [id, shareImageSource(card, studio)])), [loaded, studio]);
  const fullIndex = useRef<Promise<ShareGroupIds[]> | undefined>(undefined);
  const directory = useCallback((query: string, signal?: AbortSignal) => {
    if (!query && fullIndex.current) return fullIndex.current;
    const result = readBatch<ShareGroupIds>(catalog.revision, query, query ? signal : undefined)
      .then(groups => prioritizeSavedCards(groups, catalog.selected));
    if (query) return result;
    fullIndex.current = result.catch(error => { fullIndex.current = undefined; throw error; });
    return fullIndex.current;
  }, [catalog]);
  const load = useCallback(async (ids: string[], signal: AbortSignal) => {
    for (let i = 0; i < ids.length; i += sharePickerBatchSize) {
      const batch = await readBatch<SharePickerCard>(catalog.revision, ids.slice(i, i + sharePickerBatchSize), signal);
      if (signal.aborted) return;
      setLoaded(previous => {
        const next = new Map(previous);
        for (const card of batch) if (!next.has(card.id)) next.set(card.id, card);
        return next;
      });
    }
  }, [catalog]);
  const prepareDraft = useCallback(async (stored: string, signal: AbortSignal) => {
    const groups = await directory("");
    const draft = parseShareEditorDraft(stored, groups.flatMap(group => group.ids));
    if (draft && !signal.aborted) {
      const saved = new Set(catalog.selected.map(card => card.id));
      await load(draft.snapshot.selectedIds.filter(id => !saved.has(id)), signal);
    }
    return draft;
  }, [catalog, directory, load]);
  return { catalog, cards, directory, load, prepareDraft };
}

export type ShareCatalogState = ReturnType<typeof useShareCatalog>;

type Match = { query: string; groups?: Map<string, string[]>; error?: string };

export function useSharePicker({ catalog, cards, directory, load }: ShareCatalogState, selected: string[]) {
  const [query, setText] = useState("");
  const [expanded, setExpanded] = useState(new Set<string>());
  const [closedMatches, setClosedMatches] = useState(new Set<string>());
  const [limits, setLimits] = useState(new Map<string, number>());
  const [match, setMatch] = useState<Match>();
  const [failure, setFailure] = useState<{ key: string; error: string }>();
  const [attempt, setAttempt] = useState(0);
  const text = query.trim().toLowerCase();
  const needsIndex = Boolean(text || expanded.size);
  useEffect(() => {
    if (!needsIndex) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = window.setTimeout(async () => {
      try {
        const index = await directory(text, signal);
        if (!signal.aborted) setMatch({ query: text, groups: new Map(index.map(group => [group.sport, group.ids])) });
      } catch (error) {
        if (!signal.aborted) setMatch({ query: text, error: errorMessage(error) });
      }
    }, text ? 180 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [directory, needsIndex, text, attempt]);

  const index = match?.query === text ? match.groups : undefined;
  const indexError = needsIndex && match?.query === text && match.error;
  const selectedCount = new Map<string, number>();
  for (const id of selected) {
    const card = cards.get(id);
    if (!card) continue;
    const sport = sportName(card.sport);
    selectedCount.set(sport, (selectedCount.get(sport) ?? 0) + 1);
  }
  const groups = catalog.groups.map(({ sport, count }) => {
    const matches = index?.get(sport) ?? [];
    const visible = text ? matches.length : count;
    const open = text ? visible > 0 && !closedMatches.has(sport) : expanded.has(sport);
    const limit = limits.get(sport) ?? sharePickerBatchSize;
    const ids = open ? matches.slice(0, limit) : [];
    return {
      sport, count, open, visible, ids, limit, selected: selectedCount.get(sport) ?? 0,
      rows: ids.flatMap(id => cards.get(id) ?? [])
    };
  });
  const next = groups.flatMap(group => group.ids).filter(id => !cards.has(id)).slice(0, sharePickerBatchSize);
  const key = next.length ? JSON.stringify(next) : "";
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    load(JSON.parse(key), controller.signal).catch(error => {
      if (!controller.signal.aborted) setFailure({ key, error: errorMessage(error) });
    });
    return () => controller.abort();
  }, [key, load, attempt]);

  function setQuery(value: string) {
    setText(value);
    setLimits(new Map());
    setClosedMatches(new Set());
  }
  function toggle(sport: string, open: boolean) {
    const set = text ? setClosedMatches : setExpanded;
    const add = text ? !open : open;
    set(current => {
      if (current.has(sport) === add) return current;
      const next = new Set(current);
      if (add) next.add(sport); else next.delete(sport);
      return next;
    });
  }
  const error = indexError || (key && failure?.key === key ? failure.error : "");
  return {
    query, setQuery, groups, toggle, error,
    total: groups.reduce((sum, group) => sum + group.count, 0),
    visible: groups.reduce((sum, group) => sum + group.visible, 0),
    loading: !error && Boolean((needsIndex && !index) || key),
    more: (sport: string, limit: number) => setLimits(current => new Map(current).set(sport, limit + sharePickerBatchSize)),
    retry: () => { setFailure(undefined); if (indexError) setMatch(undefined); setAttempt(value => value + 1); }
  };
}
