#!/usr/bin/env node
// 列出一個快照的所有過半組合，並標出被哪條拒絕關係擋住（docs/RULES.md 第 2、3 節）。
// 用法：node coalition-puzzle/tools/combos.mjs de-2025 > coalition-puzzle/docs/COMBOS-DE-2025.md
// shortcut: 只列全員入閣的組合，門檻只支援法定或在任人數，也還沒處理無黨籍；T05 的 core/ 完成後改用它。
import { fileURLToPath } from 'node:url';
import { loadContent } from './validate.mjs';

/** 一塊拼圖 = 一個 play_as:one 的聯盟，或一個政黨。 */
export function pieces(s) {
  const one = new Map(s.blocs.filter((b) => b.play_as === 'one').map((b) => [b.id, b]));
  const out = new Map();
  for (const a of s.actors) {
    if (a.kind === 'unaffiliated') throw new Error('無黨籍要拆成一席一塊，這支工具還不支援');
    const b = one.get(a.bloc);
    const p = out.get(b?.id ?? a.id) ?? { id: b?.id ?? a.id, abbr: (b ?? a).abbr, seats: 0, members: new Set() };
    p.seats += a[s.seats.basis];
    p.members.add(a.id);
    if (a.bloc) p.members.add(a.bloc); // 拒絕關係寫聯盟時，成員黨都算
    out.set(p.id, p);
  }
  return [...out.values()].sort((a, b) => b.seats - a.seats);
}

export function threshold(s) {
  const base = { statutory: s.seats.statutory, sitting: s.seats.sitting }[s.rules.majority_base];
  if (!base) throw new Error(`這支工具不支援 majority_base=${s.rules.majority_base}`);
  return Math.floor(base / 2) + 1;
}

/** 第 3.3 節：只有這些能擋。 */
export const isHard = (r, asOf) => r.kind !== 'past_behavior' && r.scope === 'national' && !r.condition
  && r.valid_from <= asOf && (r.valid_to === null || r.valid_to >= asOf);

/** 所有過半組合：{ ids, names, seats, minimal, blockedBy }，成員少的在前。 */
export function combos(s) {
  const ps = pieces(s), need = threshold(s), hard = s.refusals.filter((r) => isHard(r, s.as_of));
  const out = [];
  for (let m = 1; m < 1 << ps.length; m++) {
    const team = ps.filter((_, i) => m & (1 << i));
    const seats = team.reduce((a, p) => a + p.seats, 0);
    if (seats < need) continue;
    out.push({
      ids: team.map((p) => p.id), names: team.map((p) => p.abbr), seats,
      minimal: team.every((p) => seats - p.seats < need),
      blockedBy: hard.filter((r) => team.some((p) => p.members.has(r.from)) && team.some((p) => p.members.has(r.to))),
    });
  }
  return out.sort((a, b) => a.ids.length - b.ids.length || b.seats - a.seats);
}

export function report(s, sources) {
  const url = new Map(sources.map((x) => [x.id, x]));
  const all = combos(s), open = all.filter((c) => !c.blockedBy.length), need = threshold(s);
  const row = (c) => `| ${c.names.join('＋')} | ${c.seats} | ${c.seats - need} | ${c.minimal ? '是' : ''} |`;
  const kind = { party_resolution: '正式決議', leader_statement: '領導人聲明' };
  const level = { never_coalition: '不同時入閣', never_support: '不入閣也不信任供給', never_any: '連容忍都不接受' };
  return [
    `# 過半組合：${s.title}`, '',
    `由 \`tools/combos.mjs\` 產生，不要手改。門檻 ${need} 席，以 ${s.as_of} 有效的拒絕關係判斷，假設全部成員都入閣。`, '',
    `- 算術上過半：**${all.length}** 種，其中最小獲勝聯盟 ${all.filter((c) => c.minimal).length} 種。`,
    `- 加上拒絕關係後剩下：**${open.length}** 種。`, '',
    '「最小獲勝」指任何一個成員離開就失去多數。', '',
    '## 沒有被擋的組合', '', '| 組合 | 席次 | 多幾席 | 最小獲勝 |', '|---|---:|---:|---|', ...open.map(row), '',
    '## 被擋的組合', '', '| 組合 | 席次 | 多幾席 | 最小獲勝 | 被誰擋 |', '|---|---:|---:|---|---|',
    ...all.filter((c) => c.blockedBy.length).map((c) => `${row(c)} ${c.blockedBy.map((r) => r.id).join('、')} |`), '',
    '## 拒絕關係與來源', '',
    ...s.refusals.flatMap((r) => [
      `### ${r.id} ${r.from.toUpperCase()} → ${r.to.toUpperCase()}`, '',
      `- ${r.summary}`, `- 種類：${kind[r.kind] ?? '過去行為'}（${r.issuer}）；程度：${level[r.level]}；起始日：${r.valid_from}`,
      `- 原文：「${r.excerpt}」（${r.locator}）`,
      `- 來源：${r.source_ids.map((i) => `[${url.get(i).publisher}，${url.get(i).published}](${url.get(i).url})`).join('；')}`,
      `- 只因為這一條而被擋的組合：${all.filter((c) => c.blockedBy.length === 1 && c.blockedBy[0] === r).map((c) => c.names.join('＋')).join('；') || '沒有'}`, '',
    ]),
  ].join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { snapshots, sources } = loadContent();
  const s = snapshots.find((x) => x.data.id === process.argv[2])?.data;
  if (!s) { console.error(`找不到快照 ${process.argv[2]}`); process.exit(1); }
  process.stdout.write(report(s, sources));
}
