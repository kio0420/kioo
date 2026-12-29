import React, { useEffect, useMemo, useState } from "react";
import type { BundleMeta, CommanderRecord } from "../types/bundle";
import { getRegionZhLabel } from "../lib/filters.js";
import {
  formatBattleCount,
  formatForceRatio,
  formatOutcomeLabel,
  formatProbabilityPct,
  formatSignedPct,
  getDefaultAssumptions,
  recomputeCommanderWithAssumptions,
} from "../lib/model.js";
import { Silhouette } from "./Silhouette";
import { IntervalBar } from "./IntervalBar";
import { BattleScatterPlot } from "./BattleScatterPlot";
import { AssumptionSliders } from "./AssumptionSliders";

interface PersonnelCardProps {
  commander: CommanderRecord;
  meta: BundleMeta;
  onBack: () => void;
  onCompareWith: (id: string) => void;
}

export const PersonnelCard: React.FC<PersonnelCardProps> = ({
  commander,
  meta,
  onBack,
  onCompareWith,
}) => {
  const [assumptions, setAssumptions] = useState(() => getDefaultAssumptions(meta));

  useEffect(() => {
    setAssumptions(getDefaultAssumptions(meta));
  }, [commander.commander_id, meta]);

  const adjusted = useMemo(
    () => recomputeCommanderWithAssumptions(commander, meta, assumptions, "full"),
    [commander, meta, assumptions]
  );

  const sourceMap = new Map(commander.sources.map((s) => [s.source_id, s]));
  const eligibleCount = adjusted.battles.filter((b) => b.model_eligible).length;
  const underdogBattles = adjusted.battles.filter((b) => b.model_eligible && b.side_force_ratio < 1);
  const underdogWins = underdogBattles.filter((b) => b.side_score === 1).length;

  return (
    <article className="dossier-card">
      <div className="dossier-top">
        <Silhouette large label={commander.name_zh} />
        <div className="dossier-title-block">
          <h2>{commander.name_zh}</h2>
          <div className="dossier-sub">
            {commander.name_en} ・ <span className="mono">{commander.birth_year}–{commander.death_year}</span> ・{" "}
            {getRegionZhLabel(commander.region_group)}
          </div>
          <div className="stamp-row">
            <span className="stamp stamp-olive">
              有效戰役 n = {formatBattleCount(commander.effective_battles)}
            </span>
            {commander.low_sample_warning && (
              <span className="stamp stamp-amber">低樣本／倖存者偏差警示 (n &lt; 5)</span>
            )}
            {commander.post_war_fate.wrote_memoirs && (
              <span className="stamp stamp-amber">寫過回憶錄（自述偏差注意）</span>
            )}
            {commander.war_crimes_and_controversies.has_documented_record ? (
              <span className="stamp stamp-crimson">
                有罪行或重大爭議紀錄（{commander.war_crimes_and_controversies.items.length} 項）
              </span>
            ) : (
              <span className="stamp stamp-muted">查無罪行紀錄（詳見下方）</span>
            )}
          </div>
        </div>
        <div className="dossier-actions">
          <button type="button" className="btn-secondary" onClick={onBack}>
            ← 返回名錄
          </button>
          <button type="button" className="btn-secondary" onClick={() => onCompareWith(commander.commander_id)}>
            與他人比較 →
          </button>
        </div>
      </div>

      {/* Section 1: Basic archival dossier fields */}
      <div className="dossier-section">
        <h3 className="section-heading">一、人事基本資料與戰後去向</h3>
        <div className="kv-grid">
          <div className="kv-box">
            <div className="kv-label">所屬政權／軍隊</div>
            <div>{commander.allegiance.join("、")}</div>
          </div>
          <div className="kv-box">
            <div className="kv-label">CDB90 指揮層級註記</div>
            <div>{commander.command_level_note}</div>
          </div>
          <div className="kv-box">
            <div className="kv-label">軍事教育</div>
            <div>{commander.military_education.summary}</div>
          </div>
          <div className="kv-box">
            <div className="kv-label">戰後去向（{commander.post_war_fate.categories.join("／")}）</div>
            <div>{commander.post_war_fate.summary}</div>
            {commander.post_war_fate.wrote_memoirs && commander.post_war_fate.memoir_note && (
              <div style={{ marginTop: 6, color: "#915d11", fontSize: "0.83rem" }}>
                <strong>回憶錄標示：</strong>
                {commander.post_war_fate.memoir_note}
              </div>
            )}
          </div>
        </div>

        <div style={{ marginTop: 12 }}>
          <div className="kv-label">主要職務歷程</div>
          <ul style={{ margin: "4px 0 0", paddingLeft: 18, fontSize: "0.88rem" }}>
            {commander.positions.map((p, i) => (
              <li key={i}>
                <strong>{p.title}</strong>（<span className="mono">{p.period}</span>）
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Section 2: Statistical Interval + Live Assumption Sliders */}
      <div className="dossier-section">
        <h3 className="section-heading">二、超出期望表現、95% 不確定範圍與假設滑桿</h3>
        <div className="scatter-wrap">
          <div>
            <p style={{ margin: "0 0 10px", fontSize: "0.88rem", color: "#525951" }}>
              以 Empirical Bayes 縮減參數 <span className="mono">k = {assumptions.shrinkageK.toFixed(2)}</span> 向全體平均（0%）拉回。
              原始平均 <span className="mono">{formatSignedPct(adjusted.raw_mean)}</span> → 修正後{" "}
              <strong className="mono">{formatSignedPct(adjusted.shrunk_mean)}</strong>，95% 不確定範圍為{" "}
              <strong className="mono">
                [{formatSignedPct(adjusted.ci_low)}, {formatSignedPct(adjusted.ci_high)}]
              </strong>
              。
              {adjusted.ci_low <= 0 && adjusted.ci_high >= 0
                ? "（橫線跨過 0%，資料不足以認定其顯著高於或低於一般基準。）"
                : adjusted.ci_low > 0
                  ? "（整條橫線大於 0%，但與其他橫線重疊者仍不可排高低。）"
                  : "（整條橫線低於 0%。）"}
            </p>

            <IntervalBar
              rows={[
                {
                  id: adjusted.commander_id,
                  label: adjusted.name_zh,
                  n: adjusted.effective_battles,
                  shrunk: adjusted.shrunk_mean,
                  ciLow: adjusted.ci_low,
                  ciHigh: adjusted.ci_high,
                },
              ]}
            />

            <div className="bias-footer">
              依據 {eligibleCount} 場（有效權重 n = {formatBattleCount(adjusted.effective_battles)}）戰役，其中兵力劣勢戰役{" "}
              {underdogBattles.length} 場（勝 {underdogWins} 場）；資料偏重 {meta.dataset_summary.western_theater_pct}% 歐美戰區、
              {meta.dataset_summary.ww1_ww2_pct}% 一二戰。
            </div>
          </div>

          <AssumptionSliders
            value={assumptions}
            defaultK={meta.shrinkage.k}
            onChange={setAssumptions}
            onReset={() => setAssumptions(getDefaultAssumptions(meta))}
          />
        </div>
      </div>

      {/* Section 3: Battle Scatter Plot + Table */}
      <div className="dossier-section">
        <h3 className="section-heading">三、戰役點圖（橫軸兵力比 × 縱軸結果）</h3>
        <BattleScatterPlot battles={adjusted.battles} />

        <div className="battle-table-wrap">
          <table className="battle-table">
            <thead>
              <tr>
                <th>年份</th>
                <th>戰役</th>
                <th>攻／守</th>
                <th>本方兵力比</th>
                <th>實際結果</th>
                <th>期望勝率</th>
                <th>權重</th>
              </tr>
            </thead>
            <tbody>
              {adjusted.battles.map((b) => (
                <tr key={`${b.isqno}-${b.role}`}>
                  <td className="mono">{b.year}</td>
                  <td>
                    {b.name}
                    {!b.model_eligible && <span className="stamp stamp-muted" style={{ marginLeft: 6 }}>未入模</span>}
                  </td>
                  <td>{b.role === "attacker" ? "攻方" : "守方"}</td>
                  <td className="mono">{formatForceRatio(b.side_force_ratio)}</td>
                  <td>{formatOutcomeLabel(b.side_score)}</td>
                  <td className="mono">{b.expected_score !== null ? formatProbabilityPct(b.expected_score) : "—"}</td>
                  <td className="mono">
                    {b.battle_weight.toFixed(2)}
                    {b.is_joint_command ? ` (共${b.co_commander_count})` : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Section 4: War Crimes & Controversies — Equally prominent, NEVER collapsed */}
      <div className="war-crimes-box">
        <h3>四、戰爭罪行或重大爭議（與戰績同等顯眼呈現）</h3>
        {commander.war_crimes_and_controversies.severity_basis && (
          <div style={{ fontSize: "0.82rem", color: "#5c1b14", marginBottom: 6 }}>
            <strong>依據性質：</strong>
            {commander.war_crimes_and_controversies.severity_basis}
          </div>
        )}
        <p style={{ margin: "0 0 8px", fontSize: "0.92rem" }}>
          {commander.war_crimes_and_controversies.summary}
        </p>

        {commander.war_crimes_and_controversies.items.map((item, idx) => {
          const src = item.source_id ? sourceMap.get(item.source_id) : undefined;
          return (
            <div className="crime-item" key={idx}>
              <div className="crime-event">{item.event}</div>
              <div>{item.detail}</div>
              <div className="crime-basis">
                依據：{item.basis ?? "史料紀錄"}
                {src && (
                  <>
                    {" "}
                    ｜來源：
                    <a href={src.url} target="_blank" rel="noreferrer">
                      [{src.source_id}] {src.title}
                    </a>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Section 5: Contradictions & Sources */}
      {commander.contradictions.length > 0 && (
        <div className="dossier-section">
          <h3 className="section-heading">五、史料矛盾與記載分歧（保留分歧，不取平均）</h3>
          <ul style={{ margin: "4px 0 0", paddingLeft: 18, fontSize: "0.87rem" }}>
            {commander.contradictions.map((c, idx) => (
              <li key={idx} style={{ marginBottom: 6 }}>
                <strong>{c.topic}：</strong>
                {c.details}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="dossier-section">
        <h3 className="section-heading">參考來源清單（{commander.sources.length} 筆）</h3>
        <ul className="source-list">
          {commander.sources.map((s) => (
            <li key={s.source_id}>
              <span className="mono">[{s.source_id}]</span>{" "}
              <a href={s.url} target="_blank" rel="noreferrer">
                {s.title}
              </a>
              {s.location ? ` — ${s.location}` : ""}
              {s.accessed_date ? `（查閱日期：${s.accessed_date}）` : ""}
            </li>
          ))}
        </ul>
      </div>
    </article>
  );
};
