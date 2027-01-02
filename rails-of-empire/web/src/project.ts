// 地圖投影：經緯度 → SVG 座標（等距圓柱，經度乘以中緯度的餘弦）。
import type { NodeDef } from '../../core/types.ts';

export interface Projection { x(lon: number): number; y(lat: number): number; width: number; height: number }

export function project(nodes: NodeDef[], width = 760, pad = 40): Projection {
  const lats = nodes.map((n) => n.lat ?? 0);
  const lons = nodes.map((n) => n.lon ?? 0);
  const [la0, la1] = [Math.min(...lats), Math.max(...lats)];
  const [lo0, lo1] = [Math.min(...lons), Math.max(...lons)];
  const k = Math.cos((((la0 + la1) / 2) * Math.PI) / 180);
  const sx = (width - 2 * pad) / ((lo1 - lo0) * k);
  const height = Math.round((la1 - la0) * sx + 2 * pad);
  return { x: (lon) => pad + (lon - lo0) * k * sx, y: (lat) => pad + (la1 - lat) * sx, width, height };
}
