import { normalizeCardCollectionStatus } from "./card-domain.ts";

export const lastAcquisitionMessage = "这条流水是当前持仓的唯一来源，请修改取得方式或数量。如需移除整张卡牌，请删除档案。";
export const closedStatusMessage = "清仓状态由最后一笔转出流水决定，请在财务历史中更正卖出或赠送记录。";

export function defaultInitialQuantityForStatus(collectionStatus: string): number {
  return ["sold","gifted"].includes(normalizeCardCollectionStatus(collectionStatus)) ? 0 : 1;
}

export function assertCollectionStatusQuantity(collectionStatus: string, quantity: number): void {
  const minimum = defaultInitialQuantityForStatus(collectionStatus);
  if (minimum === 0 && quantity !== 0) {
    if (collectionStatus === "gifted") throw new Error("已赠出卡牌的持有数量必须为 0，请先登记赠送。");
    throw new Error("已售卡牌的持有数量必须为 0，请先在财务记录中登记出售。");
  }
  if (minimum === 1 && quantity < minimum) {
    throw new Error("持有、待送评、送评中或待售的卡牌数量至少为 1，请先登记买入。");
  }
}

// Both transaction quantities and the derived holding are Prisma Int columns.
export function storedQuantity(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0 || value > 2_147_483_647) {
    throw new Error("数量超出可保存范围，请核对交易数量和累计持仓。");
  }
  return value;
}

export function parseInitialCardQuantity(value: string, collectionStatus: string): number {
  const fallback = defaultInitialQuantityForStatus(collectionStatus);
  const text = value.trim() || String(fallback);
  const quantity = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(quantity)) {
    throw new Error("初始数量必须是非负整数。");
  }
  assertCollectionStatusQuantity(collectionStatus, quantity);
  return storedQuantity(quantity);
}
