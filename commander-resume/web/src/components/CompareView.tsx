import React, { useMemo, useState } from "react";
import type { BundleMeta, CommanderRecord } from "../types/bundle";
import { evaluateComparisonGuardrails } from "../lib/comparison.js";
import { getRegionZhLabel } from "../lib/filters.js";
import {
  formatBattleCount,
  formatSignedPct,
  getDefaultAssumptions,
  recomputeCommanderWithAssumptions,
} from "../lib/model.js";
import { IntervalBar } from "./IntervalBar";
import { AssumptionSliders } from "./AssumptionSliders";

interface CompareViewProps {
  commanders: CommanderRecord[];
  meta: BundleMeta;
  initialA?: string;
  initialB?: string;
  onSelectCommander: (id: string) => void;
}

export const CompareView: React.FC<CompareViewProps> = ({
  commanders,
  meta,
  initialA = "Q517",
  initialB = "Q33550",
  onSelectCommander,
}) => {
  const [idA, setIdA] = useState(initialA);
  const [idB, setIdB] = useState(initialB);
  const [modelType, setModelType] = useState<"full" | "simple">("full");
  const [allowCrossCultural, setAllowCrossCultural] = useState(false);
  const [assumptions, setAssumptions] = useState(() => getDefaultAssumptions(meta));

  const rawA = commanders.find((c) => c.commander_id === idA) ?? commanders[0];
  const rawB = commanders.find((c) => c.commander_id === idB) ?? commanders[1];

  const cmdA = useMemo(
    () => recomputeCommanderWithAssumptions(rawA, meta, assumptions, modelType),
    [rawA, meta, assumptions, modelType]
  );
  const cmdB = useMemo(
    () => recomputeCommanderWithAssumptions(rawB, meta, assumptions, modelType),
    [rawB, meta, assumptions, modelType]
  );

  const evalResult = useMemo(
    () => evaluateComparisonGuardrails(cmdA, cmdB, { allowCrossCultural }),
    [cmdA, cmdB, allowCrossCultural]
  );

  const bannerClass =
    evalResult.verdictCode === "CROSS_CULTURAL_LOCKED" || evalResult.verdictCode === "CROSS_CENTURY_BLOCKED"
      ? "block"
      : evalResult.verdictCode === "INTERVAL_OVERLAP" || evalResult.verdictCode === "LOW_SAMPLE_BLOCKED"
        ? "warn"
        : "neutral";

  return (
    <section className="dossier-card">
      <h2 style={{ margin: "0 0 6px", fontFamily: "var(--font-serif)" }}>兩人條件比較與假設滑桿</h2>
      <p style={{ margin: "0 0 14px", fontSize: "0.88rem", color: "#525951" }}>
        兩條 95% 不確定範圍橫線只要重疊，就不能宣稱誰比較強；拖動右側假設滑桿，即時觀察結論會不會翻轉。
      </p>

      <div className="filter-panel" style={{ marginBottom: 14 }}>
        <div className="field-group">
          <label htmlFor="compare-a">將領 A</label>
          <select id="compare-a" value={cmdA.commander_id} onChange={(e) => { setIdA(e.target.value); setAllowCrossCultural(false); }}>
            {commanders.map((c) => (
              <option key={c.commander_id} value={c.commander_id}>
                {c.name_zh}（{getRegionZhLabel(c.region_group)}，n={formatBattleCount(c.effective_battles)}）
              </option>
            ))}
          </select>
        </div>

        <div className="field-group">
          <label htmlFor="compare-b">將領 B</label>
          <select id="compare-b" value={cmdB.commander_id} onChange={(e) => { setIdB(e.target.value); setAllowCrossCultural(false); }}>
            {commanders.map((c) => (
              <option key={c.commander_id} value={c.commander_id}>
                {c.name_zh}（{getRegionZhLabel(c.region_group)}，n={formatBattleCount(c.effective_battles)}）
              </option>
            ))}
          </select>
        </div>

        <div className="field-group">
          <label htmlFor="model-toggle">基準模型對照（T06 誠實揭露）</label>
          <select id="model-toggle" value={modelType} onChange={(e) => setModelType(e.target.value as "full" | "simple")}>
            <option value="full">完整模型（兵力比＋工事＋地形＋年代）</option>
            <option value="simple">簡單模型（只看兵力比，樣本外校準更佳）</option>
          </select>
        </div>
      </div>

      <div className="scatter-wrap">
        <div>
          <div className={`verdict-banner ${bannerClass}`} style={{ marginTop: 0 }}>
            <div>{evalResult.verdictMessage}</div>
            {evalResult.crossCulturalLocked && (
              <div style={{ marginTop: 10 }}>
                <button type="button" className="btn-secondary" onClick={() => setAllowCrossCultural(true)}>
                  我了解 CDB90 資料偏重歐美，仍要檢視兩人區間
                </button>
              </div>
            )}
            {evalResult.crossCultural && allowCrossCultural && (
              <div style={{ marginTop: 6, fontSize: "0.82rem", fontWeight: 400 }}>
                已手動解鎖跨文化對照；請留意非歐美戰區樣本稀少，直接比較具高度資料偏差。
              </div>
            )}
          </div>

          {!evalResult.crossCulturalLocked && (
            <div style={{ marginTop: 12 }}>
              <IntervalBar
                rows={[
                  {
                    id: `${cmdA.commander_id}-A`,
                    label: cmdA.name_zh,
                    n: cmdA.effective_battles,
                    shrunk: cmdA.shrunk_mean,
                    ciLow: cmdA.ci_low,
                    ciHigh: cmdA.ci_high,
                    color: "#2a4738",
                  },
                  {
                    id: `${cmdB.commander_id}-B`,
                    label: cmdB.name_zh,
                    n: cmdB.effective_battles,
                    shrunk: cmdB.shrunk_mean,
                    ciLow: cmdB.ci_low,
                    ciHigh: cmdB.ci_high,
                    color: "#294c68",
                  },
                ]}
              />
            </div>
          )}

          <div className="compare-grid" style={{ marginTop: 16 }}>
            {[cmdA, cmdB].map((c, idx) => (
              <div className="kv-box" key={`${c.commander_id}-${idx}`}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <strong style={{ fontFamily: "var(--font-serif)", fontSize: "1.05rem" }}>{c.name_zh}</strong>
                  <button type="button" className="btn-secondary" onClick={() => onSelectCommander(c.commander_id)}>
                    看完整人事卡
                  </button>
                </div>
                <div className="mini-meta">
                  {c.birth_year}–{c.death_year} ｜ {getRegionZhLabel(c.region_group)} ｜ {c.command_level_note}
                </div>
                <div style={{ marginTop: 8 }}>
                  有效戰役：<span className="mono">{formatBattleCount(c.effective_battles)}</span> 場 ｜ 修正後：
                  <span className="mono">{formatSignedPct(c.shrunk_mean)}</span>
                </div>
                <div>
                  95% 區間：
                  <span className="mono">
                    [{formatSignedPct(c.ci_low)}, {formatSignedPct(c.ci_high)}]
                  </span>
                </div>
                <div style={{ marginTop: 6 }}>
                  回憶錄：{c.post_war_fate.wrote_memoirs ? "是（自述來源注意）" : "否"}
                </div>
                <div style={{ marginTop: 4, color: c.war_crimes_and_controversies.has_documented_record ? "#8f251b" : "#525951" }}>
                  罪行／爭議：
                  {c.war_crimes_and_controversies.has_documented_record
                    ? `有記載（${c.war_crimes_and_controversies.items.length} 項）`
                    : "目前查無罪行紀錄"}
                </div>
              </div>
            ))}
          </div>
        </div>

        <AssumptionSliders
          value={assumptions}
          defaultK={meta.shrinkage.k}
          disabledFeatures={modelType === "simple"}
          onChange={setAssumptions}
          onReset={() => setAssumptions(getDefaultAssumptions(meta))}
        />
      </div>

      <div className="bias-footer">
        依據 {formatBattleCount(cmdA.effective_battles)} / {formatBattleCount(cmdB.effective_battles)} 場有效戰役（年代差{" "}
        {Math.round(evalResult.eraGapYears)} 年）；資料偏重 {meta.dataset_summary.western_theater_pct}% 歐美戰區、
        {meta.dataset_summary.ww1_ww2_pct}% 一二戰。
      </div>
    </section>
  );
};
