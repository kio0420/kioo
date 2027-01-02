// 路線政治模擬器網頁版：時間列、規劃桌（地圖＋決定卡）、會議室、報告櫃、紀錄、結算。
import { useEffect, useReducer, useRef, useState } from 'react';
import { explainElection } from '../../core/explain.ts';
import { offers } from '../../core/offers.ts';
import { electionOf, isElection, quarterLabel } from '../../core/sim.ts';
import { GOALS, nextHint, tutorialDone } from '../../core/tutorial.ts';
import { Explain } from './Explain.tsx';
import { contentOf, finished, isChosen, load, mapOf, reducer, saveOf, start, type Mode, type Save } from './game.ts';
import { MapView } from './MapView.tsx';
import { Log, Meeting, OfferCards, Reports, StationCard } from './Panels.tsx';
import { Settlement } from './Settlement.tsx';

const KEY = 'route-politics-sim:save';
type Tab = 'desk' | 'meeting' | 'reports' | 'log';
const TABS: [Tab, string][] = [['desk', '規劃桌'], ['meeting', '會議室'], ['reports', '報告櫃'], ['log', '紀錄']];

function initial() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return load(JSON.parse(raw) as Save);
  } catch { /* 壞掉的存檔就開新局 */ }
  return start('kioo', 'tutorial');
}

export function App() {
  const [g, dispatch] = useReducer(reducer, undefined, initial);
  const [tab, setTab] = useState<Tab>('desk');
  const [selected, setSelected] = useState<string | null>(null);
  const [seed, setSeed] = useState(g.seed);
  const fileRef = useRef<HTMLInputElement>(null);
  const c = contentOf(g.mode);
  const s = g.state;
  const done = finished(g) || (g.mode === 'tutorial' && tutorialDone(s));

  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(saveOf(g))); }, [g]);

  const list = offers(s, c);
  const hint = g.mode === 'tutorial' ? nextHint(s, c) : null;
  const next = s.turn + 1;
  const toElection = [...Array(c.scenario.election_every).keys()].map((k) => k + 1).find((k) => isElection(c, s.turn + k));
  const full = g.chosen.length >= c.params.max_decisions;
  const newGame = (mode: Mode) => { dispatch({ type: 'start', seed: seed.trim() || 'kioo', mode }); setSelected(null); setTab('desk'); };

  const download = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(saveOf(g))], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `路線政治模擬器-${g.seed}-第${s.turn}回合.json`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const upload = async (f: File | undefined) => {
    if (!f) return;
    try { dispatch({ type: 'load', save: JSON.parse(await f.text()) as Save }); } catch { alert('這不是路線政治模擬器的存檔'); }
  };

  return (
    <div className="app">
      <header className="top">
        <h1>路線政治模擬器</h1>
        <p className="sub">{g.mode === 'tutorial' ? '教學：只有彰化一站，12 回合' : `劇本 ${g.mode === 'b' ? 'B' : 'A'}：${c.scenario.title}`}</p>
        <div className="top-actions">
          <label>種子 <input value={seed} onChange={(e) => setSeed(e.target.value)} size={8} /></label>
          <button type="button" className="pill subtle" onClick={() => newGame('game')}>開新局（劇本 A）</button>
          <button type="button" className="pill subtle" onClick={() => newGame('b')}>開新局（劇本 B）</button>
          <button type="button" className="pill subtle" onClick={() => newGame('tutorial')}>教學</button>
          <button type="button" className="pill subtle" onClick={download}>匯出存檔</button>
          <button type="button" className="pill subtle" onClick={() => fileRef.current?.click()}>匯入存檔</button>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => upload(e.target.files?.[0])} />
        </div>
      </header>

      <div className="timeline" role="region" aria-label="時間列">
        <div><span className="k">回合</span><b>{Math.min(next, c.scenario.turns)} / {c.scenario.turns}</b> <span className="muted">{quarterLabel(c, Math.min(next, c.scenario.turns))}</span></div>
        <div><span className="k">預算</span><b>{s.budget.toFixed(1)} 億</b></div>
        <div><span className="k">信任</span><b>{s.trust.toFixed(0)}</b></div>
        <div><span className="k">選舉</span><b>{toElection === 1 ? '本季' : toElection ? `${toElection} 季後` : '—'}</b></div>
        <div className="poll"><Explain e={explainElection(s, c)}>民調：連任 {(electionOf(s, c).p_win * 100).toFixed(0)}%</Explain></div>
        <div className="phases">
          {s.projects.map((p) => (
            <span key={p.station} className={`phase ${p.phase}`}>{c.scenario.stations.find((x) => x.id === p.station)!.name}</span>
          ))}
        </div>
        <button type="button" className="pill primary next" disabled={done} onClick={() => dispatch({ type: 'next' })}>
          下一季{g.chosen.length ? `（送出 ${g.chosen.length} 個決定）` : ''}
        </button>
      </div>

      {hint && !done && (
        <div className="hint-bar" role="status">
          <p>{hint.text}</p>
          {hint.decision && !isChosen(g, hint.decision) && (
            <button type="button" className="pill primary" onClick={() => {
              const o = list.find((x) => x.choices.some((ch) => JSON.stringify(ch.decision) === JSON.stringify(hint.decision)));
              dispatch({ type: 'toggle', group: o?.title ?? 'hint', decision: hint.decision! });
            }}>照這樣選</button>
          )}
          <ol className="goals">{GOALS.map((x) => <li key={x.id} className={x.done(s) ? 'done' : ''}>{x.text}</li>)}</ol>
        </div>
      )}

      {done ? (
        <main className="end">
          {g.mode === 'tutorial' && tutorialDone(s) && <p className="done-note">教學完成！按上面的「開新局（劇本 A）」玩完整的三站劇本。</p>}
          <Settlement s={s} c={c} />
        </main>
      ) : (
        <main className="layout">
          <nav className="tabs" aria-label="畫面">
            {TABS.map(([id, label]) => (
              <button key={id} type="button" className={`tab${tab === id ? ' on' : ''}`} aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>
            ))}
          </nav>
          <div className="panel">
            {tab === 'desk' && (
              <>
                <h2>這一季要決定的事 <span className="muted">（最多 {c.params.max_decisions} 個，已選 {g.chosen.length}）</span></h2>
                <OfferCards offers={list} isChosen={(d) => isChosen(g, d)} onToggle={(group, decision) => dispatch({ type: 'toggle', group, decision })} hint={hint?.decision ?? null} full={full} />
                {selected && <StationCard s={s} c={c} station={selected} />}
              </>
            )}
            {tab === 'meeting' && <Meeting s={s} c={c} />}
            {tab === 'reports' && <Reports s={s} c={c} />}
            {tab === 'log' && <Log s={s} c={c} />}
          </div>
          <div className="mapbox">
            <MapView s={s} c={c} data={mapOf(g.mode)} selected={selected} onSelect={(st) => { setSelected(st); setTab('desk'); }} />
            <p className="legend muted">{c.scenario.kind === 'metro'
              ? '點路線看詳情。行政區越深代表支持度越高，斜線是支持度偏低。路線畫成經過沿線各區中心的折線，不是真實路線；虛線是規劃中，實線是施工或營運。'
              : '點候選站看詳情。鄉鎮越深代表支持度越高，斜線是支持度偏低。站點位置畫在所在鄉鎮中心。'}</p>
          </div>
        </main>
      )}
      <footer className="muted">
        結果由公式、規則與固定種子的亂數決定，沒有 AI。不代表真實建設的結果。鄉鎮界線源自內政部國土測繪中心（政府資料開放授權條款第 1 版）。
      </footer>
    </div>
  );
}
