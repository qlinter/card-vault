"use client";

import { UiText, UiElement } from "@/components/ui-text";
import type { FormEvent, MouseEvent } from "react";
import { useActionState, useState } from "react";
import type { PersistentFormAction } from "./persistent-form";
import { flushSync } from "react-dom";
import type { ShareGalleryEditorPanel } from "./share-gallery-editor-types";
import { ShareCardPicker } from "@/components/share-card-picker";
import { useShareCatalog } from "./use-share-catalog";
import type { ShareCatalog, ShareCardDraft } from "@/lib/share-picker";
import { ShareGalleryEditor } from "@/components/share-gallery-editor";
import { ShareThemeGenerator } from "@/components/share-theme-generator";
import { type ShareThemeField, shareThemeFields } from "@/lib/share-theme-domain";
import { useShareDraftPersistence } from "@/components/use-share-draft-persistence";
import { useShareEditorHistory } from "@/components/use-share-editor-history";
import { useShareEditorState, type ShareEditorInitialValues } from "@/components/use-share-editor-state";
import { useShareWizardNavigation } from "@/components/use-share-wizard-navigation";
import { addSharePick, moveId, normalizeCardOrder, reorderIds, type ShareEditorSnapshot } from "@/lib/share-editor-state";
import { applyShareGalleryTemplate } from "@/lib/share-templates";
import { toggleFeaturedCardId } from "@/lib/share-presentation";
import type { ShareSectionDraft } from "@/lib/share-sections";

type ShareCollectionWizardProps = {
  action: PersistentFormAction;
  editVersion?: string;
  draftId: string;
  catalog: ShareCatalog;
  studio: boolean;
  initialValues: ShareEditorInitialValues;
  error?: string;
};

const steps = [
  { id: 0, title: "选择球星卡" },
  { id: 1, title: "预览并保存" }
] as const;

function safeText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value)) return value.map(safeText).filter(Boolean).join("\n");
  return "";
}

export function ShareCollectionWizard({ action, editVersion, draftId, catalog, studio, initialValues, error }: ShareCollectionWizardProps) {
  const [state, submit, pending] = useActionState(action, { error: "" });
  const [activePanel, setActivePanel] = useState<ShareGalleryEditorPanel>("content");
  const [openedVersion, setOpenedVersion] = useState(editVersion ?? "");
  const source = useShareCatalog(catalog, studio);
  const [openingValues] = useState(initialValues);
  const editor = useShareEditorState(source.catalog.selected, source.cards, openingValues);
  const { activeStep, setActiveStep, message, setMessage, goNext, goPrevious, goToStep } = useShareWizardNavigation(steps.length, editor.selectedIds.length);
  const applySnapshot = (snapshot: ShareEditorSnapshot) => {
    editor.setSelectedIds(snapshot.selectedIds);
    editor.setDrafts(snapshot.drafts);
    editor.setThemeValues(snapshot.themeValues);
    editor.setTheme(snapshot.theme);
    editor.setPresentation(snapshot.presentation);
    editor.setSections(snapshot.sections);
    editor.setCoverMode(snapshot.coverMode);
  };
  const history = useShareEditorHistory(editor.currentSnapshot, applySnapshot);
  const persistence = useShareDraftPersistence({ draftId, prepareDraft: source.prepareDraft, error, baseVersion: openedVersion, onRestoreVersion: setOpenedVersion, initialSnapshot: editor.initialSnapshot, currentSnapshot: editor.currentSnapshot, applySnapshot, resetHistory: history.resetHistory });

  function updateSelection(cardId: string, selected: boolean) {
    history.recordHistory();
    const nextIds = selected ? (editor.selectedIds.includes(cardId) ? editor.selectedIds : [...editor.selectedIds, cardId]) : editor.selectedIds.filter((id) => id !== cardId);
    editor.setSelectedIds(nextIds);
    if (selected) editor.setDrafts(current => addSharePick(editor.selectedIds, cardId, current));
    else {
      editor.setSections((current) => current.map((section) => ({ ...section, cardIds: section.cardIds.filter((id) => id !== cardId) })));
      editor.setPresentation((current) => ({ ...current, albums:current.albums?.filter(item=>item.cardId!==cardId), featuredCardIds: current.featuredCardIds.filter((id) => id !== cardId) }));
    }
  }

  function updateDraft(cardId: string, patch: Partial<ShareCardDraft>) {
    history.recordHistory();
    editor.setDrafts((current) => ({ ...current, [cardId]: { ...(current[cardId] ?? { sortOrder: "0", displayTitle: "", displayDescription: "" }), ...patch } }));
  }

  function updateThemeField(field: ShareThemeField, value: string) {
    history.recordHistory();
    editor.setThemeValues((current) => ({ ...current, [field]: value }));
    if (field === "title" && value.trim()) setMessage("");
  }

  function applySuggestion(suggestion: Partial<Record<ShareThemeField, unknown>>, overwrite: boolean): ShareThemeField[] {
    history.recordHistory();
    const filledFields: ShareThemeField[] = [];
    editor.setThemeValues((current) => {
      const next = { ...current };
      for (const field of shareThemeFields) {
        const value = safeText(suggestion[field]);
        if (value && (overwrite || !safeText(current[field]))) { next[field] = value; filledFields.push(field); }
      }
      return next;
    });
    const generatedSections: Array<{ id: string; field: ShareThemeField; title: string; layout: ShareSectionDraft["layout"]; cardIds: string[] }> = [
      { id: "ai-narrative", field: "themeNarrative", title: "展馆叙事", layout: "editorial", cardIds: [] },
      { id: "ai-highlights", field: "themeHighlights", title: "收藏亮点", layout: "rail", cardIds: editor.selectedIds },
      { id: "ai-groups", field: "groupNotes", title: "主题分组", layout: "grid", cardIds: editor.selectedIds }
    ];
    editor.setSections((current) => {
      const next = [...current];
      for (const generated of generatedSections) {
        const description = safeText(suggestion[generated.field]);
        if (!description || (!overwrite && safeText(editor.themeValues[generated.field]))) continue;
        const section = { id: generated.id, title: generated.title, description, layout: generated.layout, cardIds: generated.cardIds };
        const index = next.findIndex((item) => item.id === generated.id);
        if (index >= 0) next[index] = section; else next.push(section);
      }
      return next;
    });
    return filledFields;
  }

  function addSection() { history.recordHistory(); editor.setSections((current) => [...current, { id: `section-${crypto.randomUUID()}`, title: `新章节 ${current.length + 1}`, description: "", layout: "editorial", cardIds: [] }]); }
  function updateSection(sectionId: string, patch: Partial<ShareSectionDraft>) { history.recordHistory(); editor.setSections((current) => current.map((section) => section.id === sectionId ? { ...section, ...patch } : section)); }
  function removeSection(sectionId: string) { history.recordHistory(); editor.setSections((current) => current.filter((section) => section.id !== sectionId)); }
  function moveSection(sectionId: string, direction: -1 | 1) {
    history.recordHistory();
    editor.setSections((current) => { const index = current.findIndex((section) => section.id === sectionId); const nextIndex = index + direction; if (index < 0 || nextIndex < 0 || nextIndex >= current.length) return current; const next = [...current]; [next[index], next[nextIndex]] = [next[nextIndex], next[index]]; return next; });
  }
  function reorderSection(activeId: string, targetId: string) {
    history.recordHistory();
    editor.setSections((current) => { const order = reorderIds(current.map((section) => section.id), activeId, targetId); const byId = new Map(current.map((section) => [section.id, section])); return order.map((id) => byId.get(id)).filter((section): section is ShareSectionDraft => Boolean(section)); });
  }
  function applyCardOrder(ids: string[]) {
    history.recordHistory();
    editor.setSelectedIds(ids);
    editor.setDrafts(current => normalizeCardOrder(ids, current));
  }

  function reorderCard(activeId: string, targetId: string) {
    applyCardOrder(reorderIds(editor.selectedCards.map(card => card.id), activeId, targetId));
  }

  function moveCard(cardId: string, direction: -1 | 1) {
    applyCardOrder(moveId(editor.selectedCards.map(card => card.id), cardId, direction));
  }
  function assignSectionCard(sectionId: string, cardId: string, assigned: boolean) {
    history.recordHistory();
    editor.setSections((current) => current.map((section) => ({ ...section, cardIds: section.id === sectionId ? (assigned ? [...new Set([...section.cardIds, cardId])] : section.cardIds.filter((id) => id !== cardId)) : assigned ? section.cardIds.filter((id) => id !== cardId) : section.cardIds })));
  }

  function changeFeaturedCard(cardId: string, featured: boolean) {
    history.recordHistory();
    editor.setPresentation((current) => ({
      ...current,
      featuredCardIds: toggleFeaturedCardId(current.featuredCardIds, cardId, featured)
    }));
  }

  function handleNextClick(event: MouseEvent<HTMLButtonElement>) { event.preventDefault(); goNext(); }
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    if (activeStep < steps.length - 1) { event.preventDefault(); goNext(); return; }
    if (editor.selectedIds.length === 0) { event.preventDefault(); setMessage("请至少选择一张卡牌。"); setActiveStep(0); return; }
    if (!editor.themeValues.title.trim()) {
      event.preventDefault();
      flushSync(() => { setMessage("请填写分享集标题。"); setActivePanel("content"); });
      const title = event.currentTarget.elements.namedItem("title");
      if (title instanceof HTMLInputElement) title.focus();
      return;
    }
    const submission = event.currentTarget.elements.namedItem("draftSubmissionId");
    if (submission instanceof HTMLInputElement) submission.value = persistence.markSubmitted();
    setMessage("");
  }

  const feedback = pending ? "" : message || state.error || error;
  return <form action={submit} className="share-form" onSubmit={handleSubmit} onReset={event => event.preventDefault()} noValidate>
    <input type="hidden" name="editVersion" value={openedVersion} />
    <input type="hidden" name="draftSubmissionId" />
    {editor.selectedIds.map((cardId) => <input key={cardId} type="hidden" name="cardIds" value={cardId} />)}
    <input type="hidden" name="albumsJson" value={JSON.stringify(editor.presentation.albums ?? [])}/>
    <input type="hidden" name="templateId" value={editor.presentation.templateId} /><input type="hidden" name="layout" value={editor.presentation.layout} /><input type="hidden" name="backgroundPositionX" value={editor.presentation.backgroundPosition.x} /><input type="hidden" name="backgroundPositionY" value={editor.presentation.backgroundPosition.y} /><input type="hidden" name="panelOpacity" value={editor.presentation.panelOpacity} /><input type="hidden" name="typography" value={editor.presentation.typography} /><input type="hidden" name="density" value={editor.presentation.density} /><input type="hidden" name="imageFit" value={editor.presentation.imageFit} /><input type="hidden" name="textScale" value={editor.presentation.textScale} /><input type="hidden" name="featuredCardIdsJson" value={JSON.stringify(editor.presentation.featuredCardIds)} /><input type="hidden" name="sectionsJson" value={JSON.stringify(editor.sections)} />
    {activeStep === 0 && feedback ? <p className="note-error" role="alert"><UiText text={feedback} /></p> : null}
    {persistence.draftLoadFailed && <div className="note-error" role="alert">
      <UiText text={persistence.draftStatus} />{" "}
      <button type="button" className="btn btn-secondary" onClick={persistence.retryDraft}><UiText text="重试" /></button>
    </div>}
    {persistence.recoverableDraft ? <section className="panel share-draft-recovery" role="status"><div><strong><UiText text={"检测到未完成的本机草稿"} /></strong><p className="muted"><UiText text={persistence.draftStatus} /><UiText text={"，恢复后仍可使用撤销返回当前已保存内容。"} /></p></div><div><button type="button" className="btn btn-primary" onClick={persistence.restoreDraft}><UiText text={"恢复草稿"} /></button><button type="button" className="btn btn-secondary" onClick={persistence.discardDraft}><UiText text={"放弃草稿"} /></button></div></section> : null}
    <div className={activeStep === 1 ? "share-wizard-header panel is-preview" : "share-wizard-header panel"}><UiElement as="div" uiAttributes={["aria-label"]} className="share-wizard-steps" aria-label="分享集创建步骤">{steps.map((step) => <button key={step.id} type="button" className={`share-wizard-step${activeStep === step.id ? " active" : ""}`} aria-current={activeStep === step.id ? "step" : undefined} onClick={(event) => { event.preventDefault(); goToStep(step.id); }}><span>{step.id + 1}</span><UiText text={step.title} /></button>)}</UiElement><div className="share-wizard-actions">{activeStep < steps.length - 1 ? <button type="button" className="btn btn-primary" onClick={handleNextClick}><UiText text={"下一步"} /></button> : null}<a href="/shares" className="btn btn-secondary"><UiText text={"返回分享"} /></a></div></div>
    <div className={activeStep === 0 ? "" : "share-step-hidden"}><ShareCardPicker source={source} selectedIds={editor.selectedIds} drafts={editor.drafts} onSelectionChange={updateSelection} onDraftChange={updateDraft} /></div>
    <div className={activeStep === 1 ? "" : "share-step-hidden"}><details className="share-ai-assistance"><summary><UiText text="AI 文案辅助（可选）" /></summary><ShareThemeGenerator cards={editor.selectedCards} currentValues={editor.themeValues} onApplySuggestion={applySuggestion} /></details></div>
    <div className={activeStep === 1 ? "" : "share-step-hidden"}><ShareGalleryEditor activePanel={activePanel} setActivePanel={setActivePanel} theme={editor.theme} presentation={editor.presentation} values={editor.themeValues} sections={editor.sections} cards={editor.selectedCards} drafts={editor.drafts} coverMode={editor.coverMode} initialCoverImagePath={editor.initialCoverImagePath} initialBackgroundImagePath={editor.initialBackgroundImagePath} canUndo={history.canUndo} canRedo={history.canRedo} draftStatus={persistence.draftStatus} onUndo={history.undo} onRedo={history.redo} onThemeChange={(nextTheme) => { history.recordHistory(); editor.setTheme(nextTheme); }} onPresentationChange={(updater) => { history.recordHistory(); editor.setPresentation(updater); }} onFeaturedCardChange={changeFeaturedCard} onTemplateApply={(templateId) => { history.recordHistory(); editor.setPresentation(applyShareGalleryTemplate(editor.presentation, templateId)); }} onThemeFieldChange={updateThemeField} onCoverModeChange={(mode) => { history.recordHistory(); editor.setCoverMode(mode); }} onAddSection={addSection} onUpdateSection={updateSection} onRemoveSection={removeSection} onMoveSection={moveSection} onReorderSection={reorderSection} onAssignSectionCard={assignSectionCard} onDraftChange={updateDraft} onMoveCard={moveCard} onReorderCard={reorderCard} /></div>
    {activeStep === 1 ? <div className="share-form-actions">
      {feedback ? <p role="alert" className="note-error"><UiText text={feedback} /></p> : null}
      <button type="button" className="btn btn-secondary" disabled={pending} onClick={goPrevious}><UiText text="返回选卡" /></button>
      <button type="submit" className="btn btn-primary" disabled={pending} aria-busy={pending}><UiText text={pending ? "保存中…" : "确认保存"} /></button>
    </div> : null}
  </form>;
}
