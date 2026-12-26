import { useEffect, useRef, useState } from "react";
import { shareEditorDraftVersion, snapshotsEqual, type ShareEditorDraft, type ShareEditorSnapshot } from "@/lib/share-editor-state";
import { shareDraftStorageKey } from "@/lib/share-draft-storage";

function readLocalDraft(key: string): { available: boolean; value: string | null } {
  try {
    return { available: true, value: window.localStorage.getItem(key) };
  } catch {
    return { available: false, value: null };
  }
}

function writeLocalDraft(key: string, value: string): boolean {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function removeLocalDraft(key: string): boolean {
  try {
    window.localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function useShareDraftPersistence({ draftId, prepareDraft, error, baseVersion, onRestoreVersion, initialSnapshot, currentSnapshot, applySnapshot, resetHistory }: { draftId: string; prepareDraft: (stored: string, signal: AbortSignal) => Promise<ShareEditorDraft | null>; error?: string; baseVersion?: string; onRestoreVersion?: (version: string) => void; initialSnapshot: ShareEditorSnapshot; currentSnapshot: ShareEditorSnapshot; applySnapshot: (snapshot: ShareEditorSnapshot) => void; resetHistory: (snapshot: ShareEditorSnapshot) => void }) {
  const draftStorageKey = shareDraftStorageKey(draftId);
  const submittedStorageKey = `${draftStorageKey}:submitted`;
  const [recoverableDraft, setRecoverableDraft] = useState<ShareEditorDraft | null>(null);
  const [draftPersistenceEnabled, setDraftPersistenceEnabled] = useState(false);
  const [draftStatus, setDraftStatus] = useState("正在检查本机草稿...");
  const [draftLoadFailed, setDraftLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const written = useRef(false);
  const submittedSnapshot = useRef<ShareEditorSnapshot | null>(null);

  useEffect(() => {
    const submittedRecord = readLocalDraft(submittedStorageKey);
    if (!submittedRecord.available) {
      setDraftPersistenceEnabled(false);
      setDraftStatus("本机草稿不可用；修改仍可保存到分享集");
      return;
    }
    // A submitted request can fail or be interrupted. Only the success page
    // acknowledges it; legacy submission markers must never discard a draft.
    if (submittedRecord.value === "true") removeLocalDraft(submittedStorageKey);
    const storedRecord = readLocalDraft(draftStorageKey);
    if (!storedRecord.available) {
      setDraftPersistenceEnabled(false);
      setDraftStatus("本机草稿不可用；修改仍可保存到分享集");
      return;
    }
    const stored = storedRecord.value;
    if (!stored) {
      setDraftPersistenceEnabled(true); setDraftStatus("");
      return;
    }
    const controller = new AbortController();
    prepareDraft(stored, controller.signal).then(parsed => {
      if (controller.signal.aborted) return;
      if (parsed && !snapshotsEqual(parsed.snapshot, initialSnapshot)) {
        setRecoverableDraft(parsed);
        setDraftStatus(`发现 ${new Date(parsed.savedAt).toLocaleString()} 的本机草稿`);
        return;
      }
      if (readLocalDraft(draftStorageKey).value === stored) removeLocalDraft(draftStorageKey);
      setDraftPersistenceEnabled(true); setDraftStatus("");
    }).catch(() => {
      if (controller.signal.aborted) return;
      // An interrupted catalog read is not a reason to overwrite or discard a draft.
      setDraftLoadFailed(true);
      setDraftStatus("无法核对草稿中的卡牌，原草稿已保留。");
    });
    return () => controller.abort();
  }, [attempt, prepareDraft, draftStorageKey, error, initialSnapshot, submittedStorageKey]);

  useEffect(() => {
    if (!draftPersistenceEnabled || recoverableDraft) return;
    let pending = true;
    function persist() {
      if (!pending || submittedSnapshot.current === currentSnapshot) return;
      pending = false;
      if (!written.current && snapshotsEqual(currentSnapshot, initialSnapshot)) return;
      const saved = writeLocalDraft(draftStorageKey, JSON.stringify({ version: shareEditorDraftVersion, baseVersion, savedAt: new Date().toISOString(), snapshot: currentSnapshot } satisfies ShareEditorDraft));
      written.current = saved;
      setDraftStatus(saved ? "草稿已自动保存到本机" : "无法将草稿自动保存到本机");
      if (!saved) setDraftPersistenceEnabled(false);
    }
    // A reload can happen before the typing debounce ends. Save the latest
    // order, field edits and album selections once, before the page is hidden.
    const timeout = window.setTimeout(persist, 500);
    window.addEventListener("pagehide", persist);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener("pagehide", persist);
    };
  }, [baseVersion, currentSnapshot, draftPersistenceEnabled, draftStorageKey, initialSnapshot, recoverableDraft]);

  function restoreDraft() {
    if (!recoverableDraft) return;
    onRestoreVersion?.(recoverableDraft.baseVersion ?? "");
    applySnapshot(recoverableDraft.snapshot); resetHistory(initialSnapshot); setRecoverableDraft(null); setDraftPersistenceEnabled(true); setDraftStatus("已恢复本机草稿");
  }

  function discardDraft() {
    const removed = removeLocalDraft(draftStorageKey);
    setRecoverableDraft(null);
    setDraftPersistenceEnabled(removed);
    setDraftStatus(removed ? "已放弃旧草稿；新的修改会自动保存" : "本机草稿不可用；修改仍可保存到分享集");
  }

  function markSubmitted() {
    submittedSnapshot.current = currentSnapshot;
    const token = crypto.randomUUID();
    const draft = JSON.stringify({ version: shareEditorDraftVersion, baseVersion, savedAt: new Date().toISOString(), snapshot: currentSnapshot } satisfies ShareEditorDraft);
    writeLocalDraft(draftStorageKey, draft);
    writeLocalDraft(submittedStorageKey, JSON.stringify({ token, draft }));
    return token;
  }
  function retryDraft() {
    setDraftLoadFailed(false);
    setAttempt(value => value + 1);
  }

  return { recoverableDraft, draftStatus, restoreDraft, discardDraft, markSubmitted, draftLoadFailed, retryDraft };
}
