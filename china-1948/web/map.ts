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

/** 地名標籤的位置：預設在節點右邊；擠在一起的改放別處（M2 看過版面後調整）。dy 是額外的上下位移 */
export type LabelPos = { at: 'e' | 'w' | 'n' | 's' | 'nw'; dy?: number };
export const LABEL_POS: Record<string, LabelPos> = {
  SY: { at: 'n' }, XM: { at: 'e', dy: -14 }, HS: { at: 'e', dy: 14 }, YX: { at: 'e', dy: 14 }, JZ: { at: 'e', dy: 14 }, JX: { at: 'w' },
  XC: { at: 'w', dy: -7 }, YK: { at: 'e', dy: 8 }, SHG: { at: 'e', dy: 8 }, TS: { at: 'e', dy: 14 }, TJ: { at: 'w', dy: 8 }, BP: { at: 'w', dy: 8 },
  XBA: { at: 'e', dy: -8 }, XAZ: { at: 'n' }, NZ: { at: 's' }, XZ: { at: 'e', dy: 14 }, CGZ: { at: 'nw' }, YC: { at: 'e', dy: 8 },
  SDJ: { at: 's' }, MC: { at: 'w', dy: -8 }, FY: { at: 'e', dy: 8 },
};
/** 標籤兩行的座標：name 是地名，alt 是另一方的寫法（較小，放在地名旁的第二行） */
export function labelLayout(pos: LabelPos | undefined): { anchor: 'start' | 'end' | 'middle'; x: number; y: number; altY: number } {
  const dy = pos?.dy ?? 0;
  switch (pos?.at) {
    case 'w': return { anchor: 'end', x: -12, y: 5 + dy, altY: 25 + dy };
    case 'n': return { anchor: 'middle', x: 0, y: -26 + dy, altY: -48 + dy };
    case 's': return { anchor: 'middle', x: 0, y: 34 + dy, altY: 54 + dy };
    case 'nw': return { anchor: 'end', x: -6, y: -14 + dy, altY: -36 + dy };
    default: return { anchor: 'start', x: 11, y: 5 + dy, altY: 25 + dy };
  }
}
