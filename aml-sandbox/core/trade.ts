// 貿易交易的商品類別與「營業項目對照表」（規則 R12 用）。全部是簡化過的虛構分類。

import type { Industry } from './types.ts';

export const INDUSTRY_GOODS: Record<Industry, string[]> = {
  餐飲: ['食材', '餐具'],
  零售: ['日用品', '服飾', '3C 產品'],
  貿易: ['電子零件', '機械設備', '紡織品', '食品', '化工原料'],
  營造: ['建材', '機械設備'],
  科技: ['電子零件', '軟體授權'],
  不動產: ['建材'],
  珠寶銀樓: ['黃金', '珠寶'],
  旅行社: ['旅遊服務'],
  非營利團體: ['救援物資'],
  境外公司: ['電子零件', '機械設備', '化工原料', '食品'],
};

/** 和多數營業項目都無關、常被拿來虛報價格的品項。 */
export const UNRELATED_GOODS = ['藝術品', '二手車', '菸酒', '貴金屬', '古董'];

export function goodsMismatch(industry: Industry | undefined, goods: string | undefined): boolean {
  if (!industry || !goods) return false;
  return !INDUSTRY_GOODS[industry].includes(goods);
}
