import type { ImportDifferences } from "./import-job-state";
import { transactionDate } from "./financial-business-day";
import "server-only";
import { createHash, randomUUID } from "node:crypto";
import ExcelJS from "exceljs";
import type { Card, Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { parseCsv, validateTable, validateXlsxArchive } from "./tabular-data.js";
import { importFields, type ImportMapping } from "./data-center-fields";
import { buildCardData, normalizeCardFormValues } from "./card-entry-domain";
import { createInitialFinancialHistory } from "./card-entry-finance-service";
import { parseInitialCardQuantity } from "./card-quantity";
import { optionalCardDate } from "./card-domain";
import { CertificateLookup } from "./certificate-lookup";
import { canonicalCardField } from "./card-entry-duplicate-domain";
import { assertValuationSource, formatMinorMoney, moneyValue, normalizeCurrency } from "./financial-history";
import { cardMatchesImport, importMatch, importMatchKey, type ImportMatch } from "./import-matching";
import { loadImportMatchIds } from "./import-preview-matches";
import { OperationError, operationMessages } from "./operation-errors";

const evidenceInclude = { transactions: { orderBy: { id: "asc" } }, expenses: { orderBy: { id: "asc" } }, valuations: { orderBy: { id: "asc" } }, images: { orderBy: { id: "asc" } }, shareItems: { orderBy: { id: "asc" } } } as const;
const json = (value: unknown) => JSON.stringify(value, (_key, item) => typeof item === "bigint" ? item.toString() : item);
const fingerprint = (value: unknown) => createHash("sha256").update(json(value)).digest("hex");
type Input = {
  values: Record<string, string | boolean>;
  amounts?: Record<string, string>;
  changes?: ImportDifferences;
  duplicateOf?: number;
  target?: string;
  existingId?: string;
  expected?: string;
  validationError?: string;
};
const importPolicies = ["skip", "update", "separate"] as const;
const booleanFields = new Set(["isRookie", "isPatch", "isAutograph", "isSerialNumbered"]);
type Options = { policy: typeof importPolicies[number]; kind: "import" };

function importOptions(job: { kind: string; optionsJson: string }): Options {
  const options = JSON.parse(job.optionsJson);
  if (job.kind !== "import" || options?.kind !== "import" || !importPolicies.includes(options.policy)) {
    throw new Error("批次格式不受支持，请使用当前文件导入流程。");
  }
  return options;
}

export async function readImportFile(file: File) {
  if (file.size > 10 * 1024 * 1024) throw new Error("文件不能超过 10 MB。");
  if (/\.csv$/i.test(file.name)) return parseCsv(await file.text());
  if (!/\.xlsx$/i.test(file.name)) throw new Error("请选择 CSV 或 XLSX 文件。");
  const bytes = Buffer.from(await file.arrayBuffer());
  validateXlsxArchive(bytes);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(bytes as unknown as ExcelJS.Buffer);
  const sheet = book.worksheets[0];
  if (!sheet || sheet.rowCount > 10001 || sheet.columnCount > 80) throw new Error("首个工作表为空或超过 10000 行 / 80 列。");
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

function normalizeValues(raw: Record<string, string | boolean>) {
  const values = normalizeCardFormValues(raw);
  if (values.acquisitionMethod === "获赠") values.acquisitionMethod = "gift_in";
  if (values.acquisitionMethod === "买入") values.acquisitionMethod = "purchase";
  if (!("initialQuantity" in raw) && ["sold","gifted"].includes(values.collectionStatus)) values.initialQuantity = "0";
  return values;
}
function validateInitial(raw: Record<string, string | boolean>) {
  const values = normalizeValues(raw), data = buildCardData(values);
  const currency = normalizeCurrency(values.historyCurrency);
  const quantity = parseInitialCardQuantity(values.initialQuantity, data.collectionStatus);
  if (quantity > 100000 || (["sold","gifted"].includes(data.collectionStatus) && quantity !== 0)) throw new Error("初始数量与收藏状态不一致或超过限制。");
  const purchaseDate = optionalCardDate(values.purchaseDate, "购买日期"), valuedAt = optionalCardDate(values.valuationDate, "估值日期");
  if (purchaseDate && quantity > 0) transactionDate(purchaseDate);
  if (!["purchase","gift_in"].includes(values.acquisitionMethod)) throw new Error("取得方式无效。");
  if (values.acquisitionMethod === "gift_in" && (!quantity || !purchaseDate || values.purchasePrice && moneyValue({ amount: values.purchasePrice, currency }).amountMinor !== 0n)) throw new Error("获赠需要日期、正数数量和零取得价。");
  if ((values.purchasePrice || quantity > 1) && !purchaseDate) throw new Error("填写购买价格或多张数量时需要购买日期。");
  if (values.purchasePrice && !quantity) throw new Error("数量为 0 时不能填写购买价格。");
  const amounts: Record<string, string> = {};
  for (const field of ["purchasePrice", "currentValue"] as const) {
    const amount = values[field];
    if (amount) amounts[field] = formatMinorMoney(moneyValue({ amount, currency }).amountMinor, currency);
  }
  if (values.currentValue && (!valuedAt || !values.valuationSource)) throw new Error("估值需要日期和来源。");
  if (values.currentValue) assertValuationSource(values.valuationSource);
  return { values, data, quantity, amounts };
}
async function findMatch(tx: Prisma.TransactionClient, match: ImportMatch, certificates: CertificateLookup) {
  if (match.kind === "certificate") {
    const ids = (await certificates.read(tx))(match.certNumber);
    if (ids.length > 1) throw new Error(operationMessages.ambiguousImport);
    return ids.length ? tx.card.findUniqueOrThrow({ where: { id: ids[0] }, include: evidenceInclude }) : null;
  }
  if (match.kind === "id") return tx.card.findUniqueOrThrow({ where: { id: match.id }, include: evidenceInclude });
  const { kind, ...where } = match;
  void kind;
  const matches = await tx.card.findMany({ where, take: 2, include: evidenceInclude });
  if (matches.length > 1) throw new Error(operationMessages.ambiguousImport);
  return matches[0] ?? null;
}
function metadataPatch(card: Card, raw: Input["values"]) {
  const merged = normalizeCardFormValues({ ...card, ...raw });
  const data = buildCardData(merged);
  if ("collectionStatus" in raw && raw.collectionStatus !== card.collectionStatus) throw new Error("已有卡牌的收藏状态请在详情页按交易数量调整。");
  const patch = Object.fromEntries(Object.entries(data).filter(([key]) => Object.hasOwn(raw, key) && key !== "collectionStatus"));
  if ("serialNumber" in raw || "serialRange" in raw) patch.isSerialNumbered = data.isSerialNumbered;
  if ("autoType" in raw) patch.isAutograph = data.isAutograph;
  if ("patchType" in raw) patch.isPatch = data.isPatch;
  return patch as Record<string, string | boolean | null>;
}

const differentGrader = "证书号相同但评级机构不同，请核对后指定卡牌 ID 或按独立实物新增。";
function checkGrader(input: unknown, matched: unknown) {
  if (input && matched && canonicalCardField(input) !== canonicalCardField(matched)) throw new Error(differentGrader);
}

function reconcileBatch(inputs: Input[], policy: Options["policy"]) {
  if (policy === "separate") return;
  // Keep the first valid row across preview pages. Updating the same object
  // twice would make the second preview invalid as soon as the first was saved.
  const first = new Map<string, number>();
  for (const [index, row] of inputs.entries()) {
    if (row.validationError) continue;
    const descriptor = importMatch(row.values);
    const key = row.existingId ? "id:" + row.existingId : importMatchKey(descriptor);
    const previous = first.get(key);
    if (previous === undefined) { first.set(key, index); continue; }
    row.duplicateOf = previous + 2;
    const original = inputs[previous];
    if (policy === "update") {
      original.validationError = row.validationError = "同一批次有多行指向同一张卡，请合并后重新预演。";
    } else if (!row.existingId && descriptor.kind === "certificate") {
      try { checkGrader(row.values.gradingCompany, original.values.gradingCompany); }
      catch { row.validationError = differentGrader; }
    }
  }
}

export async function previewImport(headers: string[], rows: string[][], mapping: ImportMapping, policy: Options["policy"]) {
  const table = validateTable([headers, ...rows]);
  const targets = Object.values(mapping).filter(Boolean);
  if (!targets.length || targets.some(field => !Object.hasOwn(importFields, field)) || new Set(targets).size !== targets.length || Object.keys(mapping).some(key => !headers.includes(key))) throw new Error("字段映射无效或重复。");
  if (!importPolicies.includes(policy)) throw new Error("重复处理方式无效。");
  const inputs: Input[] = table.rows.map(row => ({ values: Object.fromEntries(table.headers.flatMap<[string, string | boolean]>((header, index) => {
    const field = Object.hasOwn(mapping, header) ? mapping[header] : "";
    if (!field) return [];
    const value = row[index];
    if (booleanFields.has(field)) {
      if (!/^(true|false|1|0|是|否|)$/i.test(value.trim())) return [[field, value]];
      return [[field, /^(true|1|是)$/i.test(value.trim())]];
    }
    return [[field, value]];
  })) }));
  return createPreview(inputs, { policy, kind: "import" });
}
export async function repreviewJob(id: string) {
  const job = await prisma.bulkJob.findUniqueOrThrow({ where: { id }, include: { rows: { orderBy: { rowNumber: "asc" } } } });
  const options = importOptions(job);
  return createPreview(job.rows.map(row => ({ values: (JSON.parse(row.inputJson) as Input).values })), options, randomUUID());
}
async function createPreview(inputs: Input[], options: Options, newBatch = "") {
  const token = fingerprint({ version: 2, inputs, options, newBatch });
  for (const input of inputs) {
    for (const [field, value] of Object.entries(input.values)) if (typeof value === "string") input.values[field] = value.trim();
  }
  const existing = await prisma.bulkJob.findUnique({ where: { token } });
  if (existing) return getJob(existing.id);
  const certificates = new CertificateLookup();
  for (let offset = 0; offset < inputs.length; offset += 100) {
    const batch = inputs.slice(offset, offset + 100);
    const descriptors = batch.map(input => options.policy === "separate" ? null : importMatch(input.values));
    const matches = await loadImportMatchIds(descriptors.flatMap(match => match ? [match] : []), certificates);
    const ids = [...new Set([...matches.values()].filter(found => found.length === 1).flat())];
    const cards = ids.length ? await prisma.card.findMany({ where: { id: { in: ids } }, include: evidenceInclude }) : [];
    const byId = new Map(cards.map(card => [card.id, card]));
    for (const [index, input] of batch.entries()) try {
      for (const [field, value] of Object.entries(input.values)) if (booleanFields.has(field) && typeof value !== "boolean") throw new Error("布尔字段只接受 true / false、1 / 0、是 / 否。");
      const descriptor = descriptors[index];
      const found = descriptor ? matches.get(importMatchKey(descriptor)) || [] : [];
      if (found.length > 1) throw new OperationError("conflict", operationMessages.ambiguousImport);
      if (descriptor?.kind === "id" && !found.length) throw new OperationError("not_found", operationMessages.missingImportCard);
      const card = found.length ? byId.get(found[0]) : undefined;
      if (found.length && (!card || !cardMatchesImport(card, descriptor!))) throw new OperationError("data_changed", operationMessages.importChanged);
      if (card) {
        if (descriptor?.kind === "certificate") checkGrader(input.values.gradingCompany, card.gradingCompany);
        input.target = card.playerName + " · " + card.cardTitle;
        input.existingId = card.id; input.expected = fingerprint(card);
        if (options.policy === "update") {
          const patch = metadataPatch(card, input.values);
          input.changes = {};
          for (const [key, value] of Object.entries(patch)) {
            const before = card[key as keyof Card];
            if (before !== value && (before === null || typeof before === "string" || typeof before === "boolean")) {
              input.changes[key] = [before, value];
            }
          }
          if (["acquisitionMethod", "purchasePrice", "purchaseDate", "currentValue", "initialQuantity"].some(key => input.values[key])) throw new Error("更新已有卡牌仅接受档案字段；估值和交易请在详情页记录。");
        }
      } else input.amounts = validateInitial(input.values).amounts;
    } catch (error) { input.validationError = error instanceof Error ? error.message : "预演失败。"; }
  }
  reconcileBatch(inputs, options.policy);
  const job = await prisma.bulkJob.create({ data: { token, kind: options.kind, optionsJson: json(options), rows: { create: inputs.map((input, index) => ({ rowNumber: index + 2, inputJson: json(input), status: input.validationError ? "failed" : "pending", error: input.validationError ?? null, cardId: input.existingId })) } } });
  return getJob(job.id);
}
export async function getJob(id: string, after = 0) {
  const job = await prisma.bulkJob.findUniqueOrThrow({ where: { id }, include: { rows: { where: { rowNumber: { gt: after } }, orderBy: { rowNumber: "asc" }, take: 101 } } });
  const options = importOptions(job);
  const groups = await prisma.bulkJobRow.groupBy({ by: ["status"], where: { jobId: id }, _count: true });
  const counts = Object.fromEntries(groups.map(row => [row.status, row._count]));
  const rows = job.rows.slice(0, 100);
  return { id: job.id, kind: job.kind, status: job.status, createdAt: job.createdAt.toISOString(), counts, total: groups.reduce((sum, row) => sum + row._count, 0), nextRow: job.rows.length > 100 ? rows.at(-1)!.rowNumber : null, rows: rows.map(row => {
    const { values, amounts, changes, target, existingId, duplicateOf } = JSON.parse(row.inputJson) as Input;
    const operation = options.policy === "skip" && (existingId || duplicateOf) ? "skip" : existingId ? "update" : "create";
    return { id: row.id, rowNumber: row.rowNumber, status: row.status, error: row.error, cardId: row.cardId, values, amounts, operation, changes, target, duplicateOf };
  }) };
}

// Each row is a transaction. Replaying a request never repeats a committed row.
export async function applyJob(id: string, undo = false, cursor?: number) {
  const job = await prisma.bulkJob.findUniqueOrThrow({ where: { id } });
  const options = importOptions(job);
  if (job.status === "undone" && !undo) throw new Error("此批次已撤销。");
  const eligible = undo ? ["applied", "undo-failed"] : ["pending", "failed"];
  const candidates = await prisma.bulkJobRow.findMany({
    where: { jobId: id, status: { in: eligible }, ...(cursor === undefined ? {} : { rowNumber: undo ? { lt: cursor } : { gt: cursor } }) },
    orderBy: { rowNumber: undo ? "desc" : "asc" }, take: 50
  });
  let certificates = new CertificateLookup();
  for (const candidate of candidates) {
    try {
      await prisma.$transaction(async tx => {
        const row = await tx.bulkJobRow.findUniqueOrThrow({ where: { id: candidate.id } });
        if (!eligible.includes(row.status)) return;
        const input = JSON.parse(row.inputJson) as Input;
        if (undo) {
          const current = await tx.card.findUnique({ where: { id: row.cardId! }, include: evidenceInclude });
          const after = JSON.parse(row.afterJson!) as { fingerprint: string };
          if (!current || fingerprint(current) !== after.fingerprint) throw new Error("卡牌已被后续修改，不能自动撤销。");
          if (!row.beforeJson) await tx.card.delete({ where: { id: current.id } });
          else {
            const before = JSON.parse(row.beforeJson) as Card;
            await tx.card.update({ where: { id: current.id }, data: { ...before, createdAt: new Date(before.createdAt), updatedAt: new Date(before.updatedAt) } });
          }
          await tx.bulkJobRow.update({ where: { id: row.id }, data: { status: "undone", error: null } });
          return;
        }
        if (input.validationError) throw new Error(input.validationError);
        // Never let an older separate-card preview overwrite an existing archive.
        if (options.policy === "separate" && input.existingId) throw new Error(operationMessages.importChanged);
        const match = options.policy === "separate" ? null : importMatch(input.values);
        const card = match ? await findMatch(tx, match, certificates) : null;
        if (input.existingId && card?.id !== input.existingId || input.duplicateOf && !card) throw new Error(operationMessages.importChanged);
        if (card && match?.kind === "certificate") checkGrader(input.values.gradingCompany, card.gradingCompany);
        if (card && options.policy === "skip") { await tx.bulkJobRow.update({ where: { id: row.id }, data: { status: "skipped", cardId: card.id, error: null } }); return; }
        if (card && options.policy === "update" && fingerprint(card) !== input.expected) throw new Error("预演后卡牌发生变化，请重新建立批次。");
        let cardId: string;
        let beforeJson: string | null = null;
        if (card) {
          const { transactions, expenses, valuations, images, shareItems, ...before } = card;
          void transactions; void expenses; void valuations; void images; void shareItems;
          cardId = card.id;
          beforeJson = json(before);
          await tx.card.update({ where: { id: card.id }, data: metadataPatch(card, input.values) });
        } else {
          const { values, data, quantity } = validateInitial(input.values);
          const created = await tx.card.create({ data: { ...data, holdingQuantity: quantity } });
          await createInitialFinancialHistory(tx, created.id, values, data.gradingCompany, quantity);
          cardId = created.id;
        }
        const current = await tx.card.findUniqueOrThrow({ where: { id: cardId }, include: evidenceInclude });
        if (match?.kind === "certificate") {
          await certificates.track(tx, current, card ?? undefined);
        }
        await tx.bulkJobRow.update({ where: { id: row.id }, data: { status: "applied", error: null, cardId, beforeJson, afterJson: json({ fingerprint: fingerprint(current) }) } });
      }, { timeout: 15000 });
    } catch (error) {
      certificates = new CertificateLookup();
      await prisma.bulkJobRow.updateMany({ where: { id: candidate.id, status: { in: eligible } }, data: { status: undo ? "undo-failed" : "failed", error: error instanceof Error ? error.message : "操作失败。" } });
    }
  }
  const counts = await prisma.bulkJobRow.groupBy({ by: ["status"], where: { jobId: id }, _count: true });
  const has = (status: string) => counts.some(row => row.status === status);
  const status = undo ? has("undo-failed") ? "undo-partial" : has("applied") ? "undo-running" : "undone" : has("pending") ? "running" : has("failed") ? "partial" : "complete";
  await prisma.bulkJob.update({ where: { id }, data: { status } });
  const rows = await prisma.bulkJobRow.findMany({ where: { jobId: id, id: { in: candidates.map(row => row.id) } }, orderBy: { rowNumber: "asc" }, select: { id: true, rowNumber: true, status: true, error: true, cardId: true } });
  return { id, kind: job.kind, status, counts: Object.fromEntries(counts.map(row => [row.status, row._count])), total: counts.reduce((sum, row) => sum + row._count, 0), delta: true as const, rows, nextCursor: candidates.length === 50 ? candidates.at(-1)!.rowNumber : null };
}

