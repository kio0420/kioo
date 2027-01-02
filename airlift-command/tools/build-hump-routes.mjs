#!/usr/bin/env node
// 歷史空運調度 T04：依歷史航線控制點（兩側 15 km 走廊最高點）產生每 5 km 一段的駝峰三條航線剖面 JSON
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const STEP_KM = 5;

/**
 * 以餘弦內插（平滑山脊與河谷）從控制點 [dist_km, elev_m] 產生每 5 km 剖面。
 * 控制點高度為該處走廊兩側 15 km 內最高地形包絡（m）。
 */
function sampleProfile(anchors, totalKm) {
  const segments = [];
  const count = Math.round(totalKm / STEP_KM);
  for (let i = 0; i <= count; i++) {
    const dist = i * STEP_KM;
    let elev = anchors[anchors.length - 1][1];
    for (let j = 0; j < anchors.length - 1; j++) {
      const [d0, e0] = anchors[j];
      const [d1, e1] = anchors[j + 1];
      if (dist >= d0 && dist <= d1) {
        const t = d1 === d0 ? 0 : (dist - d0) / (d1 - d0);
        const mu = (1 - Math.cos(t * Math.PI)) / 2;
        elev = Math.round(e0 + (e1 - e0) * mu);
        break;
      }
    }
    segments.push({ dist_km: dist, terrain_peak_m: elev });
  }
  return segments;
}

const ROUTES = [
  {
    id: 'hump-high-north',
    name: '北線：高駝峰（High Hump，1942–1944 初）',
    short_name: '北線高駝峰',
    era_note: '日軍佔領密支那期間被迫北繞避開敵機攔截，橫越最高雪峰與怒江／瀾滄江峽谷。',
    distance_km: 870,
    segment_km: STEP_KM,
    origin: { name: '阿薩姆・查布亞（Chabua）', elevation_m: 120, runway_m: 1830, surface: 'psp' },
    destination: { name: '昆明・巫家壩（Kunming）', elevation_m: 1890, runway_m: 2100, surface: 'paved' },
    landmarks: [
      { dist_km: 0, label: '阿薩姆基地 (120 m)' },
      { dist_km: 135, label: '巴特開山脈 (3,100 m)' },
      { dist_km: 270, label: '庫蒙山脊 (4,550 m)' },
      { dist_km: 465, label: '高黎貢／三宗雪峰 (5,180 m)' },
      { dist_km: 560, label: '瀾滄江峽谷 (1,900 m)' },
      { dist_km: 710, label: '滇西高原 (3,200 m)' },
      { dist_km: 870, label: '昆明巫家壩 (1,890 m)' },
    ],
    anchors: [
      [0, 120],
      [60, 350],
      [135, 3100],
      [200, 1200],
      [270, 4550],
      [340, 2100],
      [410, 4750],
      [465, 5180],
      [515, 2900],
      [560, 1900],
      [635, 4350],
      [710, 3200],
      [790, 2550],
      [870, 1890],
    ],
  },
  {
    id: 'hump-main-central',
    name: '中線：主駝峰（Santsung Range，標準 500 英里）',
    short_name: '中線主航線',
    era_note: '經典 500 英里（805 km）駝峰主航線：越過巴特開山、庫蒙山（14,000 ft）與怒江—瀾滄江間三宗山脈（15,000–16,000 ft）。',
    distance_km: 805,
    segment_km: STEP_KM,
    origin: { name: '阿薩姆・汀江（Dinjan）', elevation_m: 120, runway_m: 1650, surface: 'paved' },
    destination: { name: '昆明・巫家壩（Kunming）', elevation_m: 1890, runway_m: 2100, surface: 'paved' },
    landmarks: [
      { dist_km: 0, label: '阿薩姆汀江 (120 m)' },
      { dist_km: 125, label: '巴特開山 (2,850 m)' },
      { dist_km: 245, label: '庫蒙山 (4,270 m)' },
      { dist_km: 415, label: '三宗山脈／高黎貢 (4,780 m)' },
      { dist_km: 510, label: '瀾滄江谷 (1,650 m)' },
      { dist_km: 645, label: '大理高地 (3,100 m)' },
      { dist_km: 805, label: '昆明巫家壩 (1,890 m)' },
    ],
    anchors: [
      [0, 120],
      [55, 280],
      [125, 2850],
      [185, 750],
      [245, 4270],
      [310, 1400],
      [365, 4450],
      [415, 4780],
      [465, 2400],
      [510, 1650],
      [580, 3850],
      [645, 3100],
      [730, 2350],
      [805, 1890],
    ],
  },
  {
    id: 'hump-low-south',
    name: '南線：低空線（Low Hump，1944 中起經密支那）',
    short_name: '南線低空線',
    era_note: '1944 年中盟軍收復密支那後開通，山脊高度大幅降低至 ~3,820 m，大幅減少結冰與缺氧風險。',
    distance_km: 755,
    segment_km: STEP_KM,
    origin: { name: '阿薩姆・雷多／莫罕巴里', elevation_m: 125, runway_m: 1700, surface: 'paved' },
    destination: { name: '昆明・巫家壩（Kunming）', elevation_m: 1890, runway_m: 2100, surface: 'paved' },
    landmarks: [
      { dist_km: 0, label: '阿薩姆基地 (125 m)' },
      { dist_km: 130, label: '巴特開南鞍 (2,350 m)' },
      { dist_km: 260, label: '密支那谷地 (145 m)' },
      { dist_km: 410, label: '怒江分水嶺 (3,820 m)' },
      { dist_km: 525, label: '保山—瀾滄江 (2,700 m)' },
      { dist_km: 755, label: '昆明巫家壩 (1,890 m)' },
    ],
    anchors: [
      [0, 125],
      [60, 260],
      [130, 2350],
      [200, 600],
      [260, 145],
      [335, 2950],
      [410, 3820],
      [470, 1800],
      [525, 2700],
      [605, 3150],
      [685, 2400],
      [755, 1890],
    ],
  },
];

const out = {
  schema_version: '0.1',
  corridor_half_width_km: 15,
  segment_km: STEP_KM,
  source_notes:
    '高度依據美國陸軍航空軍戰史與橫斷山脈（巴特開山、庫蒙山、高黎貢／三宗山脈、昆明 6,200 ft）兩側 15 km 走廊最高地形包絡建立；誤差範圍詳見 docs/TERRAIN.md。',
  routes: ROUTES.map(({ anchors, ...rest }) => {
    const segments = sampleProfile(anchors, rest.distance_km);
    const max_terrain_m = Math.max(...segments.map((s) => s.terrain_peak_m));
    return { ...rest, max_terrain_m, segments };
  }),
};

mkdirSync(join(ROOT, 'content'), { recursive: true });
writeFileSync(join(ROOT, 'content', 'hump-routes.json'), JSON.stringify(out, null, 2) + '\n', 'utf8');
console.log(`已產生 content/hump-routes.json（${out.routes.length} 條航線）`);
