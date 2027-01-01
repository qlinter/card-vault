import { storedQuantity } from "./card-quantity.ts";
import { isGift } from "./financial-history.ts";
import type { UpdateExpenseInput, UpdateTransactionInput, UpdateValuationInput } from "./financial-history-store.ts";
import { optionalText } from "./form-data.ts";

function requiredText(formData: FormData, name: string, label: string): string {
  const trimmed = optionalText(formData, name);
  if (!trimmed) throw new Error(`${label}不能为空。`);
  return trimmed;
}

function requiredDate(formData: FormData, name: string): Date {
  const raw = requiredText(formData, name, "日期");
  const date = new Date(`${raw}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== raw) throw new Error("日期无效。");
  return date;
}

function positiveInteger(formData: FormData, name: string): number {
  const text = requiredText(formData, name, "数量");
  const value = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(value) || value <= 0) throw new Error("数量必须是正整数。");
  return storedQuantity(value);
}

export function transactionInput(formData: FormData, editing = false): UpdateTransactionInput {
  if (optionalText(formData, "secondaryAmount")) throw new Error("每笔交易只能填写一种币种的金额。");
  const kind = requiredText(formData, "kind", "交易类型");
  return {
    kind,
    amount: isGift(kind) ? "0" : editing ? optionalText(formData, "amount") ?? "" : requiredText(formData, "amount", "金额"),
    currency: isGift(kind) ? "CNY" : requiredText(formData, "currency", "币种"),
    quantity: positiveInteger(formData, "quantity"),
    amountKnown: true,
    occurredAt: requiredDate(formData, "occurredAt"),
    source: optionalText(formData, "source"),
    notes: optionalText(formData, "notes")
  };
}

export function expenseInput(formData: FormData): UpdateExpenseInput {
  return {
    kind: requiredText(formData, "kind", "费用类型"),
    context: requiredText(formData, "context", "费用归属"),
    amount: requiredText(formData, "amount", "金额"),
    currency: requiredText(formData, "currency", "币种"),
    occurredAt: requiredDate(formData, "occurredAt"),
    vendor: optionalText(formData, "vendor"),
    notes: optionalText(formData, "notes")
  };
}

export function valuationInput(formData: FormData): UpdateValuationInput {
  return {
    amount: requiredText(formData, "amount", "金额"),
    currency: requiredText(formData, "currency", "币种"),
    valuedAt: requiredDate(formData, "valuedAt"),
    source: requiredText(formData, "source", "估值来源"),
    notes: optionalText(formData, "notes")
  };
}

