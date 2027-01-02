import type { CategoryId, CustomVocabPack, VocabItem } from '../types/prompt';

const BOM = '\uFEFF';

/** 匯出 CSV 用的中文分類名（匯入時 normalizeCategory 認得回來）。 */
export const CATEGORY_ZH: Record<CategoryId, string> = {
  quality: '畫質與細節詞',
  framing_camera: '構圖與鏡頭角度',
  subject: '主體人物/物件',
  appearance: '髮型、五官與外貌',
  outfit: '服裝與配件',
  pose_action: '姿勢、神態與動作',
  environment: '場景與背景',
  lighting: '光影與氛圍',
  style_medium: '畫風與媒材質感',
};

const HEADER = ['分類', '中文', '英文', '自然語句', '互斥群組', '衝突詞', '別名', '說明'];

/** RFC 4180 跳脫；開頭是 = + - @ 的儲存格前面加單引號，避免 Excel 當成公式執行。 */
export function csvCell(value: string): string {
  const v = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

const csvLine = (cells: string[]) => cells.map(csvCell).join(',');

function itemCells(v: VocabItem): string[] {
  return [
    CATEGORY_ZH[v.category],
    v.zh,
    v.en,
    v.naturalPhrase ?? '',
    v.exclusiveGroup ?? '',
    (v.conflictsWith ?? []).join(';'),
    (v.aliases ?? []).join(';'),
    v.description ?? '',
  ];
}

/** CSV 統計表範本：UTF-8 BOM（Windows Excel 雙擊開啟不亂碼）、表頭與 5 筆示範詞條，CRLF 換行。 */
export function csvTemplate(): string {
  const samples: string[][] = [
    ['光影與氛圍', '丁達爾光束', 'volumetric god rays, tyndall effect', 'volumetric god rays streaming through the air', '', '', '耶穌光;光束', ''],
    ['光影與氛圍', '電影冷調光', 'cold cinematic moonlight', 'cold cinematic moonlight', 'time_of_day', '', '', '夜景用'],
    ['構圖', '全身', 'full body shot, head to toe', 'a full body shot', 'framing', '', '', ''],
    ['服裝', '暗黑蕾絲長裙', 'black gothic lace gown, intricate embroidery', 'a black gothic lace gown with intricate embroidery', '', '', '哥德;蕾絲', ''],
    ['畫風', '底片攝影', 'film photography, kodak portra 400', 'a film photograph shot on Kodak Portra 400', 'medium', '', '', ''],
  ];
  return BOM + [HEADER, ...samples].map(csvLine).join('\r\n') + '\r\n';
}

/** TXT 簡易範本：[分類] 區塊與「中文 | 英文」範例。 */
export function txtTemplate(): string {
  return [
    '# PromptForge 自訂詞庫（TXT 範本）',
    '# 每行一個詞條，用 | 或 Tab 分欄，不用逗號分欄（英文裡的逗號會保留）',
    '# 欄位：英文 ／ 中文 | 英文 ／ 中文 | 英文 | 互斥群組 ／ 分類 | 中文 | 英文 | 互斥群組 | 自然語句 | 說明',
    '# # 或 // 開頭是註解；[分類] 之後的行都歸到那個分類',
    '',
    '[光影與氛圍]',
    '丁達爾光束 | volumetric god rays, tyndall effect',
    '電影冷調光 | cold cinematic moonlight | time_of_day',
    '柔和逆光 | soft backlit, rim light',
    '',
    '[服裝與配件]',
    '暗黑蕾絲長裙 | black gothic lace gown, intricate embroidery',
    'leather trench coat',
    '',
  ].join('\n');
}

/** 自訂詞庫匯出成 CSV（可再匯入）。 */
export function exportCustomCsv(items: readonly VocabItem[]): string {
  return BOM + [HEADER, ...items.map(itemCells)].map(csvLine).join('\r\n') + '\r\n';
}

/** 自訂詞庫完整備份 JSON（可再匯入）。 */
export function exportCustomJson(packs: readonly CustomVocabPack[], exportedAt = Date.now()): string {
  return JSON.stringify({ app: 'PromptForge', version: 1, exportedAt, packs }, null, 2);
}
