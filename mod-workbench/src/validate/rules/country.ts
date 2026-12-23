import { tagProblem } from '../../games/hoi4/rules';
import { nameOf } from '../../games/hoi4/world';
import { setPopularity } from '../../model/project';
import type { RGB } from '../../model/types';
import { IDEOLOGIES } from '../../model/types';
import type { Ctx, Issue, Rule } from '../types';

const T = (tag: string, field?: string) => ({ kind: 'country' as const, id: tag, field });
const newOnes = (c: Ctx) => Object.values(c.p.countries).filter((x) => x.isNew);

/** CTY-001 國家代碼 */
export const CTY001: Rule = (c) => {
  const out: Issue[] = [];
  for (const x of newOnes(c)) {
    const why = tagProblem(x.tag);
    if (why) out.push({ code: 'CTY-001', level: 'error', message: `${x.tag}：${why}`, target: T(x.tag, 'tag') });
    else if (c.base?.countries[x.tag]) out.push({ code: 'CTY-001', level: 'error', message: `國家代碼 ${x.tag} 原版已經有了（${nameOf(c.p, c.base, x.tag)}）`, target: T(x.tag, 'tag') });
  }
  return out;
};

/** CTY-002 首都州不存在或不屬於該國；原版國家的首都被拿走時給警告 */
export const CTY002: Rule = (c) => {
  const out: Issue[] = [];
  for (const x of newOnes(c)) {
    if (x.capitalState === null) { out.push({ code: 'CTY-002', level: 'error', message: `${x.tag} 還沒設首都`, target: T(x.tag, 'capital') }); continue; }
    const s = c.world.states[x.capitalState];
    if (!s) out.push({ code: 'CTY-002', level: 'error', message: `${x.tag} 的首都州 ${x.capitalState} 不存在`, target: T(x.tag, 'capital') });
    else if (s.owner !== x.tag) out.push({ code: 'CTY-002', level: 'error', message: `${x.tag} 的首都州 ${x.capitalState} 不屬於它`, target: T(x.tag, 'capital') });
  }
  for (const b of Object.values(c.base?.countries ?? {})) {
    if (b.capital === null || c.p.countries[b.tag]) continue;
    const s = c.world.states[b.capital];
    const owned = c.world.owners[b.tag]?.length ?? 0;
    if (!s || s.owner === b.tag || !s.patched) continue;
    const who = `原版國家 ${nameOf(c.p, c.base, b.tag)}（${b.tag}）`;
    out.push(owned > 0
      ? { code: 'CTY-002', level: 'warning', message: `${who}的首都州 ${b.capital} 被交給了 ${s.owner ?? '沒有人'}，開局時首都會換到別的州`, target: { kind: 'state', id: b.capital } }
      : { code: 'CTY-002', level: 'warning', message: `${who}開局沒有任何州，等於不存在（遊戲可能會出現它的部隊或事件錯誤）`, target: { kind: 'state', id: b.capital } });
  }
  return out;
};

/** CTY-003 支持度總和不是 100 */
export const CTY003: Rule = (c) => newOnes(c).flatMap((x) => {
  const sum = IDEOLOGIES.reduce((t, i) => t + (x.popularities[i] || 0), 0);
  return sum === 100 ? [] : [{
    code: 'CTY-003', level: 'error' as const, message: `${x.tag} 的政黨支持度加起來是 ${sum}，要剛好 100`, target: T(x.tag, 'popularities'),
    fix: { label: '按比例調整', apply: (p) => { const cc = p.countries[x.tag]!; cc.popularities = setPopularity(cc.popularities, cc.politics.ruling, cc.popularities[cc.politics.ruling]); } },
  }];
});

/** CTY-004 執政意識形態的領袖 */
export const CTY004: Rule = (c) => {
  const groups = c.base?.ideologies;
  const groupOf = (sub: string) => Object.entries(groups ?? {}).find(([, xs]) => xs.includes(sub))?.[0];
  const out: Issue[] = [];
  for (const x of newOnes(c)) {
    for (const l of x.leaders) {
      if (groups && !groupOf(l.ideology)) out.push({ code: 'CTY-004', level: 'error', message: `${x.tag} 的領袖意識形態「${l.ideology}」不是遊戲裡的子類型`, target: T(x.tag, 'leaders') });
    }
    if (!x.leaders.some((l) => !groups || groupOf(l.ideology) === x.politics.ruling)) {
      out.push({ code: 'CTY-004', level: 'error', message: `${x.tag} 沒有屬於執政意識形態（${x.politics.ruling}）的領袖`, target: T(x.tag, 'leaders') });
    }
  }
  return out;
};

/** CTY-005 缺國旗 */
export const CTY005: Rule = (c) => newOnes(c).filter((x) => !c.p.flags[x.flagIds.default])
  .map((x) => ({ code: 'CTY-005', level: 'error', message: `${x.tag} 還沒有國旗`, target: T(x.tag, 'flag') }));

/** CTY-006 缺國名、定冠詞國名或形容詞 */
export const CTY006: Rule = (c) => newOnes(c).flatMap((x) => {
  const miss = [['國名', x.names.base], ['定冠詞國名', x.names.def], ['形容詞', x.names.adj]].filter(([, k]) => !c.p.strings[k!]?.en && !c.p.strings[k!]?.['zh-Hant']).map(([n]) => n);
  return miss.length ? [{ code: 'CTY-006', level: 'error' as const, message: `${x.tag} 缺少${miss.join('、')}`, target: T(x.tag, 'names') }] : [];
});

/** CTY-007 新國家沒有任何州 */
export const CTY007: Rule = (c) => newOnes(c).filter((x) => !(c.world.owners[x.tag]?.length))
  .map((x) => ({ code: 'CTY-007', level: 'warning', message: `${x.tag} 沒有任何州，開局時不會出現在地圖上`, target: T(x.tag, 'territory') }));

// CIELAB ΔE (CIE76)
function lab([r, g, b]: RGB): [number, number, number] {
  const f = (v: number) => { v /= 255; return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92; };
  const [R, G, B] = [f(r), f(g), f(b)];
  const x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047, y = R * 0.2126 + G * 0.7152 + B * 0.0722, z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const t = (v: number) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
  return [116 * t(y) - 16, 500 * (t(x) - t(y)), 200 * (t(y) - t(z))];
}
export const deltaE = (a: RGB, b: RGB) => { const [l1, a1, b1] = lab(a), [l2, a2, b2] = lab(b); return Math.hypot(l1 - l2, a1 - a2, b1 - b2); };

/** CTY-008 地圖顏色和相鄰國家太接近 */
export const CTY008: Rule = (c) => {
  if (!c.base) return [];
  const out: Issue[] = [];
  for (const x of newOnes(c)) {
    const near = new Set<string>();
    for (const sid of c.world.owners[x.tag] ?? []) for (const pr of c.world.states[sid]!.provinces) for (const nb of c.base.adjacency[pr] ?? []) {
      const o = c.world.states[c.world.provinceState[nb] ?? -1]?.owner;
      if (o && o !== x.tag) near.add(o);
    }
    for (const o of near) {
      const col = c.world.colors[o];
      if (col && deltaE(x.colorMap, col) < 10) out.push({ code: 'CTY-008', level: 'warning', message: `${x.tag} 的地圖顏色和鄰國 ${nameOf(c.p, c.base, o)}（${o}）太像，地圖上分不出來`, target: T(x.tag, 'color') });
    }
  }
  return out;
};

/** CTY-009 新國家沒有部隊配置 */
export const CTY009: Rule = (c) => newOnes(c).filter((x) => x.oob === 'none')
  .map((x) => ({ code: 'CTY-009', level: 'warning', message: `${x.tag} 沒有部隊配置（OOB），維基說這樣國家的建築可能不正常`, target: T(x.tag, 'oob') }));
