"use client";

import { UiText, UiElement } from "@/components/ui-text";
import { shareSectionLayouts, type ShareSectionDraft } from "@/lib/share-sections";
import type { ShareGallerySectionsPanelProps } from "@/components/share-gallery-editor-types";

export function ShareGallerySectionsPanel({
  sections,
  cards,
  onAddSection,
  onUpdateSection,
  onRemoveSection,
  onMoveSection,
  onReorderSection,
  onAssignSectionCard
}: ShareGallerySectionsPanelProps) {
  return (
    <div className="share-editor-v2-panel">
      <section className="panel share-section">
        <div className="share-section-head">
          <h2><UiText text={"展馆章节"} /></h2>
          <button type="button" className="btn btn-secondary" onClick={onAddSection}><UiText text={"新增章节"} /></button>
        </div>

        {sections.length === 0 ? <p className="muted"><UiText text={"尚未创建章节。展馆仍会显示标题、封面和完整卡组。"} /></p> : null}

        <div className="share-section-editor-list">
          {sections.map((section, index) => (
            <article
              key={section.id}
              className="share-section-editor-card"
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                const activeId = event.dataTransfer.getData("text/share-section");
                if (activeId) onReorderSection(activeId, section.id);
              }}
            >
              <div className="share-section-editor-toolbar">
                <strong>
                  <UiElement as="span" uiAttributes={["title"]}
                    className="share-drag-handle"
                    draggable
                    title="拖拽调整章节顺序"
                    aria-hidden="true"
                    onDragStart={(event) => event.dataTransfer.setData("text/share-section", section.id)}
                  >⠿</UiElement><UiText text={" 章节 "} />{index + 1}
                </strong>
                <div>
                  <UiElement as="button" uiAttributes={["title"]} type="button" className="icon-btn" title="上移章节" onClick={() => onMoveSection(section.id, -1)} disabled={index === 0}>
                    ↑
                  </UiElement>
                  <UiElement as="button" uiAttributes={["title"]} type="button" className="icon-btn" title="下移章节" onClick={() => onMoveSection(section.id, 1)} disabled={index === sections.length - 1}>
                    ↓
                  </UiElement>
                  <button type="button" className="btn btn-danger" onClick={() => onRemoveSection(section.id)}><UiText text={"删除"} /></button>
                </div>
              </div>

              <div className="form-grid">
                <label className="field">
                  <span><UiText text={"章节标题"} /></span>
                  <input value={section.title} onChange={(event) => onUpdateSection(section.id, { title: event.target.value })} />
                </label>
                <label className="field">
                  <span><UiText text={"章节展示方式"} /></span>
                  <select
                    value={section.layout}
                    onChange={(event) => onUpdateSection(section.id, { layout: event.target.value as ShareSectionDraft["layout"] })}
                  >
                    {shareSectionLayouts.map((layout) => (
                      <option key={layout.id} value={layout.id}>
                        <UiText text={layout.label} />
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field full">
                  <span><UiText text={"章节说明"} /></span>
                  <textarea value={section.description} onChange={(event) => onUpdateSection(section.id, { description: event.target.value })} />
                </label>
              </div>

              <details className="share-section-card-assignment">
                <summary><UiText text={"分配卡牌（已选 "} />{section.cardIds.length}<UiText text={" 张）"} /></summary>
                <div className="share-section-card-options">
                  {cards.map((card) => (
                    <label key={card.id} className="inline-check">
                      <input
                        type="checkbox"
                        checked={section.cardIds.includes(card.id)}
                        onChange={(event) => onAssignSectionCard(section.id, card.id, event.target.checked)}
                      />
                      <span>{card.playerName} - {card.cardTitle}</span>
                    </label>
                  ))}
                </div>
              </details>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
