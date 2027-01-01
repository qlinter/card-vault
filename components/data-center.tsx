"use client";
import { useRef, useState, type ReactNode } from "react";
import { ImportJobResults } from "./import-job-results";
import { PageHeading, PageBack } from "./page-heading";
import { defaultSpreadsheetOptions, SpreadsheetFields, SpreadsheetNotice } from "./spreadsheet-export";
import { DataTool } from "./data-tool";
import { BackupSettings } from "./backup-settings";
import { useLanguage } from "./language-provider";
import { importFields, guessMapping, type ImportMapping, type ImportField } from "@/lib/data-center-fields";
import { mergeImportJobDelta, type ImportJobPage as Job, type ImportJobDelta } from "@/lib/import-job-state";
async function request(body: unknown) {
  const response = await fetch("/api/data-center", body instanceof FormData ? { method: "POST", body } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json(); if (!response.ok) throw new Error(data.error); return data;
}
export function DataCenter({ maintenance, embedded = false, resumeId, resumeUndo }: { resumeId?: string; resumeUndo?: boolean; maintenance: ReactNode; embedded?: boolean }) {
  const { locale, t } = useLanguage();
  const l = (zh: string, en: string) => locale === "en" ? en : zh;
  const [table, setTable] = useState<{ headers: string[]; rows: string[][] } | null>(null);
  const [mapping, setMapping] = useState<ImportMapping>({}), [policy, setPolicy] = useState("skip");
  const [job, setJob] = useState<Job | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [options, setOptions] = useState(defaultSpreadsheetOptions);
  const [filename, setFilename] = useState("");
  const pauseRequested = useRef(false);
  const [operation, setOperation] = useState<"apply" | "undo" | null>(null);
  const [pausing, setPausing] = useState(false);
  const [paused, setPaused] = useState(false);
  const [stop, setStop] = useState(false);
  const [outdated, setOutdated] = useState(false);
  function invalidatePreview() {
    setError("");
    setStop(false);
    setPaused(false);
    // Keep an existing undo available, but never run a previous mapping or policy.
    if (job?.counts.applied || job?.counts["undo-failed"]) setOutdated(true);
    else setJob(null);
  }
  function showPreview(result: Job) {
    setJob(result);
    setOutdated(false);
    setPaused(false);
    setStop(false);
  }
  async function run(action: () => Promise<void>) { if (busy) return; setBusy(true); setError(""); try { await action(); } catch (error) { setError(error instanceof Error ? error.message : String(error)); } finally { setBusy(false); } }
  async function execute(undo: boolean) {
    if (!job || (!undo && outdated)) return;
    pauseRequested.current = false;
    setPaused(false);
    setStop(false);
    setOperation(undo ? "undo" : "apply");
    try {
      let cursor: number | undefined;
      do {
        const result = await request({ action: undo ? "undo" : "apply", id: job.id, reviewId: job.reviewId, cursor });
        setJob(current => mergeImportJobDelta(current, result as ImportJobDelta));
        cursor = result.nextCursor ?? undefined;
      } while (cursor !== undefined && !pauseRequested.current);
      setPaused(cursor !== undefined && pauseRequested.current);
    } finally {
      setOperation(null);
      setPausing(false);
    }
  }
  async function resumeImport() {
    if (!resumeId) return;
    const response = await fetch(`/api/data-center?id=${encodeURIComponent(resumeId)}`);
    const current = await response.json();
    if (!response.ok) throw new Error(current.error);
    showPreview(current);
  }
  async function loadMoreRows() {
    if (!job || job.nextRow === null) return;
    const response = await fetch(`/api/data-center?id=${encodeURIComponent(job.id)}&after=${job.nextRow}`);
    const next = await response.json();
    if (!response.ok) throw new Error(next.error);
    if (job.reviewId !== next.reviewId) throw new Error(l("预演已更新，请重新打开批次。", "The preview changed. Reopen this batch."));
    setJob(current => current && current.id === next.id ? { ...next, rows: [...current.rows, ...next.rows] } : current);
  }
  return <div className={embedded ? "management-page data-workspace" : "page management-page data-workspace settings-surface"}>
    {!embedded && <PageHeading title={l("备份与数据", "Backup & data")} actions={<PageBack href="/settings" label="返回设置" />} />}
    <div className={embedded ? "data-subsections" : "panel data-subsections"}>
      <BackupSettings maintenance={maintenance}>
        <DataTool id="data-import" title={l("导入表格", "Import spreadsheet")}
          hint={job ? l(`${job.counts.applied || 0} / ${job.total} 行已导入`, `${job.counts.applied || 0} of ${job.total} imported`)
            : resumeId ? (resumeUndo ? l("上次撤销未完成", "Unfinished undo") : l("上次导入未完成", "Unfinished import")) : "Excel / CSV"}>
          <div id="data-transfer" className="management-section transfer-block">
          {error && <p className="note-error" role="alert">{t(error)}</p>}
          {resumeId && !job && !table ? <button type="button" className="btn btn-secondary resume-import" disabled={busy} onClick={() => void run(resumeImport)}>{resumeUndo ? l("查看未完成的撤销", "Review unfinished undo") : l("继续上次未完成的导入", "Resume unfinished import")}</button> : null}
          <div className="import-start">
            <label className="file-picker">
              <span className="btn btn-secondary">{l("选择文件", "Choose file")}</span>
              <input aria-label={l("选择文件", "Choose file")} type="file" accept=".csv,.xlsx" disabled={busy} onChange={event => { const file = event.target.files?.[0]; if (!file) return; setFilename(file.name); invalidatePreview(); setTable(null); setMapping({}); if (file) void run(async () => { const data = new FormData(); data.set("file", file); const result = await request(data); setTable(result); setMapping(guessMapping(result.headers)); }); }} />
            </label>
            <span className="muted import-filename">{filename || l("最多 10 MB，先预演再导入", "Up to 10 MB. Preview before import.")}</span>
            <a className="scope-navigation-link" download href={`/api/data-center?template=xlsx&lang=${locale}`}>{l("下载 Excel 模板", "Download Excel template")}</a>
          </div>
          {table ? <><p>{table.rows.length} {l("行数据", "rows")}</p><div className="mapping-grid import-mapping-grid">{table.headers.map(header => <label key={header}><span title={header}>{header}</span><select disabled={busy} title={mapping[header] ? t(importFields[mapping[header] as ImportField]) : l("忽略此列", "Ignore column")} value={mapping[header] ?? ""} onChange={event => { invalidatePreview(); setMapping({ ...mapping, [header]: event.target.value as ImportField | "" }); }}><option value="">{l("忽略此列", "Ignore column")}</option>{Object.entries(importFields).map(([key, label]) => <option key={key} value={key}>{locale === "en" ? t(label) : label}</option>)}</select><small className="muted" title={table.rows[0][table.headers.indexOf(header)]}>{table.rows[0][table.headers.indexOf(header)]}</small></label>)}</div>
            <div className="import-options"><label><span>{l("重复卡牌", "Duplicate cards")}</span><select disabled={busy} value={policy} onChange={event => { invalidatePreview(); setPolicy(event.target.value); }}><option value="skip">{l("跳过重复", "Skip duplicates")}</option><option value="update">{l("更新档案字段", "Update archive fields")}</option><option value="separate">{l("作为独立实物新增", "Create separate physical cards")}</option></select></label>
            <button className="btn btn-secondary" disabled={busy} onClick={() => void run(async () => { showPreview(await request({ action: "preview", ...table, mapping, policy })); })}>{l("建立导入预演", "Preview import")}</button></div>
            {policy === "update" && <small className="muted">{l("空白保留原值。要清空可选字段，请填 #CLEAR。", "Blanks keep existing values. Enter #CLEAR to erase an optional field.")}</small>}
            {policy === "separate" && Object.values(mapping).includes("id") ? <small className="muted">{l("独立新增将自动生成新 ID，忽略表中 ID。", "Each new card gets a fresh ID. File IDs are ignored.")}</small> : null}</> : null}
          {job ? <ImportJobResults job={job} operation={operation} pausing={pausing} outdated={outdated} busy={busy} paused={paused} stop={stop}
            onMore={() => void run(loadMoreRows)}
            onRepreview={repeatCount => void run(async () => { showPreview(await request({ action: "repreview", id: job.id, repeatCount })); })}
            onApply={() => void run(() => execute(false))} onPause={() => { pauseRequested.current = true; setPausing(true); }}
            onUndoRequest={() => setStop(true)} onUndoConfirm={() => void run(() => execute(true))} onUndoCancel={() => setStop(false)} /> : null}
          </div>
        </DataTool>
        <DataTool id="data-export" title={l("导出表格", "Export spreadsheet")} hint={l("全部或部分卡牌", "All or selected cards")}>
          <form method="post" action="/api/data-center" className="transfer-export-controls">
            <SpreadsheetFields options={options} onChange={setOptions} scope="library" />
          </form>
          <div className="transfer-footnote">
            <SpreadsheetNotice options={options} />
            <a href="/?export=1" className="scope-navigation-link">{l("前往收藏筛选与导出", "Filter and export from Collection")} →</a>
          </div>
        </DataTool>
      </BackupSettings>
    </div>
  </div>;
}
