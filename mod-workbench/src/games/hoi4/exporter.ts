import { utf8 } from '../../io/text';
import { encodeTga } from '../../io/tga';
import type { Block, Node } from '../../pdx/ast';
import { num, parse } from '../../pdx/parser';
import { blk, comment, list, print, quote, rgb, set, w, yesno } from '../../pdx/printer';
import { WORKBENCH_VERSION } from '../../model/project';
import type { Country, Project, StatePatch } from '../../model/types';
import { IDEOLOGIES } from '../../model/types';
import type { BaseIndex } from './base';
import { FLAG_SIZES, locValue } from './rules';
import { buildWorld, type EffState } from './world';
import { EVENT_KEYWORD, eventFileText } from './events';

// Project + base index → every file of the mod, as bytes. Pure: the browser side only renders
// flags into RGBA beforehand (canvas) and writes the result to disk or a zip.

export interface FlagImages { [flagId: string]: { w: number; h: number; rgba: Uint8Array | Uint8ClampedArray }[] /* 82×52, 41×26, 10×7 */ }

export interface ExportResult {
  files: Map<string, Uint8Array>;      // paths relative to the game's mod/ folder
  overwrites: string[];                // base-game files this mod replaces
  newCountries: string[];
  manifest: Manifest;
}

export interface Manifest {
  generator: 'mod-workbench';
  workbenchVersion: string;
  gameVersion: string | null;
  exportedAt: string;
  files: string[];                     // relative to <folder>/
}

const HEADER = (base: BaseIndex | null) =>
  `# 由策略遊戲 Mod 工作台產生（mod-workbench）${base ? `，基於遊戲版本 ${base.version}` : ''}\n`;

export const fileSafe = (s: string) => s.replace(/[^A-Za-z0-9 _-]+/g, '').trim().replace(/\s+/g, ' ').slice(0, 48);

export function countryFileName(p: Project, c: Country): string {
  return fileSafe(p.strings[c.names.base]?.en ?? '') || c.tag;
}

export function exportMod(p: Project, base: BaseIndex | null, flags: FlagImages, opts: { thumbnail?: Uint8Array; now?: Date } = {}): ExportResult {
  const files = new Map<string, Uint8Array>();
  const overwrites: string[] = [];
  const F = p.meta.folder;
  const put = (rel: string, data: Uint8Array) => files.set(`${F}/${rel}`, data);
  const txt = (rel: string, text: string) => put(rel, utf8(text));
  const world = buildWorld(p, base);
  const newCountries = Object.values(p.countries).filter((c) => c.isNew).sort((a, b) => a.tag.localeCompare(b.tag));

  // ---- descriptor ----
  const desc = descriptor(p, !!opts.thumbnail);
  files.set(`${F}.mod`, utf8(desc + `path="mod/${F}"\n`));
  txt('descriptor.mod', desc);
  if (opts.thumbnail) put('thumbnail.png', opts.thumbnail);

  // ---- states: rewrite whole base files that hold a changed state ----
  const byFile = new Map<string, StatePatch[]>();
  for (const sp of Object.values(p.states).sort((a, b) => a.id - b.id)) {
    const bs = base?.states[sp.id];
    if (!bs || Object.keys(sp).length <= 1) continue;
    (byFile.get(bs.file) ?? byFile.set(bs.file, []).get(bs.file)!).push(sp);
  }
  for (const [file, patches] of [...byFile].sort(([a], [b]) => a.localeCompare(b))) {
    const src = base!.stateFiles[file] ?? '';
    const tree = parse(src).body;
    for (const n of tree) {
      if (n.k !== 'assign' || n.key !== 'state' || n.value.t !== 'block') continue;
      const id = num(n.value.body, 'id');
      const patch = patches.find((x) => x.id === id);
      if (patch && id !== undefined) writeState(n.value.body, world.states[id]!, patch);
    }
    txt(`history/states/${file}`, HEADER(base) + print(tree));
    overwrites.push(`history/states/${file}`);
  }

  // ---- new countries ----
  if (newCountries.length) {
    txt(`common/country_tags/${F}_tags.txt`, HEADER(base) + newCountries.map((c) => `${c.tag} = ${quote(`countries/${countryFileName(p, c)}.txt`)}\n`).join(''));
  }
  for (const c of newCountries) {
    const name = countryFileName(p, c);
    txt(`common/countries/${name}.txt`, HEADER(base) + print([
      set('graphical_culture', c.graphicalCulture),
      set('graphical_culture_2d', c.graphicalCulture2d),
      set('color', rgb(c.colorMap)),
    ]));
    txt(`history/countries/${c.tag} - ${name}.txt`, countryHistory(p, base, c));
    if (c.oob === 'minimal') txt(`history/units/${c.tag}_1936.txt`, minimalOob(c, world.states));
    else if (c.oob === 'raw') txt(`history/units/${c.tag}_1936.txt`, HEADER(base) + (c.oobRaw ?? '') + '\n');
    if (c.leaders.length) txt(`common/characters/${F}_${c.tag}.txt`, characters(base, c));
    const sizes = (id: string) => flags[id] ?? flags[c.flagIds.default];
    const def = sizes(c.flagIds.default);
    if (def) {
      FLAG_SIZES.forEach((sz, i) => {
        const img = def[i];
        if (img) put(`${sz.dir}${c.tag}.tga`, encodeTga(img.w, img.h, img.rgba));
      });
      for (const ideo of IDEOLOGIES) {
        const imgs = sizes(c.flagIds.byIdeology[ideo] ?? c.flagIds.default);
        FLAG_SIZES.forEach((sz, i) => { const img = imgs?.[i]; if (img) put(`${sz.dir}${c.tag}_${ideo}.tga`, encodeTga(img.w, img.h, img.rgba)); });
      }
    }
  }
  // colors.txt has to keep its exact name, so the whole base file is written back with the new countries appended
  if (newCountries.length) {
    const entries = newCountries.map((c) => print([set(c.tag, blk([set('color', rgb(c.colorMap)), set('color_ui', rgb(c.colorUi))]))])).join('');
    const head = base?.colorsTxt ? base.colorsTxt.replace(/\s*$/, '\n') + '\n' : '';
    if (base?.colorsTxt) {
      txt('common/countries/colors.txt', head + '# ---- 以下由策略遊戲 Mod 工作台加入 ----\n' + entries);
      overwrites.push('common/countries/colors.txt');
    }
  }

  // ---- events, and on_startup for events that fire at game start ----
  for (const f of p.events) {
    if (!f.events.length) continue;
    txt(`events/${F}_${f.namespace}.txt`, eventFileText(f, HEADER(base)));
  }
  const startup = p.events.flatMap((f) => f.events).filter((e) => e.startup);
  if (startup.length) {
    const byTag = new Map<string, Block>();
    for (const e of startup) {
      const fire = set(EVENT_KEYWORD[e.kind], blk([set('id', e.id), ...(e.startup!.days > 0 ? [set('days', e.startup!.days)] : [])]));
      (byTag.get(e.startup!.tag) ?? byTag.set(e.startup!.tag, []).get(e.startup!.tag)!).push(fire);
    }
    const effect = [...byTag].sort(([a], [b]) => a.localeCompare(b)).map(([tag, fires]) => set(tag, blk(fires)));
    txt(`common/on_actions/${F}_on_actions.txt`, HEADER(base) + print([set('on_actions', blk([set('on_startup', blk([set('effect', blk(effect))]))]))]));
  }

  // ---- localisation ----
  // Ideology-specific country names fall back to the base name, so every government shows a name
  const strings = { ...p.strings };
  for (const c of newCountries) {
    for (const i of IDEOLOGIES) {
      const n = c.names.byIdeology[i];
      if (!n) continue;
      for (const [k, from] of [[n.name, c.names.base], [n.def, c.names.def], [n.adj, c.names.adj]] as const) {
        if (!strings[k] && strings[from]) strings[k] = strings[from]!;
      }
    }
  }
  const stateKeys = new Set(Object.values(p.states).map((s) => s.name).filter((k): k is string => !!k));
  const keys = Object.keys(strings).sort();
  const main = keys.filter((k) => !stateKeys.has(k));
  const st = keys.filter((k) => stateKeys.has(k));
  const loc = (lang: 'english' | 'simp_chinese', ks: string[]) => {
    const pick = (k: string) => (lang === 'english' ? strings[k]?.en || k : strings[k]?.['zh-Hant'] || strings[k]?.en || k);
    return `l_${lang}:\n` + ks.map((k) => ` ${k}:0 "${locValue(pick(k))}"\n`).join('');
  };
  if (main.length) {
    put(`localisation/english/${F}_l_english.yml`, utf8(loc('english', main), true));
    if (p.settings.simpChinese) put(`localisation/simp_chinese/${F}_l_simp_chinese.yml`, utf8(loc('simp_chinese', main), true));
  }
  if (st.length) {
    put(`localisation/english/${F}_state_names_l_english.yml`, utf8(loc('english', st), true));
    if (p.settings.simpChinese) put(`localisation/simp_chinese/${F}_state_names_l_simp_chinese.yml`, utf8(loc('simp_chinese', st), true));
  }

  const manifest: Manifest = {
    generator: 'mod-workbench', workbenchVersion: WORKBENCH_VERSION, gameVersion: base?.version ?? null,
    exportedAt: (opts.now ?? new Date()).toISOString(),
    files: [...files.keys()].filter((k) => k.startsWith(F + '/')).map((k) => k.slice(F.length + 1)).concat('.hoiwb-manifest.json').sort(),
  };
  txt('.hoiwb-manifest.json', JSON.stringify(manifest, null, 2) + '\n');
  return { files, overwrites, newCountries: newCountries.map((c) => c.tag), manifest };
}

export function descriptor(p: Project, picture: boolean): string {
  const m = p.meta;
  let s = '';
  if (m.version) s += `version=${quote(m.version)}\n`;
  if (m.tags?.length) s += `tags={\n${m.tags.map((t) => `\t${quote(t)}\n`).join('')}}\n`;
  s += `name=${quote(m.name)}\n`;
  if (picture) s += `picture="thumbnail.png"\n`;
  for (const r of m.replacePaths) s += `replace_path=${quote(r)}\n`;
  s += `supported_version=${quote(m.supportedVersion)}\n`;
  return s;
}

// ---------- states ----------

const isAssign = (n: Node, key: string) => n.k === 'assign' && n.key === key;

function setTop(b: Block, key: string, value: Parameters<typeof set>[1]): void {
  const n = b.find((x) => isAssign(x, key));
  const nn = set(key, value);
  if (n && n.k === 'assign' && nn.k === 'assign') { n.value = nn.value; return; }
  b.push(nn);
}

function subBlock(b: Block, key: string): Block {
  const n = b.find((x) => isAssign(x, key));
  if (n && n.k === 'assign' && n.value.t === 'block') return n.value.body;
  const nb: Block = [];
  b.push(set(key, blk(nb)));
  return nb;
}

/** Apply a state's changes to its parsed base text, keeping everything else (comments, date blocks). */
export function writeState(body: Block, s: EffState, patch: StatePatch): void {
  if (patch.name) setTop(body, 'name', { t: 'str', v: patch.name });
  if (patch.manpower !== undefined) setTop(body, 'manpower', s.manpower);
  if (patch.category) setTop(body, 'state_category', s.category);
  if (patch.localSupplies !== undefined) setTop(body, 'local_supplies', s.localSupplies ?? 0);
  if (patch.resources) {
    const i = body.findIndex((x) => isAssign(x, 'resources'));
    const node = set('resources', blk(Object.entries(s.resources).filter(([, v]) => v > 0).map(([k, v]) => set(k, v))));
    if (i >= 0) body[i] = node; else body.push(node);
  }
  if (patch.provinces) setTop(body, 'provinces', list(s.provinces));
  const h = subBlock(body, 'history');
  const at = () => { const i = h.findIndex((x) => isAssign(x, 'owner')); return i >= 0 ? i + 1 : 0; };
  if (patch.owner !== undefined) {
    const i = h.findIndex((x) => isAssign(x, 'owner'));
    if (s.owner) { if (i >= 0) (h[i] as { value: unknown }).value = w(s.owner); else h.unshift(set('owner', s.owner)); }
    else if (i >= 0) h.splice(i, 1);
  }
  const replaceAll = (key: string, nodes: Node[]) => {
    for (let i = h.length - 1; i >= 0; i--) if (isAssign(h[i]!, key)) h.splice(i, 1);
    h.splice(at(), 0, ...nodes);
  };
  if (patch.claims) replaceAll('add_claim_by', s.claims.map((t) => set('add_claim_by', t)));
  if (patch.cores) replaceAll('add_core_of', s.cores.map((t) => set('add_core_of', t)));
  if (patch.victoryPoints) replaceAll('victory_points', s.victoryPoints.map(([pr, v]) => set('victory_points', list([pr, v]))));
  if (patch.buildings || patch.provinceBuildings) {
    const nodes: Node[] = Object.entries(s.buildings).filter(([, v]) => v > 0).map(([k, v]) => set(k, v));
    for (const [pr, bs] of Object.entries(s.provinceBuildings).sort(([a], [b]) => Number(a) - Number(b))) {
      const inner = Object.entries(bs).filter(([, v]) => v > 0).map(([k, v]) => set(k, v));
      if (inner.length) nodes.push(set(pr, blk(inner)));
    }
    const i = h.findIndex((x) => isAssign(x, 'buildings'));
    const node = set('buildings', blk(nodes));
    if (i >= 0) h[i] = node; else h.push(node);
  }
  body.unshift(comment('由策略遊戲 Mod 工作台修改'));
}

// ---------- countries ----------

const fmt = (x: number) => String(Math.round(x * 1000) / 1000);

export function countryHistory(p: Project, base: BaseIndex | null, c: Country): string {
  const b: Block = [comment(`國家：${p.strings[c.tag]?.['zh-Hant'] ?? ''}（${c.tag}）`)];
  if (c.capitalState !== null) b.push(set('capital', c.capitalState));
  if (c.oob !== 'none') b.push(set('oob', { t: 'str', v: `${c.tag}_1936` }));
  b.push(set('set_research_slots', c.researchSlots));
  b.push(set('set_stability', fmt(c.stability)));
  b.push(set('set_war_support', fmt(c.warSupport)));
  if (c.oob === 'minimal') {
    b.push(comment('最小部隊需要的步兵裝備科技'));
    b.push(set('set_technology', blk([set('infantry_weapons', 1), set('infantry_weapons1', 1)])));
  }
  for (const l of c.leaders) b.push(set('recruit_character', l.id));
  b.push(set('set_popularities', blk(IDEOLOGIES.map((i) => set(i, c.popularities[i])))));
  b.push(set('set_politics', blk([
    set('ruling_party', c.politics.ruling),
    set('last_election', { t: 'str', v: c.politics.lastElection }),
    set('election_frequency', c.politics.electionFrequency),
    set('elections_allowed', yesno(c.politics.electionsAllowed)),
  ])));
  return HEADER(base) + print(b) + (c.extraHistory?.trim() ? '\n# ---- 額外腳本（原樣附加）----\n' + c.extraHistory.trim() + '\n' : '');
}

export function characters(base: BaseIndex | null, c: Country): string {
  const body: Block = c.leaders.map((l) => set(l.id, blk([
    set('name', l.name),
    set('country_leader', blk([
      set('ideology', l.ideology),
      set('traits', list(l.traits)),
      set('expire', { t: 'str', v: '1965.1.1.1' }),
      set('id', -1),
    ])),
  ])));
  return HEADER(base) + print([set('characters', blk(body))]);
}

/** One infantry template and two divisions in the capital (the wiki says buildings misbehave without an OOB). */
export function minimalOob(c: Country, states: Record<number, EffState>): string {
  const cap = c.capitalState !== null ? states[c.capitalState] : undefined;
  const loc = cap ? (cap.victoryPoints[0]?.[0] ?? cap.provinces[0]) : undefined;
  const regiments: Block = [0, 1, 2, 3].map((y) => set('infantry', blk([set('x', 0), set('y', y)])));
  const b: Block = [
    comment('最小部隊配置：一個步兵師模板，首都兩個師。可以之後自己改。'),
    set('division_template', blk([set('name', { t: 'str', v: 'Infantry Division' }), set('regiments', blk(regiments))])),
  ];
  if (loc !== undefined) {
    b.push(set('units', blk([1, 2].map((n) => set('division', blk([
      set('name', { t: 'str', v: `${n}${n === 1 ? 'st' : 'nd'} Infantry Division` }),
      set('location', loc),
      set('division_template', { t: 'str', v: 'Infantry Division' }),
      set('start_experience_factor', '0.2'),
      set('start_equipment_factor', '0.7'),
    ]))))));
  } else b.push(comment('沒有首都，所以沒有放師'));
  return '# 由策略遊戲 Mod 工作台產生（mod-workbench）\n' + print(b);
}
