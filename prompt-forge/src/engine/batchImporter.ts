import type { BatchParseResult, CategoryId, ImportRowPreview, VocabItem } from '../types/prompt';

// ---------- 分類名稱正規化 ----------

const CATEGORY_ALIASES: Record<CategoryId, string[]> = {
  quality: ['quality', '畫質與細節詞', '畫質與細節', '畫質', '細節', '品質'],
  framing_camera: ['framing_camera', 'framing', 'camera', '構圖與鏡頭角度', '構圖與鏡頭', '構圖', '鏡頭', '鏡頭角度', '視角', '角度'],
  subject: ['subject', '主體人物/物件', '主體人物', '主體', '人物', '物件', '角色'],
  appearance: ['appearance', 'hair', '髮型、五官與外貌', '髮型五官與外貌', '外貌', '髮型', '五官', '長相'],
  outfit: ['outfit', 'clothing', '服裝與配件', '服裝', '配件', '服飾', '穿著'],
  pose_action: ['pose_action', 'pose', 'action', '姿勢、神態與動作', '姿勢', '神態', '動作', '表情'],
  environment: ['environment', 'background', 'scene', '場景與背景', '場景', '背景', '環境'],
  lighting: ['lighting', 'light', '光影與氛圍', '光影', '氛圍', '光線', '打光'],
  style_medium: ['style_medium', 'style', 'medium', '畫風與媒材質感', '畫風與媒材', '畫風', '媒材', '風格', '質感'],
};

const norm = (s: string) => s.normalize('NFKC').trim().toLowerCase().replace(/[\s、/／・,，與和]/g, '');

const EXACT = new Map<string, CategoryId>();
for (const [id, names] of Object.entries(CATEGORY_ALIASES) as [CategoryId, string[]][]) {
  for (const n of names) EXACT.set(norm(n), id);
}

/** 把「光影」「光影與氛圍」「lighting」這類寫法對到 CategoryId；認不出來回傳 undefined。 */
export function normalizeCategory(raw: string | undefined): CategoryId | undefined {
  if (!raw) return undefined;
  const k = norm(raw);
  if (!k) return undefined;
  const exact = EXACT.get(k);
  if (exact) return exact;
  // 模糊：文字裡含有某分類的中文別名（兩字以上），且只指向一個分類
  const hits = new Set<CategoryId>();
  for (const [alias, id] of EXACT) if (/[^\x00-\x7f]/.test(alias) && alias.length >= 2 && k.includes(alias)) hits.add(id);
  return hits.size === 1 ? [...hits][0] : undefined;
}

// ---------- CSV / TSV（RFC 4180） ----------

/** RFC 4180：雙引號包覆的欄位可含分隔符、換行，"" 代表一個雙引號；開頭的 UTF-8 BOM 會去掉。 */
export function parseDelimited(text: string, delimiter: ',' | '\t' = ','): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

// ---------- 共用：建立詞條與重複偵測 ----------

export interface ImportOptions {
  /** 這批詞條的群組 ID，用來產生詞條 ID 與整批管理 */
  packId: string;
  /** 沒填分類時套用 */
  defaultCategory?: CategoryId;
  /** 現有詞庫（內建＋已匯入自訂），用來標記重複 */
  existing?: readonly VocabItem[];
}

interface RawFields {
  category?: string;
  zh?: string;
  en?: string;
  naturalPhrase?: string;
  exclusiveGroup?: string;
  conflictsWith?: string;
  aliases?: string;
  description?: string;
}

const list = (s?: string) =>
  s
    ?.split(/[;；]/)
    .map((x) => x.trim())
    .filter(Boolean) ?? [];

/** 匯出時為了防 Excel 公式注入加的單引號，匯入時拿掉。 */
const unguard = (s: string) => s.replace(/^'(?=[=+\-@])/, '');

function buildRow(rowNumber: number, raw: RawFields, category: CategoryId | undefined, opts: ImportOptions, categoryError?: string): ImportRowPreview {
  const clean = (s?: string) => (s === undefined ? '' : unguard(s.trim()));
  const en = clean(raw.en);
  if (!en) return { rowNumber, status: 'error', reason: '缺少英文詞條' };
  if (categoryError) return { rowNumber, status: 'error', reason: categoryError };
  if (!category) return { rowNumber, status: 'error', reason: '沒有分類，也沒有選預設分類' };
  const item: VocabItem = {
    id: `${opts.packId}-${rowNumber}`,
    category,
    zh: clean(raw.zh) || en,
    en,
    source: 'custom',
    packId: opts.packId,
  };
  const natural = clean(raw.naturalPhrase);
  const group = clean(raw.exclusiveGroup);
  const desc = clean(raw.description);
  const conflicts = list(raw.conflictsWith);
  const aliases = list(raw.aliases);
  if (natural) item.naturalPhrase = natural;
  if (group) item.exclusiveGroup = group;
  if (desc) item.description = desc;
  if (conflicts.length) item.conflictsWith = conflicts;
  if (aliases.length) item.aliases = aliases;
  return { rowNumber, status: 'valid', item };
}

const enKey = (s: string) => s.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

/** 和現有詞庫（en 或 id）或同一批前面的列相同者，標成 duplicate；item 保留，覆蓋時要用。 */
function finish(rows: ImportRowPreview[], opts: ImportOptions): BatchParseResult {
  const byEn = new Map((opts.existing ?? []).map((v) => [enKey(v.en), v]));
  const ids = new Set((opts.existing ?? []).map((v) => v.id));
  const seenInBatch = new Set<string>();
  for (const row of rows) {
    if (row.status !== 'valid' || !row.item) continue;
    const k = enKey(row.item.en);
    const match = byEn.get(k);
    if (match) {
      row.status = 'duplicate';
      row.reason = match.source === 'custom' ? '和已匯入的自訂詞重複' : '和內建詞庫重複';
    } else if (ids.has(row.item.id)) {
      row.status = 'duplicate';
      row.reason = '詞條 ID 已存在';
    } else if (seenInBatch.has(k)) {
      row.status = 'duplicate';
      row.reason = '和這批前面的列重複';
    }
    seenInBatch.add(k);
  }
  return {
    rows,
    validCount: rows.filter((r) => r.status === 'valid').length,
    duplicateCount: rows.filter((r) => r.status === 'duplicate').length,
    errorCount: rows.filter((r) => r.status === 'error').length,
  };
}

// ---------- 模式 A：TXT ----------

/**
 * 每行用 | 或 Tab 分欄（不用逗號，英文 Prompt 內的逗號不會被切開）；
 * # 或 // 開頭為註解；[分類] 切換之後各行的分類。
 */
export function parseTxt(text: string, opts: ImportOptions): BatchParseResult {
  const rows: ImportRowPreview[] = [];
  let block: CategoryId | undefined;
  let blockError: string | undefined;
  text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n|\r/)
    .forEach((rawLine, i) => {
      const line = rawLine.trim();
      if (!line || line.startsWith('#') || line.startsWith('//')) return;
      const header = /^\[(.+)\]$/.exec(line);
      if (header) {
        block = normalizeCategory(header[1]);
        blockError = block ? undefined : `無法辨識的分類「${header[1].trim()}」`;
        return;
      }
      const cols = line.split(line.includes('|') ? '|' : '\t').map((c) => c.trim());
      const category = block ?? (blockError ? undefined : opts.defaultCategory);
      let raw: RawFields;
      let cat = category;
      let catErr = blockError;
      if (cols.length === 1) raw = { zh: cols[0], en: cols[0] };
      else if (cols.length <= 3) raw = { zh: cols[0], en: cols[1], exclusiveGroup: cols[2] };
      else {
        const lead = normalizeCategory(cols[0]);
        if (lead) {
          cat = lead;
          catErr = undefined;
          raw = { zh: cols[1], en: cols[2], exclusiveGroup: cols[3], naturalPhrase: cols[4], description: cols[5] };
        } else {
          raw = { zh: cols[0], en: cols[1], exclusiveGroup: cols[2], naturalPhrase: cols[3], description: cols[4] };
        }
      }
      rows.push(buildRow(i + 1, raw, cat, opts, catErr));
    });
  return finish(rows, opts);
}

// ---------- 模式 B：表格 ----------

const HEADER_ALIASES: Record<keyof RawFields, string[]> = {
  category: ['category', '分類', '類別', '群組'],
  zh: ['zh', '中文', '中文名稱', '標籤', '名稱', 'label'],
  en: ['en', '英文', 'prompt', '關鍵字', '英文詞條', 'tag'],
  naturalPhrase: ['naturalphrase', 'natural', '自然語句', '英文句子'],
  exclusiveGroup: ['exclusivegroup', '互斥群組', '互斥組'],
  conflictsWith: ['conflictswith', '互斥id', '衝突詞'],
  aliases: ['aliases', '別名', '搜尋關鍵字'],
  description: ['description', '說明', '備註', 'note'],
};
const headerKey = (s: string) => s.normalize('NFKC').trim().toLowerCase();
const HEADER_MAP = new Map<string, keyof RawFields>();
for (const [field, names] of Object.entries(HEADER_ALIASES) as [keyof RawFields, string[]][]) {
  for (const n of names) HEADER_MAP.set(headerKey(n), field);
}

/** 表頭對到的欄位；同一欄位出現兩次只取第一個。 */
export function mapHeaders(header: readonly string[]): Partial<Record<keyof RawFields, number>> {
  const out: Partial<Record<keyof RawFields, number>> = {};
  header.forEach((h, i) => {
    const field = HEADER_MAP.get(headerKey(h));
    if (field && out[field] === undefined) out[field] = i;
  });
  return out;
}

/** 二維表格（第一列為表頭）。CSV、TSV、貼上的 Excel 和 .xlsx 都走這裡。行號照試算表，表頭是第 1 列。 */
export function parseTable(table: readonly (readonly string[])[], opts: ImportOptions): BatchParseResult {
  const headerIndex = table.findIndex((r) => r.some((c) => c.trim() !== ''));
  if (headerIndex < 0) return finish([], opts);
  const cols = mapHeaders(table[headerIndex]);
  if (cols.en === undefined) {
    return finish([{ rowNumber: headerIndex + 1, status: 'error', reason: '表頭找不到英文欄（en、英文、prompt、tag…）' }], opts);
  }
  const rows: ImportRowPreview[] = [];
  for (let r = headerIndex + 1; r < table.length; r++) {
    const cells = table[r];
    if (cells.every((c) => c.trim() === '')) continue;
    const raw: RawFields = {};
    for (const [field, idx] of Object.entries(cols) as [keyof RawFields, number][]) raw[field] = cells[idx] ?? '';
    const catText = raw.category?.trim();
    const cat = catText ? normalizeCategory(catText) : opts.defaultCategory;
    const catErr = catText && !cat ? `無法辨識的分類「${catText}」` : undefined;
    rows.push(buildRow(r + 1, raw, cat, opts, catErr));
  }
  return finish(rows, opts);
}

// ---------- 自動判斷與 JSON ----------

/**
 * 貼上的文字：第一個有內容的行含 Tab 或逗號、而且表頭認得出英文欄 → 當表格；否則當 TXT。
 * （TXT 也能用 Tab 分欄，所以不能只看有沒有 Tab。）
 */
export function parsePastedText(text: string, opts: ImportOptions): BatchParseResult {
  const first = text.replace(/^\uFEFF/, '').split(/\r?\n|\r/).find((l) => l.trim() !== '') ?? '';
  for (const d of ['\t', ','] as const) {
    if (first.includes(d) && mapHeaders(parseDelimited(first, d)[0] ?? []).en !== undefined) {
      return parseTable(parseDelimited(text, d), opts);
    }
  }
  return parseTxt(text, opts);
}

/** 依副檔名解析文字檔（.txt .csv .tsv .json）。.xlsx 另外處理。 */
export function parseFileText(name: string, text: string, opts: ImportOptions): BatchParseResult {
  const ext = name.toLowerCase().split('.').pop();
  if (ext === 'csv') return parseTable(parseDelimited(text, ','), opts);
  if (ext === 'tsv') return parseTable(parseDelimited(text, '\t'), opts);
  if (ext === 'json') return parseJson(text, opts);
  return parsePastedText(text, opts);
}

/** JSON：自訂詞庫匯出檔（{ packs: [...] }）、單一詞庫包（{ items }）或詞條陣列。每筆照同一套規則驗證。 */
export function parseJson(text: string, opts: ImportOptions): BatchParseResult {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return finish([{ rowNumber: 1, status: 'error', reason: '不是有效的 JSON' }], opts);
  }
  const obj = data as { packs?: { items?: unknown[] }[]; items?: unknown[] };
  const items: unknown[] = Array.isArray(data)
    ? data
    : Array.isArray(obj?.packs)
      ? obj.packs.flatMap((p) => (Array.isArray(p?.items) ? p.items : []))
      : Array.isArray(obj?.items)
        ? obj.items
        : [];
  if (items.length === 0) return finish([{ rowNumber: 1, status: 'error', reason: 'JSON 裡找不到詞條' }], opts);
  const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
  const arr = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').join(';') : str(v));
  const rows = items.map((it, i) => {
    const o = (it && typeof it === 'object' ? it : {}) as Record<string, unknown>;
    const catText = str(o.category);
    const cat = catText ? normalizeCategory(catText) : opts.defaultCategory;
    return buildRow(
      i + 1,
      {
        zh: str(o.zh),
        en: str(o.en),
        naturalPhrase: str(o.naturalPhrase),
        exclusiveGroup: str(o.exclusiveGroup),
        conflictsWith: arr(o.conflictsWith),
        aliases: arr(o.aliases),
        description: str(o.description),
      },
      cat,
      opts,
      catText && !cat ? `無法辨識的分類「${catText}」` : undefined,
    );
  });
  return finish(rows, opts);
}

// ---------- 確認匯入 ----------

export type DuplicateStrategy = 'skip' | 'overwrite';

export interface ImportPlan {
  /** 新增的詞條 */
  add: VocabItem[];
  /** 覆蓋更新的既有自訂詞（保留原本的 id 與 packId） */
  update: VocabItem[];
  /** 略過的列數（重複且不覆蓋、或重複的是內建詞、或格式錯誤） */
  skipped: number;
}

/** 依重複處理策略決定要新增、更新哪些詞條。內建詞永遠不覆蓋。 */
export function planImport(result: BatchParseResult, strategy: DuplicateStrategy, existing: readonly VocabItem[]): ImportPlan {
  const byEn = new Map(existing.map((v) => [enKey(v.en), v]));
  const add: VocabItem[] = [];
  const update: VocabItem[] = [];
  const updated = new Set<string>();
  for (const row of result.rows) {
    if (!row.item) continue;
    if (row.status === 'valid') add.push(row.item);
    else if (row.status === 'duplicate' && strategy === 'overwrite') {
      const target = byEn.get(enKey(row.item.en));
      if (target?.source === 'custom' && !updated.has(target.id)) {
        updated.add(target.id);
        update.push({ ...row.item, id: target.id, packId: target.packId });
      }
    }
  }
  return { add, update, skipped: result.rows.length - add.length - update.length };
}
