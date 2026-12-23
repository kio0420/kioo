import type { Country, Ideology, Project, RGB, StatePatch, Tag } from './types';
import { IDEOLOGIES } from './types';

export const WORKBENCH_VERSION = '0.3.0'; // M3

export function newId(): string {
  const a = new Uint8Array(8);
  crypto.getRandomValues(a);
  return [...a].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export const folderOf = (name: string) =>
  name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'my_mod';

export const prefixOf = (folder: string) => (folder.toUpperCase().replace(/[^A-Z0-9_]/g, '_').replace(/^(\d)/, 'M$1').slice(0, 16) || 'MW');

export function newProject(name = '我的 mod', folder = 'my_mod', supportedVersion = '1.17.*'): Project {
  const f = folderOf(folder);
  return {
    format: 'hoiwb', formatVersion: 1, game: 'hoi4', id: newId(),
    meta: { name, folder: f, supportedVersion, version: '0.1.0', tags: ['Alternative History'], replacePaths: [] },
    baseGame: null, countries: {}, states: {}, events: [], focusTrees: [], strings: {}, flags: {},
    settings: { keyPrefix: prefixOf(f), simpChinese: true },
    updatedAt: new Date().toISOString(),
  };
}

export class ProjectFormatError extends Error {}

/** Parse a .hoiwb.json file, migrating older versions. Throws ProjectFormatError with a readable message. */
export function parseProject(text: string): Project {
  let j: unknown;
  try { j = JSON.parse(text); } catch { throw new ProjectFormatError('檔案不是 JSON'); }
  const p = j as Partial<Project>;
  if (!p || p.format !== 'hoiwb') throw new ProjectFormatError('這不是工作台的專案檔（缺少 format: "hoiwb"）');
  if (p.formatVersion !== 1) throw new ProjectFormatError(`專案格式版本 ${String(p.formatVersion)} 比這個工作台新，請更新網頁`);
  if (p.game !== 'hoi4') throw new ProjectFormatError('目前只支援鋼鐵雄心4 的專案');
  const base = newProject();
  const out: Project = {
    ...base, ...p,
    id: typeof p.id === 'string' ? p.id : base.id,
    meta: { ...base.meta, ...(p.meta ?? {}) },
    settings: { ...base.settings, ...(p.settings ?? {}) },
    countries: p.countries ?? {}, states: p.states ?? {}, strings: p.strings ?? {}, flags: p.flags ?? {},
    events: p.events ?? [], focusTrees: p.focusTrees ?? [],
  } as Project;
  return out;
}

export function serializeProject(p: Project): string {
  return JSON.stringify({ ...p, updatedAt: new Date().toISOString() }, null, 2) + '\n';
}

// ---------- countries ----------

/** Localisation keys of a country are derived from its tag. */
export function countryKeys(tag: Tag) {
  const byIdeology: Country['names']['byIdeology'] = {};
  const partyNames: Country['partyNames'] = {};
  for (const i of IDEOLOGIES) {
    byIdeology[i] = { name: `${tag}_${i}`, def: `${tag}_${i}_DEF`, adj: `${tag}_${i}_ADJ` };
    partyNames[i] = { short: `${tag}_${i}_party`, long: `${tag}_${i}_party_long` };
  }
  return { names: { base: tag, def: `${tag}_DEF`, adj: `${tag}_ADJ`, byIdeology }, partyNames };
}

export function newCountry(tag: Tag, color: RGB = [120, 140, 200]): Country {
  const k = countryKeys(tag);
  return {
    tag, isNew: true, colorMap: color, colorUi: color,
    graphicalCulture: 'western_european_gfx', graphicalCulture2d: 'western_european_2d',
    capitalState: null,
    politics: { ruling: 'neutrality', lastElection: '1932.1.1', electionFrequency: 48, electionsAllowed: false },
    popularities: { democratic: 20, fascism: 10, communism: 10, neutrality: 60 },
    stability: 0.5, warSupport: 0.3, researchSlots: 3,
    leaders: [],
    names: k.names, partyNames: k.partyNames,
    flagIds: { default: tag, byIdeology: {} },
    oob: 'minimal',
  };
}

/** Rename a country's tag everywhere in the project (keys, flags, states). */
export function renameTag(p: Project, from: Tag, to: Tag): void {
  const c = p.countries[from];
  if (!c || from === to) return;
  const re = (k: string) => (k === from ? to : k.startsWith(from + '_') ? to + k.slice(from.length) : k);
  for (const k of Object.keys(p.strings)) {
    const nk = re(k);
    if (nk !== k) { p.strings[nk] = p.strings[k]!; delete p.strings[k]; }
  }
  for (const k of Object.keys(p.flags)) {
    const nk = re(k);
    if (nk !== k) { p.flags[nk] = p.flags[k]!; delete p.flags[k]; }
  }
  const keys = countryKeys(to);
  c.tag = to; c.names = keys.names; c.partyNames = keys.partyNames;
  c.flagIds = { default: re(c.flagIds.default), byIdeology: Object.fromEntries(Object.entries(c.flagIds.byIdeology).map(([i, f]) => [i, re(f!)])) };
  for (const l of c.leaders) { l.id = re(l.id); l.name = re(l.name); }
  delete p.countries[from];
  p.countries[to] = c;
  for (const s of Object.values(p.states)) {
    if (s.owner === from) s.owner = to;
    if (s.cores) s.cores = s.cores.map((t) => (t === from ? to : t));
    if (s.claims) s.claims = s.claims.map((t) => (t === from ? to : t));
  }
}

/** Spread popularities so they add up to 100 after one of them was set to `value`. */
export function setPopularity(pop: Record<Ideology, number>, which: Ideology, value: number): Record<Ideology, number> {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  const others = IDEOLOGIES.filter((i) => i !== which);
  const rest = others.reduce((t, i) => t + pop[i], 0);
  const out = { ...pop, [which]: v } as Record<Ideology, number>;
  let left = 100 - v;
  others.forEach((i, n) => {
    const share = n === others.length - 1 ? left : rest > 0 ? Math.round(((100 - v) * pop[i]) / rest) : Math.round((100 - v) / others.length);
    out[i] = Math.max(0, Math.min(left, share));
    left -= out[i];
  });
  return out;
}

export function statePatch(p: Project, id: number): StatePatch {
  return (p.states[id] ??= { id });
}

export function str(p: Project, key: string, lang: 'zh-Hant' | 'en'): string {
  return p.strings[key]?.[lang] ?? '';
}

export function setStr(p: Project, key: string, lang: 'zh-Hant' | 'en', text: string): void {
  const e = (p.strings[key] ??= {});
  if (text) e[lang] = text; else delete e[lang];
  if (!e['zh-Hant'] && !e.en) delete p.strings[key];
}
