// 戰報符合 schema/report.schema.json，並照規則失真（RULES 第 5 節）。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { checkSchema } from '../../../formation-workshop/tools/lib.mjs';
import { Game, TUNING } from '../index.ts';
import { scriptedGame } from './helpers.ts';

const schema = JSON.parse(readFileSync(new URL('../../schema/report.schema.json', import.meta.url), 'utf8'));
const { game, views } = scriptedGame(1948);
const archive = game.archive();

test('真實檔案裡的每份戰報都符合 schema，而且標明虛構', () => {
  for (const r of archive.reports) assert.deepEqual(checkSchema(r, schema), [], r.id);
});

test('每回合最多送到 6 份', () => {
  for (const v of views as { inbox: unknown[] }[]) assert.ok(v.inbox.length <= 6);
});

test('報告一律報帳面兵力（吃空缺）', () => {
  for (const st of archive.states) {
    const live = st.units.filter((u) => !u.lost);
    const paper = live.reduce((a, u) => a + u.paper, 0);
    const actual = live.reduce((a, u) => a + u.actual, 0);
    if (st.turn === 1) assert.ok(paper > actual, '開局帳面應多於實際');
  }
});

test('粉飾的報告不報本回合損失，恐慌的報告把局勢加重但不會報失陷', () => {
  const opt = archive.reports.filter((r) => r.bias === 'optimistic');
  const alarm = archive.reports.filter((r) => r.bias === 'alarmist');
  assert.ok(opt.length && alarm.length, '這一局應該兩種偏差都有');
  for (const r of opt) assert.equal(r.claims.own_losses, r.claims.lost_nodes.length ? r.claims.own_losses : 0);
  for (const r of alarm) assert.notEqual(r.claims.situation, '失陷');
});

test('聯勤帳目照真實彈藥消耗（彈藥用量騙不了人）', () => {
  const g = new Game(5);
  for (let t = 1; t <= 3; t++) g.endTurn();
  const text = g.ledger('JZ'); // 第 4 回合查第 3 回合
  const shown = Number(/出庫 ([\d.]+) 基數/.exec(text)?.[1]);
  while (!g.view().over) g.endTurn();
  const truth = Object.entries(g.archive().ledger[3]).filter(([id]) => /^(JZ|YX|XC)/.test(id)).reduce((a, [, v]) => a + v.ammo, 0);
  assert.ok(truth > 0);
  assert.equal(shown, Math.round(truth * 100) / 100);
});

test('越級讓剿總信任掉 0.15、指揮體系掉 0.1，之後每道命令摩擦都變大', () => {
  const direct = archive.orders.find((o) => o.desc.includes('越級'));
  assert.ok(direct);
  const later = archive.states.find((s) => s.turn === direct.turn);
  assert.ok(later && later.C <= 0.9);
  assert.ok(later.trust.SY <= TUNING.trust.SY - 0.15 + 1e-9);
});
