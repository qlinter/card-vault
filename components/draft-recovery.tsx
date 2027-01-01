"use client";

import { useState } from "react";
import { PageHeading, PageBack } from "./page-heading";
import { useLanguage } from "./language-provider";

type Props = { id: string; title: string; version: string; queued: boolean; options: { id: string; name: string }[] };

export function DraftRecovery({ id, title, version, queued, options }: Props) {
  const { locale, t } = useLanguage();
  const en = locale === "en";
  const [replacement, setReplacement] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function recover(discard: boolean) {
    if (discard && !window.confirm(en ? "Delete this draft and its saved photos?" : "确定删除此草稿及其已保存的图片？")) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/card-entry/drafts/" + encodeURIComponent(id), {
        method: discard ? "DELETE" : "POST",
        headers: { "x-draft-version": version, "x-draft-action": "repair", "x-replacement-queue": replacement }
      });
      if (!response.ok) throw new Error((await response.json()).error || "草稿已变化，请刷新后重试。");
      window.location.assign(discard ? "/cards/new" : "/cards/new?draft=" + encodeURIComponent(id));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "草稿恢复失败。");
      setBusy(false);
    }
  }
  return <div className="page entry-page">
    <PageHeading title="恢复草稿" actions={<PageBack href="/cards/new" label="返回录入页" />} />
    <section className="panel draft-recovery">
      <h2>{title || (en ? "Untitled draft" : "未命名草稿")}</h2>
      <p className="note-error" role="alert">{en ? "Some photos are missing. Your draft is safe." :
        queued ? "草稿关联的队列图片不可用，草稿已保留。" : "草稿的部分图片不可用，草稿已保留。"}</p>
      <p>{en ? "Keep your text, financial records and available photos. You can add missing photos after reopening. Check the front image and framing before saving." :
        "恢复会保留文字、财务记录和仍可用的图片，移除失效引用。可在重新打开后补图，保存前请核对首图和取景。"}</p>
      {options.length > 0 && <label className="field"><span>{en ? "Link a queue item (optional)" : "关联队列项目（可选）"}</span>
        <select value={replacement} onChange={event => setReplacement(event.target.value)} disabled={busy}>
          <option value="">{en ? "Add photos later" : "稍后补图"}</option>
          {options.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
        </select></label>}
      {error && <p className="note-error" role="alert">{t(error)}</p>}
      <div className="title-actions">
        <button className="btn btn-primary" type="button" disabled={busy} onClick={() => void recover(false)}>{en ? "Recover and edit" : "恢复并继续编辑"}</button>
        <button className="btn btn-danger" type="button" disabled={busy} onClick={() => void recover(true)}>{en ? "Delete draft" : "删除草稿"}</button>
      </div>
    </section>
  </div>;
}
