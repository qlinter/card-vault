"use client";

import { UiText } from "@/components/ui-text";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { DisclosureIcon } from "@/components/disclosure-icon";
import { showcaseGroupPageSize, type ShowcaseGroupPage } from "@/lib/showcase-groups";
import { buildQueryHref } from "@/lib/query-params";
import { useLanguage } from "./language-provider";

type ShowcaseGroupFilterProps = {
  initial: ShowcaseGroupPage;
  activeGroup?: string;
  queryText?: string;
};

function useGroupPage({ initial, activeGroup, queryText }: ShowcaseGroupFilterProps, expanded: boolean) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(initial.page);
  const [retry, setRetry] = useState(0);
  const [response, setResponse] = useState<{ href: string; name: string; data?: ShowcaseGroupPage }>();
  const name = search.trim();
  const href = !expanded || (!name && page === initial.page) ? "" : buildQueryHref("/api/showcase/groups", {
    q: queryText, group: activeGroup, name, page: String(page)
  });

  useEffect(() => {
    if (!href) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = window.setTimeout(async () => {
      try {
        const result = await fetch(href, { signal, cache: "no-store" });
        if (!result.ok) throw new Error();
        const data: ShowcaseGroupPage = await result.json();
        if (!signal.aborted) setResponse({ href, name, data });
      } catch {
        if (!signal.aborted) setResponse({ href, name });
      }
    }, name ? 180 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [href, name, retry]);

  const loading = Boolean(href && response?.href !== href);
  const prior = response?.name === name ? response.data : !name ? initial : undefined;
  return {
    search, setPage, loading,
    filter: (value: string) => { setSearch(value); setPage(value.trim() ? 1 : initial.page); },
    result: !href ? initial : loading ? prior : response?.data,
    failed: Boolean(href && response?.href === href && !response.data),
    retry: () => { setResponse(undefined); setRetry(value => value + 1); }
  };
}

export function ShowcaseGroupFilter(props: ShowcaseGroupFilterProps) {
  const { initial, activeGroup, queryText } = props;
  const [expanded, setExpanded] = useState(false);
  const [collapsedLimit, setCollapsedLimit] = useState(1);
  const [narrow, setNarrow] = useState(false);
  const groupListId = useId();
  const groupRow = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const section = useRef<HTMLElement>(null);
  const desktopButton = useRef<HTMLButtonElement>(null);
  const compactButton = useRef<HTMLButtonElement>(null);
  const { t } = useLanguage();
  const large = initial.total > showcaseGroupPageSize;
  const { search, setPage, filter, result, loading, failed, retry } = useGroupPage(props, expanded);
  const groupHref = (group?: string) => buildQueryHref("/showcase", { group, q: queryText });
  const active = initial.groups.find(group => group.name === activeGroup);
  const pages = Math.ceil((result?.total ?? 0) / showcaseGroupPageSize);

  useEffect(() => {
    const narrowScreen = window.matchMedia("(max-width: 600px)");
    const resize = () => setNarrow(narrowScreen.matches);
    resize();
    narrowScreen.addEventListener("change", resize);
    return () => narrowScreen.removeEventListener("change", resize);
  }, []);

  useEffect(() => {
    const row = groupRow.current;
    if (!row) return;
    const observer = new ResizeObserver(([entry]) => {
      // Reserve the first column for All, even when the active group is on another page.
      const columns = Math.max(1, Math.floor((entry.contentRect.width + 4) / 128));
      setCollapsedLimit(Math.max(1, columns - 1));
    });
    observer.observe(row);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!large || !expanded) return;
    if (!narrow) input.current?.focus({ preventScroll: true });
    const area = section.current;
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setExpanded(false);
      (narrow ? compactButton : desktopButton).current?.focus({ preventScroll: true });
    };
    area?.addEventListener("keydown", close);
    return () => area?.removeEventListener("keydown", close);
  }, [expanded, large, narrow]);

  useEffect(() => {
    if (!expanded || !large || !result) return;
    const row = groupRow.current;
    if (!row) return;
    const current = row.querySelector<HTMLElement>(".showcase-chip.active");
    row.scrollTop = current ? current.offsetTop - row.clientHeight / 2 : 0;
  }, [expanded, large, result, narrow]);

  const firstRow = initial.groups.slice(0, collapsedLimit);
  const visible = expanded ? result?.groups ?? []
    : active && !firstRow.includes(active) ? [...firstRow.slice(0, -1), active] : firstRow;

  return (
    <section ref={section} className={`showcase-groups${large ? " has-pages" : ""}${expanded ? " is-expanded" : ""}`} aria-label={t("收藏分组")}>
      {!large && <select className="showcase-group-select" aria-label={t("收藏分组")} value={activeGroup ?? ""}
        onChange={event => window.location.assign(groupHref(event.target.value || undefined))}>
        <option value="">{t("全部")}</option>
        {(narrow ? initial.groups : active ? [active] : []).map(group =>
          <option key={group.name} value={group.name}>{group.name} · {group.count}</option>)}
      </select>}
      {large && <button ref={compactButton} type="button" className="showcase-group-select" aria-expanded={expanded}
        aria-controls={groupListId} onClick={() => setExpanded(value => !value)}>
        <span>{activeGroup || t("全部")} · {t("查找分组")}</span><DisclosureIcon expanded={expanded} />
      </button>}
      <div id={groupListId} className="showcase-group-content">
        {large && expanded && <div className="showcase-group-search">
          <input ref={input} type="search" value={search} aria-label={t("按名称搜索分组")} placeholder={t("按名称搜索分组")}
            onChange={event => filter(event.target.value)} />
          {result && <span role="status"><UiText text={result.total === 1 ? "1 个分组" : "{0} 个分组"} values={[result.total]} /></span>}
        </div>}
        <div ref={groupRow} className={`showcase-group-row${expanded ? " is-expanded" : " is-collapsed"}`} aria-busy={loading}>
          <Link prefetch={false} onNavigate={() => setExpanded(false)} href={groupHref()} aria-current={!activeGroup ? "true" : undefined}
            className={`showcase-chip${!activeGroup ? " active" : ""}`}>{t("全部")}</Link>
          {visible.map(group => <Link key={group.name} prefetch={false} onNavigate={() => setExpanded(false)} href={groupHref(group.name)}
            className={`showcase-chip${activeGroup === group.name ? " active" : ""}`}
            title={group.name} aria-current={activeGroup === group.name ? "true" : undefined}>
            <span className="showcase-chip-label">{group.name}</span>
            <span className="showcase-chip-count">{group.count}</span>
          </Link>)}
        </div>
        {expanded && large && failed && <div role="alert" className="note-error">{t("数据加载失败，请重试。")}
          <button type="button" className="showcase-tool" onClick={retry}>{t("重试")}</button>
        </div>}
        {loading && <span role="status" className={result ? "sr-only" : "muted"}>{t("正在加载分组…")}</span>}
        {expanded && large && result?.total === 0 && <p className="muted">{t("没有匹配的分组")}</p>}
      </div>
      {initial.total > collapsedLimit && <button ref={desktopButton} type="button" className="showcase-tool showcase-group-toggle"
        onClick={() => setExpanded(value => !value)} aria-expanded={expanded} aria-controls={groupListId}
        aria-label={t(expanded ? "收起分组" : large ? "查找分组" : "展开全部分组")}
        title={t(expanded ? "收起分组" : large ? "查找分组" : "展开全部分组")}>
        {large && !expanded && t("查找分组")}<DisclosureIcon expanded={expanded} />
      </button>}
      {expanded && result && pages > 1 && <nav className="showcase-group-pages" aria-label={t("分组分页")}>
        <button type="button" className="showcase-tool" disabled={loading || result.page === 1}
          onClick={() => setPage(result.page - 1)}>{t("上一页")}</button>
        <span aria-live="polite">{result.page} / {pages}</span>
        <button type="button" className="showcase-tool" disabled={loading || result.page >= pages}
          onClick={() => setPage(result.page + 1)}>{t("下一页")}</button>
      </nav>}
    </section>
  );
}
