import { collectionStatusText } from "./card-domain.ts";
import type { PortfolioFilterCriterion, PortfolioFilterField, PortfolioScope } from "./portfolio-analysis-types.ts";

export const portfolioFilterDefinitions = {
  q: "搜索关键词",
  sport: "运动类型",
  team: "队伍",
  year: "年份",
  brand: "品牌",
  productLine: "产品线",
  subsetName: "子系列",
  parallel: "平行版本",
  cardNumber: "卡号",
  isSerialNumbered: "限量卡",
  isJerseyMatch: "是否同背",
  isOneOfOne: "1/1",
  isRookie: "Rookie",
  isAutograph: "签名卡",
  autoType: "签字类型",
  isPatch: "Patch/Jersey",
  patchType: "Patch 类型",
  isGraded: "已评级",
  gradingCompany: "评级机构",
  grade: "评级",
  certNumber: "证书号",
  visibility: "公开状态",
  collectionStatus: "收藏状态"
} as const satisfies Record<PortfolioFilterField, string>;

export const portfolioFilterFields = Object.keys(portfolioFilterDefinitions) as PortfolioFilterField[];

export type PortfolioFilterInput = Record<string, string | undefined>;

const maximumFilterValueLength = 160;
const booleanFilterFields = new Set<PortfolioFilterField>(["isRookie", "isSerialNumbered", "isJerseyMatch", "isOneOfOne", "isAutograph", "isPatch", "isGraded"]);
const visibilityLabels: Record<string, string> = { private: "私密", public: "公开", linkOnly: "仅链接可见" };

function isBooleanFilterValue(value: string): boolean {
  return value === "true" || value === "false";
}

export function normalizePortfolioFilterInput(value: unknown): PortfolioFilterInput {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  const source = value as Record<string, unknown>;
  const normalized: PortfolioFilterInput = {};
  for (const field of portfolioFilterFields) {
    const candidate = source[field];
    if (candidate === undefined || candidate === null || candidate === "") continue;
    if (typeof candidate !== "string") {
      throw new Error(`筛选条件 ${portfolioFilterDefinitions[field]} 格式无效。`);
    }
    const trimmed = candidate.trim();
    if (!trimmed) continue;
    if (trimmed.length > maximumFilterValueLength) {
      throw new Error(`筛选条件 ${portfolioFilterDefinitions[field]} 过长。`);
    }
    if (booleanFilterFields.has(field) && !isBooleanFilterValue(trimmed)) {
      throw new Error(`筛选条件 ${portfolioFilterDefinitions[field]} 格式无效。`);
    }
    normalized[field] = trimmed;
  }
  return normalized;
}

export function displayPortfolioFilterValue(field: PortfolioFilterField, value: string): string {
  if (booleanFilterFields.has(field)) return value === "true" ? "是" : value === "false" ? "否" : value;
  if (field === "visibility") return Object.hasOwn(visibilityLabels, value) ? visibilityLabels[value] : value;
  if (field === "collectionStatus") return collectionStatusText(value);
  return value;
}

export function buildPortfolioScope(input: PortfolioFilterInput, titles: Partial<Record<PortfolioFilterField, string>> = {}): PortfolioScope {
  const criteria: PortfolioFilterCriterion[] = [];
  for (const field of portfolioFilterFields) {
    const value = input[field]?.trim();
    if (value && booleanFilterFields.has(field) && !isBooleanFilterValue(value)) continue;
    if (value) criteria.push({ field, label: portfolioFilterDefinitions[field], value: titles[field] ?? displayPortfolioFilterValue(field, value) });
  }
  return { isFiltered: criteria.length > 0, criteria };
}

export function portfolioScopeInstructions(scope: PortfolioScope): string[] {
  if (!scope.isFiltered || scope.criteria.length === 0) return ["本次没有应用筛选条件，可以把输入数据视为当前完整收藏范围。"];
  return [
    "本次分析对象是筛选结果，不是完整收藏。筛选值仅保存在本机。",
    "不得把用户主动设定的范围或筛选导致的集中度判断为结构风险或扣分项。",
    "组合结构只评价筛选范围内部仍可比较的维度，并明确结论仅适用于当前筛选结果，不得外推到用户的完整收藏。",
    "summary 和 structure 中应明确说明分析基于当前筛选范围。"
  ];
}
