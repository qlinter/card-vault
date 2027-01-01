"use client";

import { createContext, useContext, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { portfolioFilterFields } from "@/lib/portfolio-analysis-scope";
import { buildQueryHref } from "@/lib/query-params";
import type { SpreadsheetOptions } from "./spreadsheet-export";
import { UiText } from "./ui-text";

type Values = Record<string, string | undefined>;
const fields = [...portfolioFilterFields, "sort"];
const searchFields = new Set(["q", "cardNumber", "certNumber"]);

function filterUrl(values: Values, exportMode: boolean) {
  const query = Object.fromEntries(fields.map(key => [key, values[key]?.trim()]));
  return buildQueryHref("/", { ...query, export: exportMode ? "1" : undefined });
}

// Keep the editable draft across RSC responses. An older navigation may finish
// while a newer keyword is still composing. Explicit navigation discards it.
function useAutomaticFilters(query: Values, exportMode: boolean) {
  // An empty object represents a deliberate clear, distinct from history restoration.
  const [draft, setDraft] = useState<Values | null>(null);
  const values = draft ?? query;
  // Changing criteria replaces the results, but the choice to omit private
  // records and the file format belong to the whole export session.
  const [exportOptions, setExportOptions] = useState<SpreadsheetOptions | null>(null);
  const [navigating, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const composing = useRef(false);
  const typing = useRef(false);
  const router = useRouter();
  const applied = filterUrl(query, exportMode);
  const target = filterUrl(values, exportMode);

  useEffect(() => {
    function restore() {
      clearTimeout(timer.current);
      composing.current = typing.current = false;
      setDraft(null);
    }
    // Next keeps this provider mounted when the main navigation returns to "/".
    // Cancel the timer before that link starts its own navigation.
    function onNavigation(event: MouseEvent) {
      if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (event.target instanceof Element && event.target.closest(".topbar a[href]")) restore();
    }
    document.addEventListener("click", onNavigation, true);
    window.addEventListener("popstate", restore);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener("click", onNavigation, true);
      window.removeEventListener("popstate", restore);
    };
  }, []);

  function submit(next: Values, text: boolean) {
    clearTimeout(timer.current);
    const url = filterUrl(next, exportMode);
    if (url === applied && !navigating) return;
    const replace = text && typing.current;
    typing.current = text;
    start(() => {
      if (replace) router.replace(url, { scroll: false });
      else router.push(url, { scroll: false });
    });
  }
  function change(name: string, value: string, immediate = false) {
    const next = { ...values, [name]: value };
    clearTimeout(timer.current);
    setDraft(next);
    if (composing.current) return;
    if (!immediate && searchFields.has(name) && value) timer.current = setTimeout(() => submit(next, true), 300);
    else submit(next, false);
  }
  function bind(name: string) {
    return {
      value: values[name] ?? "",
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => change(name, event.currentTarget.value)
    };
  }
  return {
    bind, change, exportOptions, setExportOptions, pending: navigating || target !== applied,
    active: fields.some(key => Boolean(values[key])),
    clear() {
      composing.current = typing.current = false;
      setDraft({});
      submit({}, false);
    },
    events: {
      onCompositionStart: () => {
        composing.current = true;
        clearTimeout(timer.current);
      },
      onCompositionEnd: (event: React.CompositionEvent<HTMLFormElement>) => {
        composing.current = false;
        if (event.target instanceof HTMLInputElement) change(event.target.name, event.target.value);
      },
      onSubmit: (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (!composing.current) submit(values, true);
      },
      onKeyDown: (event: React.KeyboardEvent<HTMLFormElement>) => {
        if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement) || event.nativeEvent.isComposing || composing.current) return;
        event.preventDefault();
        submit(values, true);
      },
      onBlur: () => { typing.current = false; }
    }
  };
}

const FilterContext = createContext<ReturnType<typeof useAutomaticFilters> | null>(null);
export function HomeFilters({ query, exportMode, children }: { query: Values; exportMode: boolean; children: ReactNode }) {
  const filters = useAutomaticFilters(query, exportMode);
  return <FilterContext.Provider value={filters}>{children}</FilterContext.Provider>;
}
export function useHomeFilters() {
  const filters = useContext(FilterContext);
  if (!filters) throw new Error("Missing HomeFilters");
  return filters;
}
export function ClearHomeFilters() {
  const { clear, active } = useHomeFilters();
  return <button type="button" className="btn btn-secondary btn-quiet" disabled={!active} onClick={clear}>
    <UiText text="清空条件" />
  </button>;
}
