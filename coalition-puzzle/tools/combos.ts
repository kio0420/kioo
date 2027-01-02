#!/usr/bin/env node
// 列出一個快照的所有過半組合，並標出被哪條拒絕關係擋住。判定在 core/（docs/RULES.md 第 7 節）。
// 用法：node coalition-puzzle/tools/combos.ts de-2025 > coalition-puzzle/docs/COMBOS-DE-2025.md
import { fileURLToPath } from 'node:url';
import { combos, evaluate, pieces } from '../core/index.ts';
import type { Combo, Refusal, Snapshot, Source } from '../core/types.ts';
import { loadContent } from './validate.mjs';

export function report(s: Snapshot, sources: Source[]): string {
  const url = new Map(sources.map((x) => [x.id, x]));
  const abbr = new Map(pieces(s).map((p) => [p.id, p.abbr]));
  const all = combos(s), open = all.filter((c) => c.result.allowed), need = evaluate(s, {}).threshold;
  const names = (c: Combo) => c.ids.map((i) => abbr.get(i)).join('＋');
  const row = (c: Combo) => `| ${names(c)} | ${c.result.support} | ${c.result.margin} | ${c.result.minimal ? '是' : ''} |`;
  const blockedBy = (c: Combo) => c.result.blocking.map((x) => x.refusal);
  const kind: Record<Refusal['kind'], string> = { party_resolution: '正式決議', leader_statement: '領導人聲明', past_behavior: '過去行為' };
  const level: Record<Refusal['level'], string> = { never_coalition: '不同時入閣', never_support: '不入閣也不信任供給', never_any: '連容忍都不接受' };
  return [
    `# 過半組合：${s.title}`, '',
    `由 \`tools/combos.ts\` 產生，不要手改。門檻 ${need} 席，以 ${s.as_of} 有效的拒絕關係判斷，假設全部成員都入閣。`, '',
    `- 算術上過半：**${all.length}** 種，其中最小獲勝聯盟 ${all.filter((c) => c.result.minimal).length} 種。`,
    `- 加上拒絕關係後剩下：**${open.length}** 種。`, '',
    '「最小獲勝」指任何一個成員離開就失去多數。', '',
    '## 沒有被擋的組合', '', '| 組合 | 席次 | 多幾席 | 最小獲勝 |', '|---|---:|---:|---|', ...open.map(row), '',
    '## 被擋的組合', '', '| 組合 | 席次 | 多幾席 | 最小獲勝 | 被誰擋 |', '|---|---:|---:|---|---|',
    ...all.filter((c) => !c.result.allowed).map((c) => `${row(c)} ${blockedBy(c).map((r) => r.id).join('、')} |`), '',
    '## 拒絕關係與來源', '',
    ...s.refusals.flatMap((r) => [
      `### ${r.id} ${r.from.toUpperCase()} → ${r.to.toUpperCase()}`, '',
      `- ${r.summary}`, `- 種類：${kind[r.kind]}（${r.issuer}）；程度：${level[r.level]}；起始日：${r.valid_from}`,
      `- 原文：「${r.excerpt}」（${r.locator}）`,
      `- 來源：${r.source_ids.map((i) => `[${url.get(i)!.publisher}，${url.get(i)!.published}](${url.get(i)!.url})`).join('；')}`,
      `- 只因為這一條而被擋的組合：${all.filter((c) => blockedBy(c).length === 1 && blockedBy(c)[0] === r).map(names).join('；') || '沒有'}`, '',
    ]),
  ].join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { snapshots, sources } = loadContent();
  const s = snapshots.find((x) => x.data.id === process.argv[2])?.data;
  if (!s) { console.error(`找不到快照 ${process.argv[2]}`); process.exit(1); }
  process.stdout.write(report(s, sources));
}
