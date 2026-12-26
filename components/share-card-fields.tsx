import type { ShareCardDraft, SharePickerCard } from "@/lib/share-picker";
import { UiElement, UiText } from "./ui-text";

type Props = {
  card: SharePickerCard;
  draft: ShareCardDraft;
  onDraftChange: (cardId: string, patch: Partial<ShareCardDraft>) => void;
};

export function ShareSortField({ card, draft, onDraftChange }: Props) {
  return <label className="field share-sort-field">
    <span><UiText text="排序" /></span>
    <input type="number" value={draft.sortOrder} onChange={event => onDraftChange(card.id, { sortOrder: event.target.value })} />
  </label>;
}

export function ShareCardTextFields({ card, draft, onDraftChange, full }: Props & { full?: boolean }) {
  return <>
    <label className="field">
      <span><UiText text="展示标题" /></span>
      <input value={draft.displayTitle} placeholder={card.cardTitle}
        onChange={event => onDraftChange(card.id, { displayTitle: event.target.value })} />
    </label>
    <label className={full ? "field full" : "field"}>
      <span><UiText text="卡牌故事（公开）" /></span>
      <UiElement as="textarea" uiAttributes={card.publicDescription ? [] : ["placeholder"]}
        value={draft.displayDescription}
        placeholder={card.publicDescription || "写下这张卡为何重要；留空时使用卡牌公开描述"}
        onChange={event => onDraftChange(card.id, { displayDescription: event.target.value })} />
    </label>
  </>;
}
