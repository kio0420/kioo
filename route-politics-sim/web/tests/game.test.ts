import { describe, expect, it } from 'vitest';
import { explainElection, explainReport, explainSupport } from '../../core/explain.ts';
import { offers } from '../../core/offers.ts';
import { replay } from '../../core/sim.ts';
import { nextHint, tutorialDone } from '../../core/tutorial.ts';
import { baseContent, contentB, contentOf, finished, load, map, mapB, reducer, saveOf, start, tutorial } from '../src/game.ts';

describe('網頁的遊戲狀態', () => {
  it('讀得到 80 個事件與地圖', () => {
    expect(baseContent.events.length).toBe(80);
    expect(map.towns.length).toBe(129);
    expect(map.stations.length).toBe(baseContent.scenario.stations.length);
  });

  it('同一題只能選一個選項，最多 4 個決定', () => {
    let g = start('t', 'game');
    const o = offers(g.state, baseContent);
    g = reducer(g, { type: 'toggle', group: o[0].title, decision: o[0].choices[0].decision });
    g = reducer(g, { type: 'toggle', group: o[0].title, decision: o[0].choices[1].decision });
    expect(g.chosen).toHaveLength(1);
    expect(g.chosen[0].decision).toEqual(o[0].choices[1].decision);
    for (const x of o.slice(1)) g = reducer(g, { type: 'toggle', group: x.title, decision: x.choices[0].decision });
    expect(g.chosen.length).toBeLessThanOrEqual(baseContent.params.max_decisions);
    // 再按一次就取消
    g = reducer(g, { type: 'toggle', group: o[0].title, decision: o[0].choices[1].decision });
    expect(g.chosen.some((x) => x.group === o[0].title)).toBe(false);
  });

  it('存檔只有種子與決策，讀回來和重播一樣', () => {
    let g = start('save', 'game');
    for (let t = 0; t < 10; t++) {
      const o = offers(g.state, baseContent);
      if (o.length) g = reducer(g, { type: 'toggle', group: o[0].title, decision: o[0].choices[0].decision });
      g = reducer(g, { type: 'next' });
    }
    const save = JSON.parse(JSON.stringify(saveOf(g)));
    expect(Object.keys(save).sort()).toEqual(['decisions', 'mode', 'seed']);
    expect(load(save).state).toEqual(g.state);
    expect(replay(baseContent, 'save', save.decisions, 10)).toEqual(g.state);
  });

  it('玩到最後一回合就不能再按下一季', () => {
    let g = start('end', 'game');
    while (!finished(g)) g = reducer(g, { type: 'next' });
    expect(g.state.turn).toBe(baseContent.scenario.turns);
    expect(reducer(g, { type: 'next' })).toBe(g);
  });

  it('教學照提示按，12 回合內完成', () => {
    let g = start('tut', 'tutorial');
    expect(contentOf('tutorial')).toBe(tutorial);
    while (!finished(g) && !tutorialDone(g.state)) {
      const h = nextHint(g.state, tutorial);
      if (h.decision) g = reducer(g, { type: 'toggle', group: 'hint', decision: h.decision });
      g = reducer(g, { type: 'next' });
    }
    expect(tutorialDone(g.state)).toBe(true);
  });

  it('遊戲中的算法說明不會說出真實運量與經費', () => {
    let g = start('x', 'game');
    g = reducer(g, { type: 'toggle', group: 'a', decision: { kind: 'announce', station: 'changhua' } });
    g = reducer(g, { type: 'next' });
    const pr = g.state.projects.find((p) => p.station === 'changhua')!;
    const text = JSON.stringify([explainReport(pr, baseContent), explainElection(g.state, baseContent), explainSupport(g.state, baseContent, baseContent.scenario.zones[0].id)]);
    expect(text).not.toContain(String(Math.round(pr.true_demand)));
    const cd = baseContent.scenario.candidates.find((c) => c.station === 'changhua')!;
    expect(text).not.toContain(String(cd.true_cost));
  });

  it('劇本 B：套用自己的參數、地圖有 22 個行政區和兩條線，存檔讀回來一樣', () => {
    expect(contentOf('b')).toBe(contentB);
    expect(contentB.params.dur_build).toBe(contentB.params.b_dur_build);
    expect(mapB.towns.length).toBe(22);
    expect(mapB.lines?.map((l) => l.id)).toEqual(['red', 'orange']);
    let g = start('bsave', 'b');
    for (let t = 0; t < 30; t++) {
      const o = offers(g.state, contentB);
      if (o.length) g = reducer(g, { type: 'toggle', group: o[0].title, decision: o[0].choices[0].decision });
      g = reducer(g, { type: 'next' });
    }
    const save = JSON.parse(JSON.stringify(saveOf(g)));
    expect(save.mode).toBe('b');
    expect(load(save).state).toEqual(g.state);
  });
});

