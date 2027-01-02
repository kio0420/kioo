// 沒有瀏覽器也能確認每個畫面都畫得出來（伺服器端渲染）。
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { offers } from '../../core/offers.ts';
import { App } from '../src/App.tsx';
import { baseContent, contentB, finished, map, mapB, reducer, start, type Mode } from '../src/game.ts';
import { MapView } from '../src/MapView.tsx';
import { Log, Meeting, OfferCards, Reports, StationCard } from '../src/Panels.tsx';
import { Settlement } from '../src/Settlement.tsx';

const played = (mode: Mode = 'game') => {
  const c = mode === 'b' ? contentB : baseContent;
  let g = start('r', mode);
  while (!finished(g)) {
    for (const o of offers(g.state, c)) g = reducer(g, { type: 'toggle', group: o.title, decision: o.choices[0].decision });
    g = reducer(g, { type: 'next' });
  }
  return g;
};

describe('畫面', () => {
  it('首頁是教學，看得到時間列與提示', () => {
    const html = renderToString(<App />);
    expect(html).toContain('時間列');
    expect(html).toContain('宣布設站');
    expect(html).toContain('下一季');
  });

  it('規劃桌、會議室、報告櫃、紀錄、地圖都畫得出來', () => {
    let g = start('p', 'game');
    g = reducer(g, { type: 'toggle', group: 'a', decision: { kind: 'announce', station: 'changhua' } });
    g = reducer(g, { type: 'next' });
    const s = g.state, c = baseContent;
    const html = renderToString(<>
      <OfferCards offers={offers(s, c)} isChosen={() => false} onToggle={() => {}} hint={null} full={false} />
      <StationCard s={s} c={c} station="changhua" />
      <Meeting s={s} c={c} /><Reports s={s} c={c} /><Log s={s} c={c} />
      <MapView s={s} c={c} data={map} selected="changhua" onSelect={() => {}} />
    </>);
    expect(html).toContain('彰化站');
    expect(html).toContain('算法');
    expect(html).toContain('環保團體');
    expect((html.match(/<path/g) ?? []).length).toBeGreaterThanOrEqual(129);
  });

  it('結算有四面成績單與真實對照', () => {
    const g = played();
    const html = renderToString(<Settlement s={g.state} c={baseContent} />);
    for (const t of ['運輸', '財務', '公平', '政治存活', '誰受益', '和真實歷史並排']) expect(html).toContain(t);
    expect(html).toContain('2015Q4 通車');
  });

  it('劇本 B：地圖畫出兩條路線，點得到；決定卡有構造與 BOT', () => {
    let g = start('pb', 'b');
    g = reducer(g, { type: 'toggle', group: 'a', decision: { kind: 'announce', station: 'red' } });
    g = reducer(g, { type: 'next' });
    const html = renderToString(<>
      <MapView s={g.state} c={contentB} data={mapB} selected="red" onSelect={() => {}} />
      <OfferCards offers={offers(g.state, contentB)} isChosen={() => false} onToggle={() => {}} hint={null} full={false} />
      <StationCard s={g.state} c={contentB} station="red" />
    </>);
    expect(html).toContain('aria-label="紅線（候選）"');
    expect(html).toContain('aria-label="橘線（候選）"');
    expect((html.match(/<polyline/g) ?? []).length).toBe(4);
    expect(html).toContain('構造');
    expect(html).toContain('BOT');
    expect(html).not.toContain('紅線站');
  });

  it('劇本 B 的結算有施工期的代價、顧問預估和真實對照', () => {
    const g = played('b');
    const html = renderToString(<Settlement s={g.state} c={contentB} />);
    for (const t of ['運輸', '財務', '公平', '政治存活', '施工期間', '顧問當年預估', '2008Q1']) expect(html).toContain(t);
    expect(html).not.toMatch(/NaN|undefined|Infinity/);
  });
});

