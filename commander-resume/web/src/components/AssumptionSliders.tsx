import React from "react";
import type { AssumptionSettings } from "../lib/model.js";

interface AssumptionSlidersProps {
  value: AssumptionSettings;
  defaultK: number;
  disabledFeatures?: boolean;
  onChange: (next: AssumptionSettings) => void;
  onReset: () => void;
}

export const AssumptionSliders: React.FC<AssumptionSlidersProps> = ({
  value,
  defaultK,
  disabledFeatures = false,
  onChange,
  onReset,
}) => {
  const isModified =
    value.forceRatioScale !== 1.0 ||
    value.fortificationDelta !== 0.0 ||
    value.terrainDelta !== 0.0 ||
    value.eraScale !== 1.0 ||
    Math.abs(value.shrinkageK - defaultK) > 0.05;

  return (
    <aside
      style={{
        background: "#ebe4d4",
        border: "1.5px solid #6d6556",
        padding: "14px 16px",
        fontSize: "0.85rem",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 10 }}>
        <strong style={{ fontFamily: "var(--font-serif)", fontSize: "0.98rem" }}>
          假設滑桿（即時重算橫線）
        </strong>
        <button type="button" className="btn-secondary" onClick={onReset} disabled={!isModified} style={{ opacity: isModified ? 1 : 0.55 }}>
          重設實測值
        </button>
      </div>

      <p style={{ margin: "0 0 10px", fontSize: "0.78rem", color: "#525951" }}>
        拖動下方假設，觀察 95% 不確定範圍橫線怎麼伸縮、原本的結論會不會翻轉：
      </p>

      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <label>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span>兵力比權重倍率</span>
            <span className="mono">{value.forceRatioScale.toFixed(2)}×</span>
          </div>
          <input
            type="range"
            min={0}
            max={2.5}
            step={0.1}
            value={value.forceRatioScale}
            onChange={(e) => onChange({ ...value, forceRatioScale: Number(e.target.value) })}
            style={{ width: "100%" }}
          />
        </label>

        <label style={{ opacity: disabledFeatures ? 0.45 : 1 }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span>守方工事難度調整</span>
            <span className="mono">{value.fortificationDelta >= 0 ? "+" : ""}{value.fortificationDelta.toFixed(2)}</span>
          </div>
          <input
            type="range"
            min={-1.0}
            max={1.0}
            step={0.1}
            disabled={disabledFeatures}
            value={value.fortificationDelta}
            onChange={(e) => onChange({ ...value, fortificationDelta: Number(e.target.value) })}
            style={{ width: "100%" }}
          />
          <div style={{ fontSize: "0.72rem", color: "#525951" }}>負值＝假設攻打築壘工事更困難</div>
        </label>

        <label style={{ opacity: disabledFeatures ? 0.45 : 1 }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span>崎嶇地形難度調整</span>
            <span className="mono">{value.terrainDelta >= 0 ? "+" : ""}{value.terrainDelta.toFixed(2)}</span>
          </div>
          <input
            type="range"
            min={-1.0}
            max={1.0}
            step={0.1}
            disabled={disabledFeatures}
            value={value.terrainDelta}
            onChange={(e) => onChange({ ...value, terrainDelta: Number(e.target.value) })}
            style={{ width: "100%" }}
          />
        </label>

        <label style={{ opacity: disabledFeatures ? 0.45 : 1 }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span>年代基準影響倍率</span>
            <span className="mono">{value.eraScale.toFixed(2)}×</span>
          </div>
          <input
            type="range"
            min={0}
            max={2.0}
            step={0.1}
            disabled={disabledFeatures}
            value={value.eraScale}
            onChange={(e) => onChange({ ...value, eraScale: Number(e.target.value) })}
            style={{ width: "100%" }}
          />
        </label>

        <label>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span>少樣本拉回力道 (k)</span>
            <span className="mono">k = {value.shrinkageK.toFixed(1)}</span>
          </div>
          <input
            type="range"
            min={1.0}
            max={15.0}
            step={0.5}
            value={value.shrinkageK}
            onChange={(e) => onChange({ ...value, shrinkageK: Number(e.target.value) })}
            style={{ width: "100%" }}
          />
          <div style={{ fontSize: "0.72rem", color: "#525951" }}>
            實測 k = {defaultK.toFixed(2)}；越高越不輕信少樣本高分
          </div>
        </label>
      </div>
    </aside>
  );
};
