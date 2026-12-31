import React, { useState } from "react";
import type { BattleRecord } from "../types/bundle";
import {
  formatForceRatio,
  formatOutcomeLabel,
  formatProbabilityPct,
  formatSignedPct,
  formatTerrainLabel,
} from "../lib/model.js";

interface BattleScatterPlotProps {
  battles: BattleRecord[];
}

export const BattleScatterPlot: React.FC<BattleScatterPlotProps> = ({ battles }) => {
  const eligible = battles.filter((b) => b.side_force_ratio > 0);
  const [selected, setSelected] = useState<BattleRecord | null>(eligible[0] ?? null);

  const width = 560;
  const height = 290;
  const padL = 62;
  const padR = 24;
  const padT = 32;
  const padB = 46;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const minLog = Math.log(0.25);
  const maxLog = Math.log(4.5);

  const toX = (ratio: number) => {
    const lr = Math.max(minLog, Math.min(maxLog, Math.log(ratio)));
    return padL + ((lr - minLog) / (maxLog - minLog)) * plotW;
  };

  const toY = (score: number, idx: number) => {
    const base = padT + (1 - score) * plotH;
    // Small deterministic vertical jitter so overlapping points stay visible
    const jitter = ((idx % 5) - 2) * 5;
    return Math.max(padT + 8, Math.min(padT + plotH - 8, base + jitter));
  };

  const oneToOneX = toX(1);
  const xTicks = [0.25, 0.5, 1, 2, 4];
  const yTicks = [
    { v: 1.0, label: "勝 (1.0)" },
    { v: 0.5, label: "不分 (0.5)" },
    { v: 0.0, label: "敗 (0.0)" },
  ];

  return (
    <div className="scatter-wrap">
      <div>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{
            width: "100%",
            height: "auto",
            background: "#fffdf8",
            border: "1.5px solid #6d6556",
            display: "block",
          }}
          role="img"
          aria-label="戰役兵力比與結果點圖"
        >
          {/* Left region highlight: Underdog zone */}
          <rect x={padL} y={padT} width={oneToOneX - padL} height={plotH} fill="#f7eedb" opacity={0.65} />
          <text
            x={padL + 8}
            y={padT - 10}
            fontSize={11}
            fontWeight={700}
            fill="#915d11"
          >
            ◀ 左側：兵力劣勢區（最值得看）
          </text>
          <text
            x={oneToOneX + 8}
            y={padT - 10}
            fontSize={11}
            fill="#525951"
          >
            兵力優勢區 ▶
          </text>

          {/* Horizontal Y grid */}
          {yTicks.map((yt) => {
            const y = padT + (1 - yt.v) * plotH;
            return (
              <g key={yt.v}>
                <line x1={padL} x2={width - padR} y1={y} y2={y} stroke="#d7cebc" strokeDasharray="3 3" />
                <text x={padL - 8} y={y + 4} textAnchor="end" fontSize={11} fill="#1e241f">
                  {yt.label}
                </text>
              </g>
            );
          })}

          {/* Vertical X grid */}
          {xTicks.map((t) => {
            const x = toX(t);
            const isOne = t === 1;
            return (
              <g key={t}>
                <line
                  x1={x}
                  x2={x}
                  y1={padT}
                  y2={padT + plotH}
                  stroke={isOne ? "#1e241f" : "#d7cebc"}
                  strokeWidth={isOne ? 1.8 : 1}
                  strokeDasharray={isOne ? "4 3" : "2 3"}
                />
                <text
                  x={x}
                  y={padT + plotH + 16}
                  textAnchor="middle"
                  fontSize={10.5}
                  fontFamily="ui-monospace, Menlo, monospace"
                  fontWeight={isOne ? 700 : 400}
                  fill="#1e241f"
                >
                  {t}:1
                </text>
              </g>
            );
          })}

          <text
            x={padL + plotW / 2}
            y={height - 8}
            textAnchor="middle"
            fontSize={11}
            fill="#525951"
          >
            本方兵力比（對數刻度：&lt; 1 表示兵比對手少）
          </text>

          {/* Battle dots */}
          {eligible.map((b, idx) => {
            const cx = toX(b.side_force_ratio);
            const cy = toY(b.side_score, idx);
            const isSel = selected?.isqno === b.isqno;
            const fill =
              !b.model_eligible
                ? "#9b9588"
                : b.side_score === 1
                  ? "#2a4738"
                  : b.side_score === 0.5
                    ? "#915d11"
                    : "#8f251b";

            return (
              <g
                key={`${b.isqno}-${b.role}`}
                style={{ cursor: "pointer" }}
                onMouseEnter={() => setSelected(b)}
                onClick={() => setSelected(b)}
              >
                {b.is_joint_command && (
                  <circle cx={cx} cy={cy} r={isSel ? 11 : 9} fill="none" stroke={fill} strokeWidth={1.5} strokeDasharray="2 2" />
                )}
                <circle
                  cx={cx}
                  cy={cy}
                  r={isSel ? 7.5 : 6}
                  fill={fill}
                  stroke={isSel ? "#1e241f" : "#fbf8f1"}
                  strokeWidth={isSel ? 2.2 : 1.3}
                  opacity={b.model_eligible ? 0.92 : 0.55}
                />
              </g>
            );
          })}
        </svg>
        <div style={{ fontSize: "0.78rem", color: "#525951", marginTop: 6 }}>
          圖例：綠＝勝、棕＝不分、紅＝敗、灰＝子戰役或未計入基準模型；虛線外圈＝共同指揮（權重均分）。點選或滑鼠懸停查看單場明細。
        </div>
      </div>

      <div className="scatter-detail">
        {selected ? (
          <>
            <div style={{ fontWeight: 700, fontSize: "0.96rem", marginBottom: 4 }}>
              {selected.name}（{selected.year}）
            </div>
            <div style={{ fontSize: "0.8rem", color: "#525951", marginBottom: 8 }}>
              {selected.war}
            </div>
            <div>角色：{selected.role === "attacker" ? "攻方" : "守方"}</div>
            <div>實際結果：<strong>{formatOutcomeLabel(selected.side_score)}</strong>（`wina={selected.wina_raw}`）</div>
            <div>本方兵力比：<span className="mono">{formatForceRatio(selected.side_force_ratio)}</span></div>
            <div>
              基準期望勝率：
              <span className="mono">
                {selected.expected_score !== null ? formatProbabilityPct(selected.expected_score) : "未計入模型"}
              </span>
            </div>
            {selected.expected_score !== null && (
              <div>
                單場超出期望：
                <span className="mono" style={{ fontWeight: 700 }}>
                  {formatSignedPct(selected.side_score - selected.expected_score)}
                </span>
              </div>
            )}
            <div>防禦工事：{selected.has_fortification ? "有築壘／預備工事" : "無／倉促防禦"}</div>
            <div>地形：{formatTerrainLabel(selected.terra1)}</div>
            <div>
              指揮權重：<span className="mono">{selected.battle_weight.toFixed(2)}</span>
              {selected.is_joint_command ? `（${selected.co_commander_count} 人共同指揮）` : "（單一主將）"}
            </div>
            {!selected.model_eligible && (
              <div className="stamp stamp-muted" style={{ marginTop: 8 }}>
                此戰役未納入基準模型（子戰役或缺核心欄位）
              </div>
            )}
          </>
        ) : (
          <div>無可繪製兵力比之戰役資料。</div>
        )}
      </div>
    </div>
  );
};
