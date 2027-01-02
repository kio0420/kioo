// 結算：四面成績單、誰受益誰付出、真實對照（規格 4.5、4.6）。每個數字都能點開看算法。
import { explainFairness, explainSelfLiquidation, explainThroughLoss, explainTimeGain } from '../../core/explain.ts';
import { stationAlone } from '../../core/finance.ts';
import { modelEntries, REAL_STATIONS } from '../../core/real.ts';
import { quarterLabel } from '../../core/sim.ts';
import { scorecard } from '../../core/score.ts';
import type { Content, State } from '../../core/types.ts';
import { Explain } from './Explain.tsx';
import { figure } from './game.ts';

const nameOf = (c: Content, st: string) => c.scenario.stations.find((s) => s.id === st)?.name ?? st;

export function Settlement({ s, c }: { s: State; c: Content }) {
  const sc = scorecard(s, c);
  const exact = c.params.exact_ridership === 1;
  const real = modelEntries(c, '2016');
  const open = Object.keys(sc.transport.entries);
  return (
    <div className="settlement">
      <h2>結算（不給總分）</h2>
      <div className="faces">
        <section className="card">
          <h3>運輸</h3>
          <p>{sc.transport.new_hsr_riders > 0 ? '高鐵旅客增加了' : '高鐵旅客沒有增加'}{exact ? `：每日 ${Math.round(sc.transport.new_hsr_riders)} 人次` : '（模型誤差大，只顯示方向）'}</p>
          <Explain e={explainTimeGain(c)}>劇本地區省下 {Math.round(sc.transport.local_gain_hours).toLocaleString()} 人時/日</Explain>
          <Explain e={explainThroughLoss(c, open)}>過路旅客多花 {Math.round(sc.transport.through_loss_hours).toLocaleString()} 人時/日</Explain>
          <p>淨 {Math.round(sc.transport.net_hours).toLocaleString()} 人時/日</p>
        </section>
        <section className="card">
          <h3>財務</h3>
          <p>總支出 {sc.finance.spent.toFixed(1)} 億，預算餘額 {sc.finance.balance.toFixed(1)} 億</p>
          {sc.finance.stations.map((x) => (
            <Explain key={x.station} e={explainSelfLiquidation(c, x.station, stationAlone(c, x.station).new_riders, x.true_sl)}>
              {nameOf(c, x.station)}站：報告自償率 {(x.reported_sl * 100).toFixed(0)}%，實際約 {(x.true_sl * 100).toFixed(0)}%
            </Explain>
          ))}
        </section>
        <section className="card">
          <h3>公平</h3>
          <Explain e={explainFairness()}>到最近高鐵站平均 {sc.fairness.mean_access.toFixed(0)} 分鐘；最遠是{sc.fairness.worst_zone} {sc.fairness.worst_access} 分鐘</Explain>
        </section>
        <section className="card">
          <h3>政治存活</h3>
          <p>{sc.politics.held} 次選舉連任 {sc.politics.won} 次；被下一任改案 {sc.politics.successor_changes} 次；最後信任 {sc.politics.trust.toFixed(0)}</p>
        </section>
      </div>
      <section className="card">
        <h3>誰受益、誰付出代價</h3>
        <ul>{sc.ledger.map((l) => <li key={l.who}><b>{l.who}</b>：{l.gain}</li>)}</ul>
        {!sc.ledger.length && <p>沒有明顯的受益者或付出者。</p>}
      </section>
      <section className="card">
        <h3>和真實歷史並排</h3>
        <table>
          <thead><tr><th></th><th>你</th><th>真實</th></tr></thead>
          <tbody>
            {REAL_STATIONS.map((st) => {
              const pr = s.projects.find((x) => x.station === st);
              return (
                <tr key={st}>
                  <th>{nameOf(c, st)}站</th>
                  <td>{pr?.phase === 'open' ? `${quarterLabel(c, pr.open_turn!)} 通車` : pr?.phase === 'cancelled' ? '不設' : '沒有完成'}</td>
                  <td>2015Q4 通車</td>
                </tr>
              );
            })}
            <tr><th>經費</th><td>{sc.finance.spent.toFixed(1)} 億</td><td>三站站體約 {((figure('F-215') ?? 0) + (figure('F-217') ?? 0) + (figure('F-218') ?? 0)).toFixed(1)} 億（F-215、F-217、F-218）</td></tr>
          </tbody>
        </table>
        <h4>模型照真實方案算的，和真的差多少</h4>
        <table>
          <thead><tr><th>2016 年日均進站</th><th>模型</th><th>真實</th><th>誤差</th></tr></thead>
          <tbody>
            {REAL_STATIONS.map((st) => {
              const a = figure(c.scenario.real.entries[st]['2016']) ?? 0;
              const m = real[st];
              return <tr key={st}><th>{nameOf(c, st)}站</th><td>{Math.round(m).toLocaleString()}</td><td>{a.toLocaleString()}</td><td>{m >= a ? '+' : '−'}{Math.abs(Math.round(((m - a) / a) * 100))}%</td></tr>;
            })}
          </tbody>
        </table>
        <p className="muted">誤差公開在 docs/CALIBRATION.md。真實的決定也受當時資訊限制，不是標準答案。</p>
      </section>
    </div>
  );
}
