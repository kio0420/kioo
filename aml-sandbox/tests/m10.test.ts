// M10 情境圖鑑：每種手法和干擾案例都有內容、示意圖畫得出來、docs/ 是最新的、圖鑑頁畫得出來。

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { atlas, atlasMarkdown, diagramSvg, rulesFor, rulesMarkdown } from '../core/atlas.ts';
import { IMPLEMENTED_DECOYS, IMPLEMENTED_SCENARIOS } from '../core/config.ts';
import type { RuleSet } from '../core/rules.ts';
import { atlasEntryView, atlasView } from '../web/atlas-view.ts';
import { buildModel } from '../web/model.ts';
import { parseRoute } from '../web/state.ts';
import { compute } from '../web/worker.ts';

const RULES = JSON.parse(readFileSync(new URL('../rules/default.json', import.meta.url), 'utf8')) as RuleSet;
const docs = (f: string) => readFileSync(new URL(`../docs/${f}`, import.meta.url), 'utf8');

test('圖鑑涵蓋每一種注入的手法和干擾案例，每種手法都有對應的規則', () => {
  const ids = atlas().map((e) => e.id);
  assert.deepEqual(ids.filter((x) => x.startsWith('S')), IMPLEMENTED_SCENARIOS);
  assert.deepEqual(ids.filter((x) => x.startsWith('D')), IMPLEMENTED_DECOYS);
  for (const e of atlas()) {
    assert.ok(e.summary.length > 10 && e.signs.length >= 1 && e.sandbox, `${e.id} 內容不完整`);
    const nodes = new Set(e.diagram.cols.flat().map((b) => b.id));
    for (const [a, b] of e.diagram.edges) assert.ok(nodes.has(a) && nodes.has(b), `${e.id} 的線連到不存在的方塊`);
    if (e.kind === 'scenario') assert.ok(rulesFor(RULES, e.id).length >= 1, `${e.id} 沒有對應的規則`);
    else assert.ok(e.tell && e.mimics!.length >= 1);
    const svg = diagramSvg(e.diagram, `${e.id} ${e.name}`, true);
    assert.equal((svg.match(/<rect x=/g) ?? []).length, nodes.size);
    assert.ok(svg.includes(`marker id="ah-${e.id}"`));
  }
});

test('docs/ 是最新的（改了圖鑑或規則檔要重跑 aml atlas）', () => {
  assert.equal(docs('scenarios.md'), atlasMarkdown(RULES));
  assert.equal(docs('rules.md'), rulesMarkdown(RULES));
  for (const e of atlas()) assert.equal(docs(`img/${e.id}.svg`), diagramSvg(e.diagram, `${e.id} ${e.name}`, true) + '\n');
  assert.ok(docs('rules.md').includes('| R24 | 收入不符 |'));
});

test('圖鑑頁：沒有世界也畫得出來；有世界時列出這個世界的例子', () => {
  assert.deepEqual(parseRoute('#/atlas/S06'), { page: 'atlas', id: 'S06', query: {} });
  const empty = atlasView(RULES, null).html;
  assert.equal((empty.match(/class="atlas-card/g) ?? []).length, atlas().length);
  assert.ok(empty.includes('規則與態樣對照'));
  assert.ok(atlasEntryView(RULES, null, 'S01')!.html.includes('還沒有建立世界'));
  assert.equal(atlasEntryView(RULES, null, 'S99'), null);
  const c = compute({ preset: 'tiny', seed: 42, instances: 8 });
  const m = buildModel(c, Object.fromEntries(RULES.rules.map((r) => [r.id, r.name])));
  const sc = c.truth.instances[0].scenario;
  const page = atlasEntryView(RULES, m, sc)!.html;
  assert.ok(page.includes(`#/instance/${c.truth.instances[0].instance_id}?v=sankey`));
  assert.ok(atlasEntryView(RULES, m, 'D02')!.html.includes('怎麼分辨'));
});
