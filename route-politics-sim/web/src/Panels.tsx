// 規劃桌的決定卡、會議室、報告櫃、紀錄（規格第 6 節）。
import { explainReport, explainStall, explainSupport } from '../../core/explain.ts';
import type { Offer } from '../../core/offers.ts';
import { FORM_NAME, phaseName, quarterLabel, su } from '../../core/sim.ts';
import type { Content, Decision, GroupKind, State } from '../../core/types.ts';
import { Explain } from './Explain.tsx';

const nameOf = (c: Content, st: string) => c.scenario.stations.find((s) => s.id === st)?.name ?? st;
const same = (a: Decision | null, b: Decision) => a !== null && JSON.stringify(a) === JSON.stringify(b);

export function OfferCards({ offers, isChosen, onToggle, hint, full }: {
  offers: Offer[]; isChosen: (d: Decision) => boolean; onToggle: (group: string, d: Decision) => void; hint: Decision | null; full: boolean;
}) {
  if (!offers.length) return <p className="muted">這一季沒有要你決定的事，按「下一季」。</p>;
  return (
    <div className="cards">
      {offers.map((o) => (
        <section key={o.title} className="card">
          <h3>{o.title}</h3>
          <div className="choices">
            {o.choices.map((ch) => {
              const on = isChosen(ch.decision);
              return (
                <button
                  key={ch.label}
                  type="button"
                  className={`pill${on ? ' on' : ''}${same(hint, ch.decision) ? ' hint' : ''}`}
                  aria-pressed={on}
                  disabled={!on && full}
                  onClick={() => onToggle(o.title, ch.decision)}
                >
                  {ch.label}
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

export function StationCard({ s, c, station }: { s: State; c: Content; station: string }) {
  const pr = s.projects.find((x) => x.station === station)!;
  const active = ['plan', 'eia', 'approve', 'acquire', 'build', 'trial'].includes(pr.phase);
  return (
    <section className="card station-card">
      <h3>{nameOf(c, station)}{su(c)}：{phaseName(pr.phase)}{pr.returned ? '（被財政機關退回）' : ''}</h3>
      {c.scenario.kind === 'metro' && <p>構造：{FORM_NAME[pr.form ?? 'mixed']}；{pr.bot ? 'BOT' : '政府自辦'}</p>}
      {active && <p>這個階段還要約 {pr.phase_left} 季；已延宕 {pr.delays} 季。</p>}
      {active && <Explain e={explainStall(s, c, pr)}>卡住的機率</Explain>}
      {pr.announced_turn !== null ? (
        <Explain e={explainReport(pr, c)}>
          顧問報告：成熟後每日 {Math.round(pr.reported_demand).toLocaleString()} 人{c.scenario.kind === 'metro' ? '搭乘、建設經費' : '進站、站體'} {pr.reported_cost.toFixed(1)} 億、自償率 {(pr.reported_sl * 100).toFixed(0)}%
        </Explain>
      ) : (
        <p className="muted">還沒宣布，宣布{c.scenario.kind === 'metro' ? '要蓋' : '設站'}後顧問才會交報告。</p>
      )}
      {pr.promise !== null && <p>承諾：{quarterLabel(c, pr.promise)} 前動工{pr.promise_done ? '（已結案）' : ''}</p>}
      <p>已花 {pr.spent.toFixed(1)} 億{pr.k !== null ? `；徵收補償 ${pr.k} 倍` : ''}</p>
    </section>
  );
}

const CARES: Record<GroupKind, [string, string]> = {
  mayor: ['站設在自己轄區', '配合款、公開施壓'],
  rep: ['選區曝光', '刪預算、換條件'],
  landowner: ['站區土地增值', '遊說、炒作'],
  expropriated: ['補償與居住權', '抗爭、訴訟'],
  env: ['生態與地質', '讓環評延長'],
  finance: ['自償率與負債', '退回計畫'],
  commuter: ['時間與票價', '選票'],
};

export function Meeting({ s, c }: { s: State; c: Content }) {
  return (
    <div className="cards">
      <p className="muted">立場從 −100（強烈反對你的方案）到 +100（支持）。低於 0 就可能採取行動，越低越常發生。</p>
      {c.scenario.groups.map((g) => {
        const v = s.stance[g.id];
        return (
          <section key={g.id} className="card group">
            <h3>{g.name}</h3>
            <div className="stance" role="meter" aria-valuemin={-100} aria-valuemax={100} aria-valuenow={Math.round(v)} aria-label={`${g.name}立場`}>
              <span style={{ left: `${(v + 100) / 2}%` }} />
            </div>
            <p>立場 {Math.round(v)}｜影響力 {g.influence}</p>
            <p className="muted">在意：{CARES[g.kind][0]}｜能做：{CARES[g.kind][1]}</p>
          </section>
        );
      })}
    </div>
  );
}

export function Reports({ s, c }: { s: State; c: Content }) {
  const zones = [...c.scenario.zones, ...c.scenario.voters];
  return (
    <div className="cards">
      <section className="card">
        <h3>各地支持度</h3>
        {zones.map((z) => (
          <Explain key={z.id} e={explainSupport(s, c, z.id)}>{z.name} {s.support[z.id].toFixed(0)}</Explain>
        ))}
      </section>
      {s.projects.filter((p) => p.announced_turn !== null).map((pr) => (
        <section key={pr.station} className="card">
          <h3>{nameOf(c, pr.station)}{su(c)}的報告</h3>
          <Explain e={explainReport(pr, c)}>
            {pr.consulted_twice ? '兩家顧問之後' : '第一家顧問'}：每日 {Math.round(pr.reported_demand).toLocaleString()} 人、{pr.reported_cost.toFixed(1)} 億、自償率 {(pr.reported_sl * 100).toFixed(0)}%
          </Explain>
        </section>
      ))}
      <section className="card">
        <h3>審計備註</h3>
        {c.scenario.kind === 'metro'
          ? <p>這個模型只用 2010 年校準，拿 2011、2019 年檢驗，平均誤差約 10%，橘線偏高、紅線偏低。詳見 docs/CALIBRATION-B.md。</p>
          : <p>這個模型照真實方案重跑，2017 年以後的運量平均誤差約 50%，所以結算只顯示多或少。詳見 docs/CALIBRATION.md。</p>}
      </section>
    </div>
  );
}

export function Log({ s, c }: { s: State; c: Content }) {
  const lines = [...s.log].reverse();
  return (
    <ol className="log">
      {lines.map((l, i) => (
        <li key={i}><span className="when">{quarterLabel(c, l.turn)}</span>{l.text}</li>
      ))}
    </ol>
  );
}
