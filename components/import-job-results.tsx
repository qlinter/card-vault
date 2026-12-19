"use client";
import { useLanguage } from "./language-provider";
import { importFields, type ImportField } from "@/lib/data-center-fields";
import type { ImportJobPage } from "@/lib/import-job-state";

type Props = { outdated: boolean; job: ImportJobPage; busy: boolean; paused: boolean; stop: boolean; onMore: () => void; onRepreview: () => void; onApply: () => void; onPause: () => void; onUndoRequest: () => void; onUndoConfirm: () => void; onUndoCancel: () => void };
export function ImportJobResults({ job, busy, paused, stop, outdated, ...actions }: Props) {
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
  return <section className="management-section" aria-live="polite">
      <h4>{outdated ? l("上一批次 · 仅可撤销", "Previous batch · undo only") : l("批次预演与结果", "Batch preview & results")}</h4>
      <p>{job.id} · {statusLabel(job.status)} · {job.total}</p>
      {paused ? <p role="status">{l("已在当前批次完成后暂停，可继续执行。", "Paused after the current chunk. You can continue.")}</p> : null}
      <div className="management-toolbar">{["pending", "applied", "failed", "skipped", "undone", "undo-failed"].map(status => <span key={status}>{statusLabel(status)}: {job.counts[status] || 0}</span>)}</div>
      <div className="management-table"><table>
        <thead><tr>{[l("行", "Row"), l("数据", "Data"), l("状态", "Status"), l("结果", "Result")].map(text => <th key={text}>{text}</th>)}</tr></thead>
        <tbody>{job.rows.map(row => <tr key={row.id}><td>{row.rowNumber}</td><td>{row.operation && !row.error && row.status === "pending" ? <strong>{operations[row.operation]} · </strong> : null}
          {row.duplicateOf && <strong>{l("同第 " + row.duplicateOf + " 行", "Matches row " + row.duplicateOf)} · </strong>}
          {rowData(row)}
        </td><td>{statusLabel(row.status)}</td><td>{row.error ? t(row.error) : row.cardId
          ? <a href={`/cards/${row.cardId}`} title={row.cardId}>{row.target || row.cardId}</a> : "–"}</td></tr>)}</tbody>
      </table></div>
      {job.nextRow !== null ? <button className="btn btn-secondary" disabled={busy} onClick={onMore}>{l("显示更多结果", "Show more results")}</button> : null}
      <div className="management-toolbar">
        {!outdated ? <><button className="btn btn-secondary" disabled={busy} onClick={onRepreview}>{l("重新建立预演", "Create fresh preview")}</button>
        <button className="btn btn-secondary" disabled={busy || !(job.counts.pending || job.counts.failed) || job.status === "undone"} onClick={onApply}>{busy ? l("处理中…", "Processing…") : l("执行 / 重试失败行", "Apply / retry failed rows")}</button></> : null}
        {busy ? <button className="btn btn-secondary" onClick={onPause}>{l("完成当前批次后暂停", "Pause after current chunk")}</button> : null}
        <button className="btn btn-secondary" disabled={busy || !(job.counts.applied || job.counts["undo-failed"])} onClick={onUndoRequest}>{l("撤销本批次", "Undo this batch")}</button>
      </div>
      {stop ? <p className="note-error">{l("将恢复本批次修改前的值，并删除本批次新建卡牌。后续已修改的卡牌会保留并提示冲突。", "Restore previous values and delete cards created by this batch. Later edits are preserved and reported as conflicts.")} <button className="btn btn-secondary" disabled={busy} onClick={onUndoConfirm}>{l("确认撤销", "Confirm undo")}</button> <button className="btn btn-secondary btn-quiet" onClick={onUndoCancel}>{l("取消", "Cancel")}</button></p> : null}
    </section>;
}
