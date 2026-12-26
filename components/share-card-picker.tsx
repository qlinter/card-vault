"use client";

import { UiText, UiElement } from "@/components/ui-text";
import { useMemo, useState } from "react";
import { ShareCardTextFields, ShareSortField } from "./share-card-fields";
import { shareCardDraft, sharePickerSearchLimit, type ShareCardDraft } from "@/lib/share-picker";
import { useSharePicker, type ShareCatalogState } from "./use-share-catalog";

type ShareCardPickerProps = {
  source: ShareCatalogState;
  selectedIds: string[];
  drafts: Record<string, ShareCardDraft>;
  onSelectionChange: (cardId: string, selected: boolean) => void;
  onDraftChange: (cardId: string, patch: Partial<ShareCardDraft>) => void;
};

function visibilityText(input: string): string {
  switch (input) {
    case "public":
      return "公开";
    case "linkOnly":
      return "仅链接";
    default:
      return "私密卡";
  }
}

export function ShareCardPicker({ source, selectedIds, drafts, onSelectionChange, onDraftChange }: ShareCardPickerProps) {
  const [expandedOverrides, setExpandedOverrides] = useState<Set<string>>(() => new Set());
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const picker = useSharePicker(source, selectedIds);
  return (
    <section className="panel share-section">
      <div className="share-section-head">
        <h2><UiText text="选择卡牌" /></h2>
        <span className="muted" role="status">
          {picker.loading ? <UiText text="正在加载卡牌…" />
            : picker.query.trim()
              ? <UiText text="匹配 {1} / {0} 张，已选 {2} 张" values={[picker.total, picker.visible, selectedIds.length]} />
              : <UiText text="共 {0} 张可选 / 已选 {1} 张" values={[picker.total, selectedIds.length]} />}
        </span>
      </div>

      <label className="field share-card-search">
        <span><UiText text="搜索卡牌" /></span>
        <UiElement as="input" uiAttributes={["placeholder"]}
          type="search"
          value={picker.query}
          maxLength={sharePickerSearchLimit}
          onChange={event => picker.setQuery(event.target.value)}
          placeholder="搜索卡牌主体、卡名、年份、品牌、产品线、评级..."
        />
      </label>
      {picker.error && <div role="alert" className="note-error"><UiText text={picker.error} />{" "}
        <button type="button" className="btn btn-secondary" onClick={picker.retry}><UiText text="重试" /></button>
      </div>}
      <div className="share-sport-groups" aria-busy={picker.loading}>
        {picker.groups.map(({ sport, open, count, selected, visible, limit, rows }) => {
          return (
            <details
              key={sport}
              className="share-sport-group"
              open={open}
              onToggle={event => {
                if (event.currentTarget.open !== open) picker.toggle(sport, event.currentTarget.open);
              }}
            >
              <summary>
                <span>{sport === "未分类" ? <UiText text="未分类" /> : sport}</span>
                <small>
                  <UiText text="{0} / {1} 张" values={[visible, count]} />{selected > 0 ? <UiText text="，已选 {0}" values={[selected]} /> : ""}
                </small>
              </summary>
              <div className="share-card-picker">
                {rows.map(card => {
                  const privateHint = visibilityText(card.visibility);
                  const draft = drafts[card.id] ?? shareCardDraft(card);
                  const metadata = [["年份", card.year], ["品牌", card.brand], ["系列", card.productLine], ["评级", [card.gradingCompany, card.grade].filter(Boolean).join(" ")]] as const;

                  return (
                    <article key={card.id} className="share-card-option">
                      <label className="share-card-select">
                        <UiElement as="input" uiMessages={{"aria-label": {text:"选择 {0} / {1}",values:[card.playerName,card.cardTitle],translateValues:[]}}}
                          type="checkbox"

                          checked={selectedSet.has(card.id)}
                          onChange={(event) => onSelectionChange(card.id, event.target.checked)}
                        />
                        {card.imagePath ? (
                          <img src={card.thumbnailPath || card.imagePath} alt={card.cardTitle} loading="lazy" decoding="async" />
                        ) : (
                          <UiElement as="div" uiMessages={{"aria-label": {text:"{0} 暂无图片",values:[card.cardTitle],translateValues:[]}}} className="share-card-placeholder" role="img"  />
                        )}
                      </label>
                      <div className="share-card-option-body">
                        <h3>{card.playerName}</h3>
                        <p className="share-card-name">{card.cardTitle}</p>
                        <dl className="share-card-metadata">{metadata.map(([label, content]) => <div key={label}><dt><UiText text={label} /></dt><dd>{content || "–"}</dd></div>)}</dl>
                      </div>
                      <div className="share-card-actions">
                        <span className={card.visibility === "private" ? "share-private-badge" : "tag"}><UiText text={privateHint} /></span>
                        <ShareSortField card={card} draft={draft} onDraftChange={onDraftChange} />
                      </div>
                      <details className="share-card-overrides" open={expandedOverrides.has(card.id)} onToggle={event => {
                        const expanded = event.currentTarget.open;
                        setExpandedOverrides(current => {
                          if (current.has(card.id) === expanded) return current;
                          const next = new Set(current);
                          if (expanded) next.add(card.id); else next.delete(card.id);
                          return next;
                        });
                      }}>
                        <summary><UiText text={"分享展示覆盖"} /></summary>
                        <div className="share-card-override-fields">
                          <ShareCardTextFields card={card} draft={draft} onDraftChange={onDraftChange} />
                        </div>
                      </details>
                    </article>
                  );
                })}
              </div>
              {open && visible > limit && rows.length === limit ? <button type="button" className="btn btn-secondary share-picker-more" onClick={() => picker.more(sport, limit)}><UiText text="显示更多（已显示 {0} / {1}）" values={[limit, visible]} /></button> : null}
            </details>
          );
        })}
      </div>
      {!picker.loading && !picker.error && !picker.visible ? <p className="muted"><UiText text="没有找到匹配的卡牌。" /></p> : null}
    </section>
  );
}
