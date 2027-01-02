// 半圓座位幾何與座位顏色。座位順序只是示意，不代表議場實際座位。
export const ORDER = [
  // 德國
  'linke', 'spd', 'gruene', 'ssw', 'union', 'afd',
  // 日本
  'kyosan', 'reiwa', 'rikken', 'komei', 'kokumin', 'yushi', 'ishin', 'jimin', 'sansei', 'kodomo',
  // 馬來西亞
  'ph', 'warisan', 'muda', 'grs', 'gps', 'bn', 'bersatu', 'pn', 'pas', 'wawasan', 'star', 'pbm', 'kdm',
  // 教學關
  'craft', 'greenbelt', 'harbor', 'north', 'island',
];

/** 全部對白底至少 3:1（model.test.ts 檢查），所以各黨不需要個別加框。 */
export const COLORS: Record<string, string> = {
  // 德國
  linke: '#a8246b', spd: '#d0000e', gruene: '#2f7d1f', ssw: '#003c8f', union: '#1c1c1c', afd: '#0077b6',
  // 日本
  jimin: '#22663a', rikken: '#0056a6', ishin: '#2b7a0b', kokumin: '#b36b00', komei: '#c2185b',
  reiwa: '#b71c6b', kyosan: '#b81426', yushi: '#4d5d6e', sansei: '#b85000', kodomo: '#5c4b8a',
  // 馬來西亞
  ph: '#c62828', pn: '#004d7a', bn: '#1a3c8b', gps: '#9a3412', grs: '#0f6e6e',
  pas: '#006b3c', bersatu: '#a31c24', warisan: '#006680', muda: '#262626',
  star: '#4a5568', pbm: '#5b3e96', kdm: '#7c2d12', wawasan: '#475569',
  // 教學關
  north: '#1c1c1c', harbor: '#0056a6', greenbelt: '#2f7d1f', craft: '#c62828', island: '#8a5200',
};

export const inOrder = <T extends { id: string }>(list: T[]) => {
  const rank = (id: string) => {
    const base = id.replace(/-\d+$/, '');
    return ORDER.indexOf(base) + 1 || ORDER.length + 1;
  };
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
