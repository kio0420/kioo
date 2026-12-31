// 示意圖的座標換算（純函數，engine/tests/ui.test.ts 有測）。
// MAP.nodes 的 x、y 是 0 到 100 的示意位置，不是比例尺。

export const VIEW = { w: 1000, h: 860, pad: 50 };

type Pt = { x: number; y: number };

/** 依所有節點的範圍，把 0–100 的示意座標放進 SVG 畫布（保留留白） */
export function projector(nodes: readonly Pt[], view = VIEW): (p: Pt) => Pt {
  const xs = nodes.map((n) => n.x); const ys = nodes.map((n) => n.y);
  const x0 = Math.min(...xs); const x1 = Math.max(...xs);
  const y0 = Math.min(...ys); const y1 = Math.max(...ys);
  const sx = (view.w - 2 * view.pad) / (x1 - x0 || 1);
  const sy = (view.h - 2 * view.pad) / (y1 - y0 || 1);
  return (p) => ({ x: Math.round((view.pad + (p.x - x0) * sx) * 10) / 10, y: Math.round((view.pad + (p.y - y0) * sy) * 10) / 10 });
}

/** 戰場分區：該戰場節點的外框（已換算成畫布座標）再向外留 margin */
export function theatreBox(points: readonly Pt[], margin = 34): { x: number; y: number; w: number; h: number } {
  const xs = points.map((p) => p.x); const ys = points.map((p) => p.y);
  const x = Math.min(...xs) - margin; const y = Math.min(...ys) - margin;
  return { x, y, w: Math.max(...xs) + margin - x, h: Math.max(...ys) + margin - y };
}

/** 真實檔案疊圖：某回合每個節點的我軍實際兵力合計（萬人，已失陷的不算） */
export function ownByNode(units: readonly { node: string; actual: number; lost: boolean }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const u of units) if (!u.lost && u.actual > 0) out[u.node] = Math.round(((out[u.node] ?? 0) + u.actual) * 100) / 100;
  return out;
}
