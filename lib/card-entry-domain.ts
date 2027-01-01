import { type CardFormValues, emptyCardFormValues } from "./card-form-values.ts";
import {
  cardTextLimits,
  normalizeCardCollectionStatus,
  normalizeCardTags,
  normalizeCardVisibility,
  optionalCardText,
  requiredCardText,
  resolveIsSerialNumbered
} from "./card-domain.ts";
import { normalizeHttpUrl } from "./http-url.ts";
import { readEntryFinance } from "./card-entry-finance.ts";

export const draftConflictMessage = "草稿已在其他窗口更改或结束，当前输入已保留。";
export const cardEntryDraftSchemaVersion = 1;
export const draftPageSize = 8;

// The defaults define both the draft allowlist and each input type.
const formFields = Object.keys(emptyCardFormValues) as (keyof CardFormValues)[];
type FieldsOfType<T> = { [K in keyof CardFormValues]: CardFormValues[K] extends T ? K : never }[keyof CardFormValues];
const cardFormStringFields = formFields.filter((key): key is FieldsOfType<string> => typeof emptyCardFormValues[key] === "string");
const cardFormBooleanFields = formFields.filter((key): key is FieldsOfType<boolean> => typeof emptyCardFormValues[key] === "boolean");

type CardEntrySaveIntent = "view" | "continue";

const maxDraftFieldLength = 10_000;

export function normalizeCardEntryId(value: unknown): string | undefined {
  if (typeof value !== "string") return;
  const normalized = value.trim();
  return /^[A-Za-z0-9_-]{1,128}$/.test(normalized) ? normalized : undefined;
}

function collectValues(read: (field: keyof CardFormValues) => unknown, checked: (value: unknown) => boolean): CardFormValues {
  const values = { ...emptyCardFormValues };
  for (const field of cardFormStringFields) {
    const raw = read(field);
    if (typeof raw === "string" && raw) {
      values[field] = field === "financialRecords" ? raw : raw.slice(0, maxDraftFieldLength);
    }
  }
  for (const field of cardFormBooleanFields) values[field] = checked(read(field));
  return values;
}

export function normalizeCardFormValues(input: unknown): CardFormValues {
  const source = input && typeof input === "object" ? input as Record<string, unknown> : {};
  return collectValues(field => source[field], value => value === true);
}

export function readCardFormValues(formData: FormData): CardFormValues {
  return collectValues(
    field => field === "financialRecords" ? readEntryFinance(formData) : formData.get(field),
    value => value === "on" || value === "true"
  );
}

export function readCardEntrySaveIntent(formData: FormData): CardEntrySaveIntent {
  const value = formData.get("saveIntent");
  return value === "continue" ? value : "view";
}

export function serializeCardEntryDraftValues(values: CardFormValues): string {
  return JSON.stringify(normalizeCardFormValues(values));
}

export function parseCardEntryDraftValues(value: string): CardFormValues {
  try {
    return normalizeCardFormValues(JSON.parse(value));
  } catch {
    return { ...emptyCardFormValues };
  }
}

export function hasCardEntryDraftContent(values: CardFormValues): boolean {
  return (
    cardFormStringFields.some((field) => {
      const value = values[field];
      return Boolean(value.trim() && value !== emptyCardFormValues[field]);
    }) || cardFormBooleanFields.some((field) => values[field] === true)
  );
}

export function cardEntryDraftTitle(values: CardFormValues): string {
  const parts = [values.playerName, values.cardTitle, values.year, values.productLine]
    .map((value) => value.trim())
    .filter(Boolean);
  return parts.slice(0, 3).join(" · ") || "未命名草稿";
}

export function buildCardData(values: CardFormValues) {
  const serialNumber = optionalCardText(values.serialNumber, "编号");
  const serialRange = optionalCardText(values.serialRange, "编号范围");
  const gradingLinkRaw = optionalCardText(values.gradingLink, "评级链接", cardTextLimits.link);
  const gradingLink = normalizeHttpUrl(gradingLinkRaw);
  if (gradingLinkRaw && !gradingLink) {
    throw new Error("评级链接必须是有效的 http 或 https 地址。");
  }

  return {
    playerName: requiredCardText(values.playerName, "卡牌主体"),
    cardTitle: requiredCardText(values.cardTitle, "卡牌名称"),
    sport: requiredCardText(values.sport, "运动类型"),
    team: optionalCardText(values.team, "Team"),
    year: optionalCardText(values.year, "年份"),
    brand: optionalCardText(values.brand, "品牌"),
    productLine: optionalCardText(values.productLine, "产品线"),
    subsetName: optionalCardText(values.subsetName, "子系列"),
    parallel: optionalCardText(values.parallel, "平行版本"),
    cardNumber: optionalCardText(values.cardNumber, "卡号"),
    isSerialNumbered: resolveIsSerialNumbered({
      explicit: values.isSerialNumbered,
      serialNumber,
      serialRange
    }),
    serialNumber,
    serialRange,
    isRookie: values.isRookie,
    isJerseyMatch: values.isJerseyMatch,
    isAutograph: values.isAutograph || Boolean(values.autoType.trim()),
    autoType: optionalCardText(values.autoType, "签字类型"),
    isPatch: values.isPatch || Boolean(values.patchType.trim()),
    patchType: optionalCardText(values.patchType, "Patch 类型"),
    gradingCompany: optionalCardText(values.gradingCompany, "评级机构"),
    grade: optionalCardText(values.grade, "评级"),
    certNumber: optionalCardText(values.certNumber, "证书号"),
    gradingLink,
    visibility: normalizeCardVisibility(values.visibility),
    collectionStatus: normalizeCardCollectionStatus(values.collectionStatus),
    tags: normalizeCardTags(values.tags),
    publicDescription: optionalCardText(
      values.publicDescription,
      "展示描述",
      cardTextLimits.publicDescription
    ),
    notes: optionalCardText(values.notes, "备注", cardTextLimits.notes)
  };
}
