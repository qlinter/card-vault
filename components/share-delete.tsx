"use client";

import { useId, useRef } from "react";
import { useFormStatus } from "react-dom";
import { deleteShareCollectionAction } from "@/app/actions/shares";
import { useLanguage } from "./language-provider";

function ConfirmDelete() {
  const { pending } = useFormStatus();
  const { locale } = useLanguage();
  return <button type="submit" className="btn btn-danger" name="confirmDelete" value="yes" disabled={pending}>
    {locale === "en" ? "Delete collection" : "确认删除"}
  </button>;
}

export function ShareDelete({ id, title, count, version }: { id: string; title: string; count: number; version: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const en = useLanguage().locale === "en";
  return <form action={deleteShareCollectionAction.bind(null, id)}>
    <button className="btn btn-danger" type="button" onClick={() => dialog.current?.showModal()}>{en ? "Delete" : "删除"}</button>
    <dialog ref={dialog} aria-labelledby={heading} className="cv-dialog share-delete-dialog">
      <input type="hidden" name="editVersion" value={version} />
      <h2 id={heading}>{en ? `Delete “${title}”?` : `删除「${title}」？`}</h2>
      <p>{en ? `The layout, stories and custom artwork will be deleted. Your ${count} cards and exported copies will be kept.`
        : `将删除编排、故事和专属封面等素材。收藏库中的 ${count} 张卡牌和已导出的副本会保留。`}</p>
      <div className="title-actions">
        <button type="button" className="btn btn-secondary" onClick={() => dialog.current?.close()}>{en ? "Cancel" : "取消"}</button>
        <ConfirmDelete />
      </div>
    </dialog>
  </form>;
}
