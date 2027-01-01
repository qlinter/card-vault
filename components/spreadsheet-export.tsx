"use client";

import { useLanguage } from "./language-provider";

export type SpreadsheetOptions = { publicOnly: boolean; format: "csv" | "xlsx" };
export const defaultSpreadsheetOptions: SpreadsheetOptions = { publicOnly: false, format: "xlsx" };

export function SpreadsheetFields({ options, onChange, scope, disabled }: {
  options: SpreadsheetOptions;
  onChange: (value: SpreadsheetOptions) => void;
  scope: "library" | "selection" | "results";
  disabled?: boolean;
}) {
  const en = useLanguage().locale === "en";
  const { publicOnly, format } = options;
  const label = scope === "selection" ? (en ? "Export selected cards" : "导出选中卡牌")
    : scope === "results" ? (en ? "Export results" : "导出当前结果")
    : publicOnly ? (en ? "Export public cards" : "导出公开档案") : (en ? "Export all cards" : "导出全部档案");
  return <>
    <input type="hidden" name="action" value="export" />
    <input type="hidden" name="publicOnly" value={String(publicOnly)} />
    <label className="export-public">
      <input type="checkbox" checked={publicOnly} disabled={disabled}
        onChange={event => onChange({ ...options, publicOnly: event.currentTarget.checked })} />
      {en ? "Export public archives only" : "仅导出公开档案"}
    </label>
    <select name="format" value={format} aria-label={en ? "File type" : "文件格式"}
      onChange={event => onChange({ ...options, format: event.currentTarget.value === "csv" ? "csv" : "xlsx" })}>
      <option value="xlsx">Excel (.xlsx)</option>
      <option value="csv">CSV</option>
    </select>
    <button type="submit" className="btn btn-secondary" disabled={disabled}>{label}</button>
  </>;
}

export function SpreadsheetNotice({ options }: { options: SpreadsheetOptions }) {
  const en = useLanguage().locale === "en";
  return <span className="muted">{options.publicOnly
    ? (en ? "Excludes notes and financial history. Includes certificate numbers and tags." : "不含备注和财务流水，仍包含证书号与标签。")
    : options.format === "xlsx"
      ? (en ? "May include private cards and financial records. Keep this file private." : "可能含私密档案与财务记录，请妥善保存。")
      : (en ? "May include private cards and notes. Excludes financial history." : "可能含私密档案与备注，不含财务流水。")}</span>;
}
