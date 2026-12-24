import { nextRandom } from '../engine';

type Point = [number, number];
export interface CountryMap {
  /** 剛好框住整座島，四周留一點邊 */
  viewBox: string;
  districts: { path: string; center: Point }[];
}

/** 保留多邊形裡離 a 比離 b 近的部分。 */
function nearer(polygon: Point[], a: Point, b: Point): Point[] {
  const side = ([x, y]: Point) => (x - (a[0] + b[0]) / 2) * (b[0] - a[0]) + (y - (a[1] + b[1]) / 2) * (b[1] - a[1]);
  return polygon.flatMap((p, i) => {
    const q = polygon[(i + 1) % polygon.length];
    const [sp, sq] = [side(p), side(q)];
    const out: Point[] = sp <= 0 ? [p] : [];
    if ((sp < 0 && sq > 0) || (sp > 0 && sq < 0)) {
      const t = sp / (sp - sq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
    return out;
  });
}

const centroid = (polygon: Point[]): Point => {
  let [x, y, area] = [0, 0, 0];
  polygon.forEach((p, i) => {
    const q = polygon[(i + 1) % polygon.length];
    const cross = p[0] * q[1] - q[0] * p[1];
    area += cross;
    x += (p[0] + q[0]) * cross;
    y += (p[1] + q[1]) * cross;
  });
  return [x / (3 * area), y / (3 * area)];
};

/**
 * 由種子畫出一座虛構島國與 count 個選區。
 * 先在橢圓裡切出直線邊界，再用同一個扭曲函式移動所有頂點：
 * 相鄰選區的共同邊界會扭成同一條曲線，不會出現縫隙。
 */
export function drawMap(seed: number, count: number, extra = 0): CountryMap {
  let rng = seed ^ 0x71a3c5e7;
  const random = () => { const r = nextRandom(rng); rng = r.state; return r.value; };
  const [cx, cy, rx, ry] = [0, 0, 100 + random() * 22, 122 + random() * 18];
  const outline: Point[] = Array.from({ length: 72 }, (_, i) => {
    const a = (i / 72) * Math.PI * 2;
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
  });
  let sites: Point[] = Array.from({ length: count }, () => {
    const [a, r] = [random() * Math.PI * 2, Math.sqrt(random()) * 0.9];
    return [cx + rx * r * Math.cos(a), cy + ry * r * Math.sin(a)];
  });
  const split = () => sites.map((s) => sites.reduce((cell, other) => (other === s ? cell : nearer(cell, s, other)), outline));
  // 往重心移動幾次，讓選區大小接近。
  for (let i = 0; i < 14; i++) sites = split().map(centroid);

  const waves = Array.from({ length: 6 }, (_, i) => ({
    fx: (random() * 2 - 1) * 0.02 * (i + 1), fy: (random() * 2 - 1) * 0.02 * (i + 1), px: random() * 6.28, py: random() * 6.28, size: 9 / (i + 1),
  }));
  const warp = ([x, y]: Point): Point => {
    let [dx, dy] = [0, 0];
    for (const w of waves) {
      const t = x * w.fx + y * w.fy;
      dx += Math.sin(t + w.px) * w.size;
      dy += Math.sin(t + w.py) * w.size;
    }
    return [x + dx, y + dy];
  };
  const text = ([x, y]: Point) => `${x.toFixed(1)} ${y.toFixed(1)}`;
  const all: Point[] = [];
  const districts = split().map((cell) => {
    const points = cell.flatMap((p, j) => {
      const q = cell[(j + 1) % cell.length];
      const steps = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / 6));
      return Array.from({ length: steps }, (_, k): Point => warp([p[0] + ((q[0] - p[0]) * k) / steps, p[1] + ((q[1] - p[1]) * k) / steps]));
    });
    all.push(...points);
    return { path: `M${points.map(text).join('L')}Z`, center: centroid(points) };
  });
  // 戰爭得到的領土畫成島東邊的小島，不影響本島的形狀。
  const east = Math.max(...all.map((p) => p[0]));
  for (let i = 0; i < extra; i++) {
    const [ox, oy, r] = [east + 30, -60 + i * 48, 18];
    const points = Array.from({ length: 24 }, (_, k): Point => {
      const a = (k / 24) * Math.PI * 2;
      const wobble = 1 + Math.sin(a * 3 + i * 1.7) * 0.12 + Math.sin(a * 5 + i) * 0.06;
      return [ox + r * wobble * Math.cos(a), oy + r * wobble * Math.sin(a)];
    });
    all.push(...points);
    districts.push({ path: `M${points.map(text).join('L')}Z`, center: [ox, oy] });
  }
  const [xs, ys] = [all.map((p) => p[0]), all.map((p) => p[1])];
  const [left, top] = [Math.min(...xs) - 6, Math.min(...ys) - 6];
  return { viewBox: [left, top, Math.max(...xs) + 6 - left, Math.max(...ys) + 6 - top].map((n) => n.toFixed(1)).join(' '), districts };
}
