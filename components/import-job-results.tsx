"use client";
import { useLanguage } from "./language-provider";
import { importFields, type ImportField } from "@/lib/data-center-fields";
import type { ImportJobPage } from "@/lib/import-job-state";

type Props = { operation: "apply" | "undo" | null; pausing: boolean; outdated: boolean; job: ImportJobPage; busy: boolean; paused: boolean; stop: boolean; onMore: () => void; onRepreview: (repeatCount?: number) => void; onApply: () => void; onPause: () => void; onUndoRequest: () => void; onUndoConfirm: () => void; onUndoCancel: () => void };
export function ImportJobResults({ job, busy, paused, stop, outdated, operation, pausing, ...actions }: Props) {
  const { locale, t } = useLanguage();
  const l = (zh: string, en: string) => locale === "en" ? en : zh;
  const { onMore, onRepreview, onApply, onPause, onUndoRequest, onUndoConfirm, onUndoCancel } = actions;
  const operations = { create: l("新增", "Create"), update: l("更新", "Update"), skip: l("跳过", "Skip") };
  const field = (key: string) => t(importFields[key as ImportField] ?? key);
  const display = (value: string | boolean | null) => typeof value === "boolean"
    ? (value ? l("是", "Yes") : l("否", "No")) : value || "–";

  function rowData(row: ImportJobPage["rows"][number]) {
    if (row.changes && !row.error) {
      const changes = Object.entries(row.changes);
      return changes.length ? changes.map(([key, [before, after]]) =>
        `${field(key)} ${display(before)} → ${display(after)}`).join(" · ") : l("无字段变更", "No field changes");
    }
    return Object.entries(row.values)
      .filter(([key]) => key !== "id" || row.operation !== "create")
      .map(([key, value]) => `${field(key)} ${row.amounts?.[key] ?? display(value)}`).join(" · ");
  }

  const statusLabel = (status: string) => ({ preview: l("待预演确认", "Preview ready"), running: l("执行中", "Running"), complete: l("已完成", "Complete"), partial: l("部分完成", "Partially complete"), "undo-running": l("撤销中", "Undoing"), "undo-partial": l("部分撤销", "Partially undone"), pending: l("待执行", "Pending"), applied: l("已完成", "Applied"), failed: l("失败", "Failed"), skipped: l("跳过", "Skipped"), undone: l("已撤销", "Undone"), "undo-failed": l("撤销冲突", "Undo conflict") }[status] ?? status);
  const pending = job.counts.pending || 0, failed = job.counts.failed || 0;
  const remaining = pending + failed;
  const applying = !job.status.startsWith("undo") && remaining > 0 && !outdated;
  const canUndo = Boolean(job.counts.applied || job.counts["undo-failed"]);
  const canRepeat = !outdated && ["complete", "undone"].includes(job.status);
  const progress = pausing ? l("处理完当前批次后将暂停", "Pausing after this chunk")
    : operation === "undo" ? l("正在撤销…", "Undoing…")
    : operation === "apply" ? l("正在导入…", "Importing…")
    : paused ? l("已暂停", "Paused") : statusLabel(job.status);
  const canPause = operation === "undo" ? (job.counts.applied || 0) + (job.counts["undo-failed"] || 0) > 50
    : operation === "apply" && remaining > 50;
  const applyLabel = pending === 0 ? l(`重试 ${failed} 个失败行`, `Retry ${failed} failed rows`)
    : paused || job.counts.applied ? l(`继续剩余 ${remaining} 行`, `Continue ${remaining} remaining rows`) : l("确认导入", "Confirm import");
  function repeatImport() {
    const warning = job.policy === "separate" && job.status !== "undone"
      ? l("已导入的卡牌也会再次新增。", "Previously imported cards will be duplicated.") : "";
    if (window.confirm(l(`将为全部 ${job.total} 行新建导入批次。`, `Start a separate import of all ${job.total} rows? `) + warning)) onRepreview(job.total);
  }
  return <section className="management-section import-review">
      <h4>{outdated ? l("上一批次 · 仅可撤销", "Previous batch · undo only") : l("批次预演与结果", "Batch preview & results")}</h4>
      <div className="management-toolbar import-progress" role="status">
        <strong>{progress}</strong>
        <span>{job.total} {l("行", "rows")}</span>
        {["pending", "applied", "failed", "skipped", "undone", "undo-failed"].filter(status => job.counts[status]).map(status => <span key={status}>{statusLabel(status)} {job.counts[status]}</span>)}
      </div>
      <div className="management-toolbar">
        {applying && !operation && <button className="btn btn-primary" disabled={busy || stop} onClick={onApply}>{applyLabel}</button>}
        {canPause && <button className="btn btn-secondary" disabled={pausing} onClick={onPause}>{l("完成当前批次后暂停", "Pause after current chunk")}</button>}
        {applying && !operation && (failed > 0 || job.counts.applied > 0) && <button className="btn btn-secondary" disabled={busy || stop} onClick={() => onRepreview()}>{l("仅重新预演未完成行", "Refresh unfinished rows")}</button>}
        {canUndo && !stop && !operation && <button className="btn btn-secondary" disabled={busy} onClick={onUndoRequest}>{job.status.startsWith("undo-") ? l("继续撤销", "Continue undo") : l("撤销本批次", "Undo this batch")}</button>}
        {canRepeat && !stop && !operation && <button className="btn btn-secondary btn-quiet" disabled={busy} onClick={repeatImport}>{l(`重新预演全部 ${job.total} 行`, `Preview all ${job.total} rows again`)}</button>}
      </div>
      {stop && <p className="note-error" role="alert">{l("将恢复修改前的值，删除本批次新建卡牌。后续已修改的卡牌会保留。", "Restore previous values and delete new cards in this batch. Later edits will be preserved.")} <button className="btn btn-secondary" disabled={busy} onClick={onUndoConfirm}>{l("确认撤销", "Confirm undo")}</button> <button className="btn btn-secondary btn-quiet" disabled={busy} onClick={onUndoCancel}>{l("取消", "Cancel")}</button></p>}
      <div className="management-table"><table>
        <thead><tr>{[l("行", "Row"), l("数据", "Data"), l("状态", "Status"), l("结果", "Result")].map(text => <th key={text}>{text}</th>)}</tr></thead>
        <tbody>{job.rows.map(row => <tr key={row.id}><td>{row.rowNumber}</td><td>{row.operation && !row.error && row.status === "pending" ? <strong>{operations[row.operation]} · </strong> : null}
          {row.duplicateOf && <strong>{l("同第 " + row.duplicateOf + " 行", "Matches row " + row.duplicateOf)} · </strong>}
          {rowData(row)}
        </td><td>{statusLabel(row.status)}</td><td>{row.error ? t(row.error) : row.cardId
          ? <a href={`/cards/${row.cardId}`} title={row.cardId}>{row.target || row.cardId}</a> : "–"}</td></tr>)}</tbody>
      </table></div>
      {job.nextRow !== null ? <button className="btn btn-secondary" disabled={busy} onClick={onMore}>{l("显示更多结果", "Show more results")}</button> : null}
    </section>;
}
