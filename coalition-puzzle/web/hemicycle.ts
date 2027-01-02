// 半圓座位幾何與座位顏色。座位順序只是示意，不代表議場實際座位。
export const ORDER = ['linke', 'spd', 'gruene', 'ssw', 'union', 'afd'];
/** 全部對白底至少 3:1（model.test.ts 檢查），所以各黨不需要個別加框。 */
export const COLORS: Record<string, string> = {
  linke: '#a8246b', spd: '#d0000e', gruene: '#2f7d1f', ssw: '#003c8f', union: '#1c1c1c', afd: '#0077b6',
};

export const inOrder = <T extends { id: string }>(list: T[]) => {
  const rank = (id: string) => (ORDER.indexOf(id) + 1 || ORDER.length + 1);
  return [...list].sort((a, b) => rank(a.id) - rank(b.id));
};

export interface Seat { x: number; y: number; angle: number }
/** n 個座位排成同心半圓，由左至右排序（angle 由 π 到 0）。 */
export function layout(n: number, rows = 13, inner = 78, outer = 160): Seat[] {
  rows = Math.min(rows, Math.max(1, Math.ceil(n / 8)));
  const radii = Array.from({ length: rows }, (_, i) => (rows === 1 ? outer : inner + ((outer - inner) * i) / (rows - 1)));
  const total = radii.reduce((a, b) => a + b, 0);
  const count = radii.map((r) => Math.floor((n * r) / total));
  for (let i = rows - 1, left = n - count.reduce((a, b) => a + b, 0); left > 0; left--, i = (i + rows - 1) % rows) count[i]!++;
  return radii
    .flatMap((r, i) => Array.from({ length: count[i]! }, (_, k) => {
      const angle = count[i] === 1 ? Math.PI / 2 : Math.PI * (1 - k / (count[i]! - 1));
      return { x: r * Math.cos(angle), y: -r * Math.sin(angle), angle };
    }))
    .sort((a, b) => b.angle - a.angle);
}
