"use server";

import { requireAccount } from "@/lib/account-server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { rateUsage } from "@/lib/financial-settings";
import { dataRevision, prisma } from "@/lib/prisma";
import { parseFxRate, rateVersion, type FxRate } from "@/lib/financial-reporting";

type State = { error?: string; saved?: boolean; version?: string };
const conflict = "汇率已更改或删除，请刷新后核对。";

function verifyRate(rate: FxRate | null, form: FormData) {
  if (!rate || form.get("expected") !== rateVersion(rate)) throw new Error(conflict);
  const { id, effectiveDate, revision, rateMicros, source } = rate;
  return { id, effectiveDate, revision, rateMicros, source };
}
const failure = (error: unknown): State => ({ error: error instanceof Error ? error.message : "Unable to save settings" });

export async function savePrimaryCurrency(_state: State, formData: FormData): Promise<State> {
  await requireAccount();
  try {
    const currency = String(formData.get("reportingCurrency"));
    if (!["CNY", "USD"].includes(currency)) throw new Error("Invalid currency");
    await prisma.$transaction(async tx => {
      const where = { id: "default" };
      const current = (await tx.financialSettings.findUnique({where}))?.reportingCurrency ?? "CNY";
      if (currency === current) return;
      if (formData.get("expectedCurrency") !== current) throw new Error("主币种已更改，请刷新后核对。");
      await tx.financialSettings.upsert({ where, create: { ...where, reportingCurrency: currency }, update: { reportingCurrency: currency } });
    });
    revalidatePath("/", "layout");
    return { saved: true };
  } catch (error) { return failure(error); }
}

export async function saveExchangeRate(_state: State, formData: FormData): Promise<State> {
  await requireAccount();
  try {
    const id = String(formData.get("id") ?? "");
    const rateMicros = parseFxRate(String(formData.get("rate") ?? ""));
    const day = String(formData.get("effectiveDate") ?? "");
    const source = String(formData.get("source") ?? "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day) throw new Error("请填写有效日期 / Enter a valid date");
    if (source.length > 200) throw new Error("说明不能超过 200 字 / Note must be at most 200 characters");
    const saved = await prisma.$transaction(async (tx) => {
      const existing = id ? await tx.exchangeRate.findUnique({ where: { id } }) : null;
      const original = id ? verifyRate(existing, formData) : null;
      if (existing && existing.effectiveDate === day && existing.rateMicros === rateMicros && existing.source === source) return existing;
      const last = await tx.exchangeRate.findFirst({ where: { effectiveDate: day }, orderBy: { revision: "desc" } });
      const data = { effectiveDate: day, rateMicros, source, revision: (last?.revision ?? 0) + 1 };
      if (original) {
        const result = await tx.exchangeRate.updateMany({ where: original, data });
        if (result.count !== 1) throw new Error(conflict);
        return {id,...data};
      }
      if (last && last.rateMicros === rateMicros && last.source === source) return last;
      return tx.exchangeRate.create({ data: { id: randomUUID(), ...data } });
    });
    revalidatePath("/", "layout");
    return { saved: true, version: rateVersion(saved) };
  } catch (error) { return failure(error); }
}

export async function previewRateRemoval(id: string) {
  await requireAccount();
  if (typeof id !== "string" || !id || id.length > 128) return null;
  return prisma.$transaction(tx => rateUsage(tx, id), { timeout: 30_000 });
}

export async function deleteExchangeRate(_state: State, formData: FormData): Promise<State> {
  await requireAccount();
  try {
    const id = String(formData.get("id") ?? "");
    if (!id) throw new Error("Invalid rate");
    await prisma.$transaction(async tx => {
      const where = verifyRate(await tx.exchangeRate.findUnique({ where: { id } }), formData);
      const revision = await dataRevision(tx);
      if (formData.get("revision") !== revision.toString()) throw new Error("收藏数据已变化，请重新核对删除范围。");
      const result = await tx.exchangeRate.deleteMany({ where });
      if (result.count !== 1) throw new Error(conflict);
    });
    revalidatePath("/", "layout");
    return { saved: true };
  } catch (error) { return failure(error); }
}
