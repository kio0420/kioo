import { readBmpHeader } from '../../io/bmp';
import type { FileSource } from '../../io/source';
import { NEEDED_DIRS } from '../../io/source';
import { decode } from '../../io/text';
import type { Block } from '../../pdx/ast';
import { colorOf, find, findAll, get, items, num, parse, scalar, sub } from '../../pdx/parser';
import type { RGB } from '../../model/types';
import type { BaseCountry, BaseIndex, BaseState, BuildingDef, ImportReport, ProvinceInfo } from './base';
import { FALLBACK_GFX, FALLBACK_GFX_2D, FALLBACK_IDEOLOGIES } from './base';

// Base game folder → BaseIndex. Pure apart from the FileSource, so it runs the same in the
// Web Worker and in unit tests.

export type Progress = (step: string, done: number, total: number) => void;

export class ImportError extends Error {}

const base = (p: string) => p.slice(p.lastIndexOf('/') + 1);
const lower = (p: string) => p.toLowerCase();

export async function gameVersion(src: FileSource): Promise<string> {
  try {
    const j = JSON.parse(decode(await src.read('launcher-settings.json')).text) as { rawVersion?: string; version?: string };
    const raw = j.rawVersion ?? j.version ?? '';
    const m = /(\d+\.\d+(?:\.\d+)*)/.exec(raw);
    return m ? m[1]! : 'unknown';
  } catch { return 'unknown'; }
}

export async function fingerprint(src: FileSource, version: string): Promise<string> {
  const all = await src.list(NEEDED_DIRS);
  const key = ['map/definition.csv', 'map/provinces.bmp', 'common/countries/colors.txt'];
  const sizes = await Promise.all(key.map((k) => src.size(k)));
  return `${version}|${all.length}|${sizes.join(',')}`;
}

export async function importBase(src: FileSource, progress: Progress = () => {}): Promise<BaseIndex> {
  const t0 = Date.now();
  const report: ImportReport = { ms: 0, files: 0, stateFiles: 0, states: 0, countries: 0, provinces: 0, mapSize: null, encodings: {}, problems: [] };
  const all = await src.list(NEEDED_DIRS);
  const byLower = new Map(all.map((p) => [lower(p), p]));
  const has = (p: string) => byLower.has(lower(p));
  const filesIn = (dir: string, ext: string) => all.filter((p) => lower(p).startsWith(lower(dir) + '/') && lower(p).endsWith(ext) && !lower(p).slice(dir.length + 1).includes('/'));

  if (!has('map/definition.csv')) throw new ImportError('這個資料夾裡找不到 map/definition.csv。請選鋼鐵雄心4 的安裝資料夾（裡面有 map、history、common 這些資料夾）。');
  const version = await gameVersion(src);

  async function text(path: string): Promise<string> {
    const { text, encoding } = decode(await src.read(path));
    report.encodings[encoding] = (report.encodings[encoding] ?? 0) + 1;
    report.files++;
    return text;
  }
  async function script(path: string): Promise<Block> {
    const t = await text(path);
    const r = parse(t);
    for (const e of r.errors.slice(0, 3)) report.problems.push(`${path}：${e.message}`);
    return r.body;
  }

  // ---- provinces ----
  progress('讀取省份定義（definition.csv）', 0, 1);
  const provinces: Record<number, ProvinceInfo> = {};
  const colorToId = new Map<number, number>();
  for (const line of (await text('map/definition.csv')).split(/\r?\n/)) {
    const f = line.split(';');
    if (f.length < 5) continue;
    const id = Number(f[0]);
    if (!Number.isInteger(id) || id <= 0) continue;
    const color: RGB = [Number(f[1]), Number(f[2]), Number(f[3])];
    const t = (f[4] ?? '').trim().toLowerCase();
    provinces[id] = { id, color, type: t === 'sea' ? 'sea' : t === 'lake' ? 'lake' : 'land', coastal: (f[5] ?? '').trim() === 'true', terrain: (f[6] ?? '').trim(), continent: Number(f[7] ?? 0) || 0 };
    colorToId.set((color[0] << 16) | (color[1] << 8) | color[2], id);
  }
  report.provinces = Object.keys(provinces).length;
  if (Math.max(0, ...Object.keys(provinces).map(Number)) > 65535) throw new ImportError('省份超過 65535 個，工作台目前不支援');

  // ---- provinces.bmp → province id per pixel ----
  progress('解碼地圖（provinces.bmp）', 0, 1);
  let map: BaseIndex['map'] = null;
  const provinceCenter: Record<number, [number, number]> = {};
  const provincePixels: Record<number, number> = {};
  const adjacency: Record<number, number[]> = {};
  if (has('map/provinces.bmp')) {
    const bytes = await src.read('map/provinces.bmp');
    report.files++;
    try {
      const r = bmpToIds(bytes, colorToId);
      map = { width: r.width, height: r.height, ids: r.ids };
      report.mapSize = [r.width, r.height];
      if (r.unknown > 0) report.problems.push(`map/provinces.bmp：有 ${r.unknown} 個像素的顏色不在 definition.csv 裡`);
      const sx = new Float64Array(65536), sy = new Float64Array(65536), cnt = new Uint32Array(65536);
      const pairs = new Set<number>();
      const { width: W, height: H, ids } = r;
      for (let y = 0; y < H; y++) {
        const row = y * W;
        for (let x = 0; x < W; x++) {
          const a = ids[row + x]!;
          sx[a] += x; sy[a] += y; cnt[a]!++;
          if (x + 1 < W) { const b = ids[row + x + 1]!; if (b !== a) pairs.add(a < b ? a * 65536 + b : b * 65536 + a); }
          if (y + 1 < H) { const b = ids[row + W + x]!; if (b !== a) pairs.add(a < b ? a * 65536 + b : b * 65536 + a); }
        }
      }
      for (const id of Object.keys(provinces).map(Number)) {
        if (cnt[id]) { provinceCenter[id] = [Math.round(sx[id]! / cnt[id]!), Math.round(sy[id]! / cnt[id]!)]; provincePixels[id] = cnt[id]!; }
      }
      for (const k of pairs) {
        const a = Math.floor(k / 65536), b = k % 65536;
        if (!a || !b) continue;
        (adjacency[a] ??= []).push(b); (adjacency[b] ??= []).push(a);
      }
    } catch (e) {
      report.problems.push(`map/provinces.bmp：${(e as Error).message}`);
    }
  } else report.problems.push('找不到 map/provinces.bmp，地圖不會顯示');

  // ---- strategic regions ----
  const regions: BaseIndex['regions'] = {};
  const provinceRegion: Record<number, number> = {};
  const regionFiles = filesIn('map/strategicregions', '.txt');
  for (const [i, f] of regionFiles.entries()) {
    if (i % 20 === 0) progress('讀取戰略區', i, regionFiles.length);
    for (const n of findAll(await script(f), 'strategic_region')) {
      if (n.value.t !== 'block') continue;
      const b = n.value.body;
      const id = num(b, 'id');
      if (id === undefined) continue;
      const ps = items(sub(b, 'provinces')).map(Number);
      regions[id] = { id, name: get(b, 'name') ?? `STRATEGICREGION_${id}`, provinces: ps };
      for (const p of ps) provinceRegion[p] = id;
    }
  }

  // ---- states ----
  const states: Record<number, BaseState> = {};
  const stateFiles: Record<string, string> = {};
  const provinceState: Record<number, number> = {};
  const sf = filesIn('history/states', '.txt');
  report.stateFiles = sf.length;
  for (const [i, f] of sf.entries()) {
    if (i % 50 === 0) progress('讀取州', i, sf.length);
    const t = await text(f);
    stateFiles[base(f)] = t;
    const r = parse(t);
    for (const e of r.errors.slice(0, 3)) report.problems.push(`${f}：${e.message}`);
    for (const n of findAll(r.body, 'state')) {
      if (n.value.t !== 'block') continue;
      const st = readState(n.value.body, base(f));
      if (!st) continue;
      if (states[st.id]) report.problems.push(`${f}：州 ID ${st.id} 重複（另一個在 ${states[st.id]!.file}）`);
      states[st.id] = st;
      for (const p of st.provinces) provinceState[p] = st.id;
    }
  }
  report.states = Object.keys(states).length;

  // ---- countries ----
  progress('讀取國家', 0, 1);
  const countries: Record<string, BaseCountry> = {};
  for (const f of filesIn('common/country_tags', '.txt')) {
    const b = await script(f);
    if (get(b, 'dynamic_tags') === 'yes') continue;
    for (const n of b) {
      if (n.k !== 'assign' || !/^[A-Za-z0-9]{3}$/.test(n.key)) continue;
      const file = scalar(n.value);
      if (file) countries[n.key] = { tag: n.key, file: 'common/' + file.replace(/\\/g, '/'), historyFile: null, colorMap: null, colorUi: null, capital: null, graphicalCulture: null };
    }
  }
  const gfx = new Set<string>(), gfx2d = new Set<string>();
  const countryFileTag = new Map(Object.values(countries).map((c) => [lower(c.file), c.tag]));
  for (const f of filesIn('common/countries', '.txt')) {
    if (lower(base(f)) === 'colors.txt') continue;
    const b = await script(f);
    const g = get(b, 'graphical_culture'), g2 = get(b, 'graphical_culture_2d');
    if (g) gfx.add(g);
    if (g2) gfx2d.add(g2);
    const tag = countryFileTag.get(lower(f));
    if (tag) {
      const c = countries[tag]!;
      c.graphicalCulture = g ?? null;
      c.colorMap = colorOf(find(b, 'color')?.value) ?? null;
    }
  }
  let colorsTxt: string | null = null;
  if (has('common/countries/colors.txt')) {
    colorsTxt = await text(byLower.get('common/countries/colors.txt')!);
    for (const n of parse(colorsTxt).body) {
      if (n.k !== 'assign' || n.value.t !== 'block') continue;
      const c = countries[n.key];
      if (!c) continue;
      c.colorMap = colorOf(find(n.value.body, 'color')?.value) ?? c.colorMap;
      c.colorUi = colorOf(find(n.value.body, 'color_ui')?.value) ?? null;
    }
  }
  for (const f of filesIn('history/countries', '.txt')) {
    const tag = base(f).slice(0, 3);
    const c = countries[tag];
    if (!c) continue;
    c.historyFile = base(f);
    const b = await script(f);
    c.capital = num(b, 'capital') ?? null;
  }
  report.countries = Object.keys(countries).length;

  // ---- definitions used by forms ----
  const stateCategories: Record<string, { slots: number }> = {};
  for (const f of filesIn('common/state_category', '.txt')) {
    const b = sub(await script(f), 'state_categories');
    for (const n of b ?? []) if (n.k === 'assign' && n.value.t === 'block') stateCategories[n.key] = { slots: num(n.value.body, 'local_building_slots') ?? 0 };
  }
  const buildings: Record<string, BuildingDef> = {};
  for (const f of filesIn('common/buildings', '.txt')) {
    const b = sub(await script(f), 'buildings');
    for (const n of b ?? []) {
      if (n.k !== 'assign' || n.value.t !== 'block') continue;
      const d = n.value.body;
      buildings[n.key] = { maxLevel: num(d, 'max_level') ?? 0, sharesSlots: get(d, 'shares_slots') === 'yes', provincial: get(d, 'provincial') === 'yes' };
    }
  }
  const ideologies: Record<string, string[]> = {};
  for (const f of filesIn('common/ideologies', '.txt')) {
    for (const n of sub(await script(f), 'ideologies') ?? []) {
      if (n.k !== 'assign' || n.value.t !== 'block') continue;
      const types = sub(n.value.body, 'types');
      ideologies[n.key] = (types ?? []).filter((t) => t.k === 'assign').map((t) => (t as { key: string }).key);
    }
  }

  // ---- names (state and country localisation only) ----
  progress('讀取名稱', 0, 1);
  const names = { en: {} as Record<string, string>, zh: {} as Record<string, string> };
  const wanted = /(state_names|countries)/i;
  for (const [dir, out] of [['localisation/english', names.en], ['localisation/simp_chinese', names.zh]] as const) {
    for (const f of all.filter((p) => lower(p).startsWith(dir + '/') && lower(p).endsWith('.yml') && wanted.test(base(p)))) {
      Object.assign(out, parseLoc(await text(f)));
    }
  }

  // ---- event ids and sprite names (regex only: just the names are needed) ----
  progress('讀取事件 ID 與圖片名稱', 0, 1);
  const eventIds = new Set<string>();
  for (const f of filesIn('events', '.txt')) {
    for (const m of (await text(f)).matchAll(/^\s*id\s*=\s*([A-Za-z0-9_]+\.\d+)/gm)) eventIds.add(m[1]!);
  }
  const sprites = new Set<string>();
  for (const f of filesIn('interface', '.gfx')) {
    for (const m of (await text(f)).matchAll(/\bname\s*=\s*"?(GFX_[A-Za-z0-9_]+)"?/g)) sprites.add(m[1]!);
  }

  const ids = Object.keys(states).map(Number);
  const out: BaseIndex = {
    version, fingerprint: await fingerprint(src, version), map, provinces, provinceCenter, provincePixels, adjacency,
    states, stateFiles, provinceState, regions, provinceRegion, countries, colorsTxt,
    ideologies: Object.keys(ideologies).length ? ideologies : FALLBACK_IDEOLOGIES,
    graphicalCultures: gfx.size ? [...gfx].sort() : FALLBACK_GFX,
    graphicalCultures2d: gfx2d.size ? [...gfx2d].sort() : FALLBACK_GFX_2D,
    stateCategories, buildings, names, maxStateId: ids.length ? Math.max(...ids) : 0,
    eventIds: [...eventIds].sort(), sprites: [...sprites].sort(), report,
  };
  report.ms = Date.now() - t0;
  return out;
}

export function readState(b: Block, file: string): BaseState | null {
  const id = num(b, 'id');
  if (id === undefined) return null;
  const h = sub(b, 'history') ?? [];
  const buildings: Record<string, number> = {};
  const provinceBuildings: Record<number, Record<string, number>> = {};
  for (const n of sub(h, 'buildings') ?? []) {
    if (n.k !== 'assign') continue;
    if (/^\d+$/.test(n.key) && n.value.t === 'block') {
      const pb: Record<string, number> = {};
      for (const m of n.value.body) if (m.k === 'assign') pb[m.key] = Number(scalar(m.value) ?? 0);
      provinceBuildings[Number(n.key)] = pb;
    } else {
      const v = Number(scalar(n.value));
      if (Number.isFinite(v)) buildings[n.key] = v;
    }
  }
  const resources: Record<string, number> = {};
  for (const n of sub(b, 'resources') ?? []) if (n.k === 'assign') resources[n.key] = Number(scalar(n.value) ?? 0);
  const vps: Array<[number, number]> = [];
  for (const n of h) {
    if (n.k === 'assign' && n.key === 'victory_points' && n.value.t === 'block') {
      const xs = items(n.value.body).map(Number);
      if (xs.length >= 2) vps.push([xs[0]!, xs[1]!]);
    }
  }
  const top = (k: string) => h.flatMap((n) => (n.k === 'assign' && n.key === k ? [scalar(n.value)] : [])).filter((x): x is string => !!x);
  return {
    id, file, name: get(b, 'name') ?? `STATE_${id}`,
    provinces: items(sub(b, 'provinces')).map(Number).filter(Number.isFinite),
    owner: get(h, 'owner') ?? null,
    cores: top('add_core_of'), claims: top('add_claim_by'),
    manpower: num(b, 'manpower') ?? 0,
    category: get(b, 'state_category') ?? 'rural',
    buildings, provinceBuildings, resources, victoryPoints: vps,
    localSupplies: num(b, 'local_supplies'),
    impassable: get(b, 'impassable') === 'yes',
  };
}

/** Localisation .yml → key/value (only the first quoted value per line). */
export function parseLoc(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Za-z0-9_.\-]+):\d*\s*"(.*)"\s*(#.*)?$/.exec(line);
    if (m) out[m[1]!] = m[2]!.replace(/\\"/g, '"');
  }
  return out;
}

/** Decode provinces.bmp straight to province ids (no RGB copy: the real map is ~11 M pixels). */
export function bmpToIds(b: Uint8Array, colorToId: Map<number, number>): { width: number; height: number; ids: Uint16Array; unknown: number } {
  const hd = readBmpHeader(b);
  if (hd.bpp !== 24) throw new Error(`provinces.bmp 是 ${hd.bpp} 位元，遊戲只接受 24 位元`);
  if (hd.compression !== 0) throw new Error('provinces.bmp 有壓縮，遊戲只接受不壓縮的 BMP');
  const { width: W, height: H } = hd;
  const stride = Math.ceil((W * 3) / 4) * 4;
  if (hd.offset + stride * H > b.length) throw new Error('BMP 檔案不完整');
  const ids = new Uint16Array(W * H);
  let unknown = 0, lastKey = -1, lastId = 0;
  for (let y = 0; y < H; y++) {
    const src = hd.offset + (hd.topDown ? y : H - 1 - y) * stride;
    const dst = y * W;
    for (let x = 0; x < W; x++) {
      const s = src + x * 3;
      const key = (b[s + 2]! << 16) | (b[s + 1]! << 8) | b[s]!;
      if (key !== lastKey) { lastKey = key; lastId = colorToId.get(key) ?? 0; }
      if (!lastId) unknown++;
      ids[dst + x] = lastId;
    }
  }
  return { width: W, height: H, ids, unknown };
}
