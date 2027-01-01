"use client";

import { UiElement, UiText } from "@/components/ui-text";
import { batchImageSelectionError } from "@/lib/card-image-limits.js";
import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { useLanguage } from "./language-provider";
import { CardEntryToolSummary } from "./card-entry-tool-summary";
import type { CardEntryQueueItemSummary } from "@/lib/card-entry-queue-domain";

type CardEntryQueuePanelProps = {
  items: CardEntryQueueItemSummary[];
  activeItemId?: string;
};

type QueueMutationResponse = {
  error?: string;
  itemCount?: number;
  readyCount?: number;
  failedCount?: number;
};

function formatBytes(value?: number): string {
  if (!value) return "0 KB";
  if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

function statusLabel(status: CardEntryQueueItemSummary["status"]): string {
  if (status === "ready") return "待录入";
  if (status === "failed") return "处理失败";
  return "处理中";
}

export function CardEntryQueuePanel({
  items,
  activeItemId
}: CardEntryQueuePanelProps) {
  const router = useRouter();
  const { t, locale } = useLanguage();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isRecognizingBatch, setIsRecognizingBatch] = useState(false);
  const [isExpanded, setIsExpanded] = useState(
    items.length > 0 || Boolean(activeItemId)
  );
  const [pendingItemId, setPendingItemId] = useState<string>();
  const [message, setMessage] = useState<string | { text: string; values: ReactNode[] }>("");

  async function importBatch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const files = formData.getAll("images").filter((value): value is File => value instanceof File && value.size > 0);
    if (files.length < 1) {
      setMessage("请先选择图片。");
      return;
    }

    const problem = batchImageSelectionError(files);
    if (problem) { setMessage(problem); return; }
    setIsUploading(true);
    setMessage("正在校验、自动旋转并压缩图片...");
    try {
      const response = await fetch("/api/card-entry/queue", {
        method: "POST",
        body: formData
      });
      const result = (await response.json()) as QueueMutationResponse;
      if (!response.ok) throw new Error(result.error || "批量导入失败。");
      setMessage({ text: "已建立 {0} 个项目：{1} 个可录入，{2} 个失败。", values: [result.itemCount ?? 0, result.readyCount ?? 0, result.failedCount ?? 0] });
      form.reset();
      if (fileInputRef.current) fileInputRef.current.value = "";
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "批量导入失败。");
    } finally {
      setIsUploading(false);
    }
  }

  async function mutateItem(
    id: string,
    operation: "retry" | "swap" | "delete"
  ) {
    setPendingItemId(id);
    setMessage(
      operation === "retry"
        ? "正在重试图片预处理..."
        : operation === "swap"
          ? "正在交换正反面..."
          : "正在移除待处理项目..."
    );
    try {
      const suffix = operation === "delete" ? "" : `/${operation}`;
      const headers = new Headers();
      if (operation === "delete") {
        const check = await fetch(`/api/card-entry/queue/${encodeURIComponent(id)}`);
        const review = await check.json() as { count: number; version: string; error?: string };
        if (!check.ok) throw new Error(review.error || "读取关联草稿失败。");
        const prompt = review.count ? locale === "en" ?
          `Remove this item? Its photos will be copied into ${review.count} linked drafts so you can continue editing.` :
          `移除这个项目？照片会另存到关联的 ${review.count} 份草稿，之后可从草稿继续录入。` :
          t("确定移除这个待处理项目及其队列图片吗？");
        if (!window.confirm(prompt)) { setMessage(""); return; }
        headers.set("x-drafts-version", review.version);
      }
      const response = await fetch(
        `/api/card-entry/queue/${encodeURIComponent(id)}${suffix}`,
        { method: operation === "delete" ? "DELETE" : "POST", headers }
      );
      const result = (await response.json()) as QueueMutationResponse;
      if (!response.ok) throw new Error(result.error || "队列操作失败。");
      setMessage(
        operation === "retry"
          ? "重试完成。"
          : operation === "swap"
            ? "正反面顺序已交换。"
            : "待处理项目已移除。"
      );
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "队列操作失败。");
    } finally {
      setPendingItemId(undefined);
    }
  }

  async function recognizeItem(item: CardEntryQueueItemSummary, refresh = true): Promise<boolean> {
    const id = item.id;
    setPendingItemId(id);
    setMessage("正在识别当前项目...");
    try {
      const response = await fetch(
        `/api/card-entry/queue/${encodeURIComponent(id)}/recognize`,
        { method: "POST", headers: { "x-recognition-attempt": String(item.recognition?.attemptCount ?? 0) } }
      );
      const result = await response.json() as QueueMutationResponse;
      if (!response.ok) throw new Error(result.error || "AI 识别失败。");
      setMessage("识别候选已保存，请进入录入逐项确认。");
      return true;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "AI 识别失败。");
      return false;
    } finally {
      if (refresh) router.refresh();
      setPendingItemId(undefined);
    }
  }

  async function recognizePendingItems() {
    const pending = items.filter((item) =>
      item.status === "ready" &&
      item.recognition?.status !== "review" &&
      item.recognition?.status !== "recognizing"
    );
    if (pending.length < 1) {
      setMessage("没有需要识别的待录入项目。");
      return;
    }
    setIsRecognizingBatch(true);
    let succeeded = 0;
    for (const [index, item] of pending.entries()) {
      setMessage({ text: "正在识别 {0}/{1}：{2}", values: [index + 1, pending.length, item.batchLabel || <UiText text="未命名批次" />] });
      if (await recognizeItem(item, false)) succeeded += 1;
    }
    setMessage({ text: "批量识别完成：{0} 个成功，{1} 个失败。所有结果仍需逐项确认。", values: [succeeded, pending.length - succeeded] });
    setIsRecognizingBatch(false);
    router.refresh();
  }

  return (
    <UiElement as="details" uiAttributes={["aria-label"]}
      className="entry-queue-panel panel"
      aria-label="批量录入"
      open={isExpanded}
      onToggle={(event) => setIsExpanded(event.currentTarget.open)}
    >
      <CardEntryToolSummary label="批量录入" count={items.length} expanded={isExpanded} />

      <form className="entry-queue-import" onSubmit={importBatch}>
        <label className="field">
          <span><UiText text={"批次名称（可选）"} /></span>
          <UiElement as="input" uiAttributes={["placeholder"]} name="label" maxLength={120} placeholder="例如 2026-08 拆盒" />
        </label>
        <label className="field">
          <span><UiText text={"图片分组方式"} /></span>
          <select name="pairingMode" defaultValue="pairs">
            <option value="pairs"><UiText text={"按顺序配对（正面 / 背面）"} /></option>
            <option value="single"><UiText text={"每张图片单独一项"} /></option>
          </select>
        </label>
        <label className="field entry-queue-file-field">
          <span><UiText text={"选择图片（最多 20 张，单张 15 MB，总计 100 MB）"} /></span>
          <input
            ref={fileInputRef}
            name="images"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
          />
        </label>
        <button className="btn btn-primary" type="submit" disabled={isUploading}>
          {isUploading ? <UiText text={"正在预处理..."} /> : <UiText text={"导入并预处理"} />}
        </button>
      </form>

      {items.some((item) => item.status === "ready") ? (
        <div className="entry-queue-batch-actions">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={isRecognizingBatch || isUploading || Boolean(pendingItemId)}
            onClick={recognizePendingItems}
          >
            {isRecognizingBatch ? <UiText text={"批量识别中..."} /> : <UiText text={"识别未完成项目"} />}
          </button>
        </div>
      ) : null}

      {message ? (
        <p className="entry-queue-message" aria-live="polite">{typeof message === "string" ? <UiText text={message} /> : <UiText text={message.text} values={message.values} />}</p>
      ) : null}

      {items.length > 0 ? (
        <div className="entry-queue-list">
          {items.map((item) => (
            <article
              key={item.id}
              className={`entry-queue-item${item.id === activeItemId ? " is-active" : ""}`}
            >
              <div className="entry-queue-thumbnails">
                {item.images.map((image) => (
                  image.url ? (
                    <figure key={image.id}>
                      <UiElement as="img" src={image.url} alt={image.originalName} uiMessages={{ alt: { text: "{0}：{1}", values: [image.side === "front" ? "正面" : "背面", image.originalName], translateValues: [0] } }} />
                      <figcaption>{image.side === "front" ? <UiText text={"正面"} /> : <UiText text={"背面"} />}</figcaption>
                    </figure>
                  ) : (
                    <div className="entry-queue-placeholder" key={image.id}>
                      {image.originalName}
                    </div>
                  )
                ))}
              </div>
              <div className="entry-queue-item-body">
                <div className="entry-queue-item-title">
                  <strong>{item.batchLabel || <UiText text="未命名批次" />}</strong>
                  <span className={`entry-queue-status is-${item.status}`}>
                    <UiText text={statusLabel(item.status)} />
                  </span>
                </div>
                <small><UiText text="处理 {0} 次 · " values={[item.attemptCount]} />{item.images.map((image) =>
                    image.processedBytes
                      ? `${formatBytes(image.originalBytes)} → ${formatBytes(image.processedBytes)}`
                      : formatBytes(image.originalBytes)
                  ).join(" / ")}
                </small>
                {item.recognition ? (
                  <p className={`entry-recognition-state is-${item.recognition.status}`}>
                    {item.recognition.status === "review" ? item.recognition.lowConfidenceFields.length > 0 ? <UiText text={"AI 待确认 · 低置信：{0}"} values={[item.recognition.lowConfidenceFields.join("、")]} /> : <UiText text={"AI 待确认"} /> : item.recognition.status === "failed" ? <UiText text={"AI 失败：{0}"} values={[item.recognition.errorMessage || "请重新识别"]} /> : <UiText text={"AI 识别中"} />}
                  </p>
                ) : null}
                {item.errorMessage ? <p className="note-error">{item.errorMessage}</p> : null}
                <div className="entry-queue-actions">
                  {item.status === "ready" ? (
                    <a
                      className="btn btn-primary"
                      href={`/cards/new?queue=${encodeURIComponent(item.id)}`}
                      onClick={(event) => {
                        if (!document.querySelector('[data-card-entry-form="true"]')) return;
                        event.preventDefault();
                        window.dispatchEvent(new CustomEvent("card-entry:navigate", {
                          detail: `/cards/new?queue=${encodeURIComponent(item.id)}`
                        }));
                      }}
                    ><UiText text={"进入录入"} /></a>
                  ) : null}
                  {item.status === "ready" && item.images.length === 2 ? (
                    <button
                      className="btn btn-secondary"
                      type="button"
                      disabled={Boolean(pendingItemId) || isRecognizingBatch || item.recognition?.status === "recognizing"}
                      onClick={() => mutateItem(item.id, "swap")}
                    ><UiText text={"交换正反面"} /></button>
                  ) : null}
                  {item.status === "ready" && item.recognition?.status !== "recognizing" ? (
                    <button
                      className="btn btn-secondary"
                      type="button"
                      disabled={Boolean(pendingItemId) || isRecognizingBatch}
                      onClick={() => recognizeItem(item)}
                    >
                      {item.recognition?.status === "review" ? <UiText text={"重新识别"} /> : <UiText text={"AI 识别"} />}
                    </button>
                  ) : null}
                  {item.status === "failed" ? (
                    <button
                      className="btn btn-secondary"
                      type="button"
                      disabled={Boolean(pendingItemId) || isRecognizingBatch || item.recognition?.status === "recognizing"}
                      onClick={() => mutateItem(item.id, "retry")}
                    ><UiText text={"重试"} /></button>
                  ) : null}
                  <button
                    className="btn btn-danger"
                    type="button"
                    disabled={Boolean(pendingItemId) || isRecognizingBatch || item.status === "processing" || item.recognition?.status === "recognizing" || activeItemId === item.id}
                    title={activeItemId === item.id ? t("请先退出当前录入，再移除队列项目。") : undefined}
                    onClick={() => mutateItem(item.id, "delete")}
                  ><UiText text={"移除"} /></button>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : null}
    </UiElement>
  );
}
