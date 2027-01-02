// T05：運量模組。加站後總量與鄰站的變化，以及和 MODEL.md 第 11.1 節紙上推演一致。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demand, nestedShares, rampFactor, timeGainMinutes } from '../core/demand.ts';
import type { Content, Scenario } from '../core/types.ts';
import { loadContent } from '../tools/load.ts';

const content = loadContent();
const none = new Set<string>();
const all = new Set(['miaoli', 'changhua', 'yunlin']);
const round = (x: number) => Math.round(x);

/** MODEL.md 第 11 節用的小地圖：只有台中站與彰化站、南北彰化兩區。 */
function paperContent(mu: number): Content {
  const full = loadContent();
  const sc: Scenario = structuredClone(full.scenario);
  sc.stations = sc.stations.filter((s) => s.id === 'taichung' || s.id === 'changhua');
  sc.candidates = sc.candidates.filter((c) => c.station === 'changhua');
  sc.zones = sc.zones.filter((z) => z.county === '彰化').map((z) => ({
    ...z,
    // 紙上推演時南彰化到台中站是 45 分鐘（劇本後來改成 35，見 content/scenarios）
    access: { taichung: z.id === 'chw_s' ? 45 : z.access.taichung, changhua: z.access.changhua },
  }));
  sc.stations = sc.stations.map((s) => (s.id === 'changhua' ? { ...s, wait: 20 } : s)); // 推演時彰化站等車 20 分鐘
  return { ...full, scenario: sc, params: { ...full.params, mu, g: 0.006 } }; // 推演用校準前的 g
}

test('巢式比例加起來是 1，mu = 1 時等於多項 logit', () => {
  const hsr = [{ key: 'a', u: -4.6 }, { key: 'b', u: -5.1 }];
  const nested = nestedShares(hsr, -5, 1).shares;
  const den = Math.exp(-4.6) + Math.exp(-5.1) + Math.exp(-5);
  assert.ok(Math.abs(nested.a - Math.exp(-4.6) / den) < 1e-12);
  for (const mu of [0.3, 0.5, 1]) {
    const s = nestedShares(hsr, -5, mu).shares;
    assert.ok(Math.abs(Object.values(s).reduce((x, y) => x + y, 0) - 1) < 1e-12);
  }
});

test('紙上推演的數字（MODEL.md 11.1，未算停站回饋）', () => {
  const v02 = paperContent(0.5);
  const off = { feedback: false };
  const before = demand(v02, none, off);
  assert.equal(round(before.entries.taichung), 4019);
  assert.equal(round(before.other), 3661);
  const after = demand(v02, new Set(['changhua']), off);
  assert.equal(round(after.entries.taichung), 2498);
  assert.equal(round(after.entries.changhua), 2340);
  assert.equal(round(after.other), 2842);
  const shuttle = demand(v02, none, { ...off, shuttles: ['彰化'] });
  assert.equal(round(shuttle.entries.taichung), 4278);
  const mnl = demand(paperContent(1), new Set(['changhua']), off);
  assert.equal(round(mnl.entries.taichung), 2725);
  assert.equal(round(mnl.entries.changhua), 2604);
  assert.equal(round(after.through_loss_hours), 2430);
});

test('加站：高鐵總量增加，鄰站減少，其他運具減少', () => {
  const before = demand(content, none);
  const after = demand(content, new Set(['changhua']));
  assert.ok(after.hsr > before.hsr);
  assert.ok(after.entries.taichung < before.entries.taichung);
  assert.ok(after.other < before.other);
  // 新站的旅客有一部分是從鄰站轉來，所以高鐵總量的增加小於新站本身
  assert.ok(after.hsr - before.hsr < after.entries.changhua);
});

test('巢式讓新站搶鄰站比較多、新增的高鐵旅客比較少', () => {
  const at = (mu: number) => {
    const c = { ...content, params: { ...content.params, mu } };
    return { before: demand(c, none), after: demand(c, new Set(['changhua'])) };
  };
  const n = at(0.5);
  const m = at(1);
  const lostN = n.before.entries.taichung - n.after.entries.taichung;
  const lostM = m.before.entries.taichung - m.after.entries.taichung;
  assert.ok(lostN / n.after.entries.changhua > lostM / m.after.entries.changhua);
  assert.ok(n.after.hsr - n.before.hsr < m.after.hsr - m.before.hsr);
});

test('三站都開：每站都有人，過路損失是三站加總', () => {
  const r = demand(content, all);
  for (const s of all) assert.ok(r.entries[s] > 0, s);
  const one = demand(content, new Set(['changhua'])).through_loss_hours;
  assert.ok(Math.abs(r.through_loss_hours - 3 * one) < 1e-9);
});

test('停站回饋：開新站讓經過它的旅客變慢', () => {
  const fb = demand(content, new Set(['changhua']));
  const nofb = demand(content, new Set(['changhua']), { feedback: false });
  // 北苗栗往南經過彰化站，開站後比不算回饋時少一點人搭高鐵
  assert.ok(fb.zones.mli_n.south.shares.taichung < nofb.zones.mli_n.south.shares.taichung);
  // 北向不經過彰化站的北苗栗旅客不受影響
  assert.equal(fb.zones.mli_n.north.shares.hsinchu, nofb.zones.mli_n.north.shares.hsinchu);
});

test('地區旅客的時間得失：設站對當地是正的', () => {
  const p = content.params;
  const gain = timeGainMinutes(demand(content, none, { feedback: false }), demand(content, new Set(['changhua']), { feedback: false }), p);
  assert.ok(gain > 0);
});

test('爬升：開通前為 0，之後遞增', () => {
  const p = { ...content.params, g_bg: 0 };
  assert.equal(rampFactor(0, p), 0);
  let last = 0;
  for (let q = 1; q <= 20; q++) {
    const f = rampFactor(q, p);
    assert.ok(f > last && f < 1);
    last = f;
  }
});
