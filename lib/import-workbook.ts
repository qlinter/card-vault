import "server-only";
import ExcelJS from "exceljs";
import { maxRows, maxColumns, maxImportBytes, importSizeError, parseCsv, validateTable, validateXlsxArchive } from "./tabular-data.js";
import { readBoundedFormData } from "./request-body";
import { importFields, type ImportField } from "./data-center-fields";

const columns: ImportField[] = [
  "playerName", "cardTitle", "sport", "year", "brand", "productLine", "parallel", "cardNumber",
  "serialNumber", "serialRange", "gradingCompany", "grade", "certNumber",
  "acquisitionMethod", "initialQuantity", "purchaseDate", "purchasePrice", "historyCurrency",
  "currentValue", "valuationDate", "valuationSource", "tags", "notes", "isJerseyMatch"
];

// Keep examples on a separate sheet. The reader below only imports the first sheet.
export async function createImportTemplate(english: boolean) {
  const book = new ExcelJS.Workbook();
  const data = book.addWorksheet(english ? "Cards" : "收藏录入", { views: [{ state: "frozen", ySplit: 1, xSplit: 2 }] });
  const help = book.addWorksheet(english ? "Examples" : "填写示例", { views: [{ state: "frozen", ySplit: 1 }] });
  for (const sheet of [data, help]) {
    sheet.columns = columns.map(key => ({
      header: english ? key : importFields[key], key, width: ["cardTitle", "notes"].includes(key) ? 30 : 21,
      style: { numFmt: "@" }
    }));
    const header = sheet.getRow(1);
    header.height = 26;
    header.eachCell((cell, i) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.alignment = { vertical: "middle", horizontal: "center" };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: i <= 3 ? "FF15594F" : "FF243951" } };
    });
  }
  const choices = {
    isJerseyMatch: english ? "true,false" : "同背,非同背",
    acquisitionMethod: english ? "purchase,gift_in" : "买入,获赠",
    historyCurrency: "CNY,USD",
    valuationSource: english ? "Personal estimate,Card Auction,eBay,Others" : "个人估值,卡淘成交,eBay成交,Others"
  };
  for (const [key, values] of Object.entries(choices)) {
    const column = data.getColumn(key).letter;
    // Use a range, not 10,000 pre-filled cells that inflate the import.
    const validations = (data as ExcelJS.Worksheet & { dataValidations: { add: (address: string, rule: ExcelJS.DataValidation) => void } }).dataValidations;
    validations.add(`${column}2:${column}${maxRows + 1}`, {
      type: "list", allowBlank: true, formulae: ['"' + values + '"'], showErrorMessage: true,
      error: english ? "Choose a value from the list." : "请使用下拉列表中的值。"
    });
  }
  help.addRow({
    playerName: english ? "Example player" : "示例球员", cardTitle: "Rookie", sport: english ? "Football" : "足球",
    year: "2025", cardNumber: "007", isJerseyMatch: english ? "false" : "非同背", certNumber: "00012345", acquisitionMethod: choices.acquisitionMethod.split(",")[0],
    initialQuantity: "1", purchaseDate: "2025-01-01", purchasePrice: "120.00", historyCurrency: "CNY",
    currentValue: "150.00", valuationDate: "2025-06-01", valuationSource: choices.valuationSource.split(",")[0]
  });
  const notes = english ? [
    "Enter your cards on the first sheet. This sheet is for reference only.",
    "The first three columns are required for new cards. Preserve leading zeros as text.",
    "Use YYYY-MM-DD and up to two decimal places. A price or multiple copies require a date.",
    "Gifts need a date, positive quantity and a blank or zero price. Choose a source and date for valuations.",
    "Updates only affect mapped archive fields. Leave blanks to keep existing values. Use #CLEAR to clear an optional field."
  ] : [
    "请在第一个工作表中填写卡牌。本页只供参考，示例不会导入。",
    "新增时前三列必填。卡号和证书号用文本保存，可保留前导零。",
    "日期格式为 YYYY-MM-DD，金额最多两位小数。填写买价或多张数量时需要购买日期。",
    "获赠需填写日期和正数数量，价格留空或填 0。估值需填写日期和来源。",
    "更新档案时只修改已映射的档案字段。空白保留原值，可选字段可填 #CLEAR 清空。"
  ];
  for (const [i, note] of notes.entries()) {
    help.mergeCells(i + 5, 1, i + 5, 9);
    help.getCell(i + 5, 1).value = note;
    help.getRow(i + 5).height = 23;
  }
  return new Uint8Array(await book.xlsx.writeBuffer());
}

export async function readImportUpload(request: Request) {
  // Multipart boundaries and headers are outside the file's own byte limit.
  const form = await readBoundedFormData(request, maxImportBytes + 1024 * 1024, importSizeError);
  const file = form.get("file");
  if (!(file instanceof File)) throw new Error("请选择文件。");
  return readImportFile(file);
}

async function readImportFile(file: File) {
  if (file.size > maxImportBytes) throw new Error(importSizeError);
  if (/\.csv$/i.test(file.name)) return parseCsv(await file.text());
  if (!/\.xlsx$/i.test(file.name)) throw new Error("请选择 CSV 或 XLSX 文件。");
  const bytes = Buffer.from(await file.arrayBuffer());
  validateXlsxArchive(bytes);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(bytes as unknown as ExcelJS.Buffer);
  const sheet = book.worksheets[0];
  if (!sheet || sheet.rowCount > maxRows + 1 || sheet.columnCount > maxColumns) throw new Error("首个工作表为空或超过 10000 行 / 80 列。");
  const rows: string[][] = [];
  sheet.eachRow(row => {
    const values: string[] = [];
    for (let column = 1; column <= sheet.columnCount; column++) {
      const cell = row.getCell(column);
      if (cell.type === ExcelJS.ValueType.Formula || cell.type === ExcelJS.ValueType.Error) throw new Error("请将公式或错误单元格转换为明确的值后导入。");
      values.push(cell.value instanceof Date ? cell.value.toISOString().slice(0, 10) : cell.text);
    }
    rows.push(values);
  });
  return validateTable(rows);
}
