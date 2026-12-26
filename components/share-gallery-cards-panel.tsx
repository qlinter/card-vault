"use client";

import { CountUnit, UiText, UiElement } from "@/components/ui-text";
import type { ShareGalleryCardsPanelProps } from "@/components/share-gallery-editor-types";
import { shareCardDraft } from "@/lib/share-picker";
import { ShareCardTextFields, ShareSortField } from "./share-card-fields";
import { StudioAlbumButton } from "./studio-album-editor";
import { maxShareFeaturedCards } from "@/lib/share-presentation";

export function ShareGalleryCardsPanel({
  cards,
  drafts,
  presentation,
  onFeaturedCardChange, onPresentationChange,
  onDraftChange,
  onMoveCard,
  onReorderCard,
  draggedCardId,
  setDraggedCardId
}: ShareGalleryCardsPanelProps) {
  return (
    <section className="panel share-section share-editor-v2-panel">
      <div className="share-section-head">
        <h2><UiText text={"单卡展示编辑"} /></h2>
        <span className="muted">{cards.length} <CountUnit count={cards.length} unit="张" /></span>
      </div>
      <div className="share-item-editor">
        {cards.map((card) => {
          const draft = drafts[card.id] ?? shareCardDraft(card);
          const isFeatured = presentation.featuredCardIds.includes(card.id);
          const featuredLimitReached = !isFeatured && presentation.featuredCardIds.length >= maxShareFeaturedCards;
          return (
            <article
              key={card.id}
              className={`share-item-edit-card${draggedCardId === card.id ? " is-dragging" : ""}`}
              onDragEnd={() => setDraggedCardId(null)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={() => {
                if (draggedCardId) onReorderCard(draggedCardId, card.id);
                setDraggedCardId(null);
              }}
            >
              <input type="hidden" name={`sortOrder-${card.id}`} value={draft.sortOrder || "0"} />
              <input type="hidden" name={`displayTitle-${card.id}`} value={draft.displayTitle} />
              <input type="hidden" name={`displayDescription-${card.id}`} value={draft.displayDescription} />
              <div className="share-item-card-heading">
                <UiElement as="span" uiAttributes={["title"]}
                  className="share-drag-handle"
                  draggable
                  title="拖拽调整卡牌顺序"
                  aria-hidden="true"
                  onDragStart={() => setDraggedCardId(card.id)}
                >⠿</UiElement>
                <strong>{card.playerName}</strong>
                <p className="muted">{card.cardTitle}</p>
                <UiElement as="div" uiMessages={{"aria-label": {text:"{0} 排序",values:[card.playerName],translateValues:[]}}} className="share-keyboard-order" >
                  <UiElement as="button" uiAttributes={["title"]} type="button" className="icon-btn" title="上移卡牌" onClick={() => onMoveCard(card.id, -1)} disabled={cards[0]?.id === card.id}>↑</UiElement>
                  <UiElement as="button" uiAttributes={["title"]} type="button" className="icon-btn" title="下移卡牌" onClick={() => onMoveCard(card.id, 1)} disabled={cards.at(-1)?.id === card.id}>↓</UiElement>
                </UiElement>
              </div>
              <ShareSortField card={card} draft={draft} onDraftChange={onDraftChange} />
              <ShareCardTextFields card={card} draft={draft} onDraftChange={onDraftChange} full />
              <div className="full cv-toolbar">
                <StudioAlbumButton id={card.id} album={presentation.albums?.find(item=>item.cardId===card.id)}
                  onChange={album=>onPresentationChange(current=>{
                    const albums=(current.albums ?? []).filter(item=>item.cardId!==card.id);
                    if (album) albums.push(album);
                    return {...current,albums};
                  })} />
              </div>
              <label className="share-featured-toggle full">
                <input
                  type="checkbox"
                  checked={isFeatured}
                  disabled={featuredLimitReached}
                  onChange={(event) => onFeaturedCardChange(card.id, event.target.checked)}
                />
                <strong><UiText text={"设为重点卡"} /></strong>
              </label>
            </article>
          );
        })}
      </div>
    </section>
  );
}
