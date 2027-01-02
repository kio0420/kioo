import { ENGINE_CATALOG, getEngineById, type CatalogEngine } from '../core/engines.ts';
import { evaluatePerformance } from '../core/physics.ts';
import { evaluateMissions, OPPONENT_BANDS, type InspectionYear } from '../core/missions.ts';
import type { FighterDesign, PerformanceResult } from '../core/types.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';
let year: InspectionYear = 1943;

const engineSelect = document.getElementById('engine-select') as HTMLSelectElement;
const engineNote = document.getElementById('engine-note') as HTMLParagraphElement;
const wingAreaEl = document.getElementById('wing-area') as HTMLInputElement;
const wingTcEl = document.getElementById('wing-tc') as HTMLInputElement;
const fuelMassEl = document.getElementById('fuel-mass') as HTMLInputElement;
const armMassEl = document.getElementById('armament-mass') as HTMLInputElement;
const armorMassEl = document.getElementById('armor-mass') as HTMLInputElement;
const growthEl = document.getElementById('growth-margin') as HTMLInputElement;

const threeViewSvg = document.getElementById('threeview-svg') as unknown as SVGSVGElement;
const curveSvg = document.getElementById('curve-svg') as unknown as SVGSVGElement;
const snowballSvg = document.getElementById('snowball-svg') as unknown as SVGSVGElement;
const snowballNote = document.getElementById('snowball-note') as HTMLParagraphElement;
const curveTitle = document.getElementById('curve-title') as HTMLHeadingElement;
const metricsGrid = document.getElementById('metrics-grid') as HTMLElement;
const missionsGrid = document.getElementById('missions-grid') as HTMLElement;

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
  text?: string,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text !== undefined) el.textContent = text;
  return el;
}

function renderThreeView(design: FighterDesign, engine: CatalogEngine, perf: PerformanceResult): void {
  threeViewSvg.replaceChildren();
  // 藍圖底格
  threeViewSvg.appendChild(svgEl('rect', { x: 0, y: 0, width: 460, height: 320, fill: '#153048', rx: 6 }));
  for (let x = 20; x < 460; x += 20) {
    threeViewSvg.appendChild(svgEl('line', { x1: x, y1: 0, x2: x, y2: 320, stroke: '#1f4463', 'stroke-width': 0.7 }));
  }
  for (let y = 20; y < 320; y += 20) {
    threeViewSvg.appendChild(svgEl('line', { x1: 0, y1: y, x2: 460, y2: y, stroke: '#1f4463', 'stroke-width': 0.7 }));
  }

  // 依參數推算幾何尺寸（純虛構參數化戰機）
  const spanM = Math.sqrt(design.wing_area_m2 * 6.0); // AR = 6
  const chordM = design.wing_area_m2 / spanM;
  const fuseFat =
    1 +
    (engine.cooling === 'radial_air' ? 0.24 : 0) +
    ((design.fuel_mass_kg - 350) / 1000) * 0.25 +
    design.growth_margin_ratio * 0.4 +
    (design.armor_mass_kg / 300) * 0.12;

  const scale = 13.5; // px per m
  const halfSpanPx = (spanM * scale) / 2;
  const chordPx = chordM * scale;
  const fuseLenPx = (8.4 + design.growth_margin_ratio * 2.2 + (design.fuel_mass_kg / 950) * 0.8) * scale;
  const fuseHalfW = 7.2 * fuseFat;

  // === 1. 俯視圖 (左側) ===
  const cx = 135;
  const cy = 158;
  threeViewSvg.appendChild(svgEl('text', { x: 14, y: 20, fill: '#9ec0dc', 'font-size': 11 }, '俯視圖 TOP'));
  // 機翼
  const wingPts = [
    `${cx - halfSpanPx},${cy - chordPx * 0.25}`,
    `${cx + halfSpanPx},${cy - chordPx * 0.25}`,
    `${cx + halfSpanPx * 0.88},${cy + chordPx * 0.45}`,
    `${cx + fuseHalfW},${cy + chordPx * 0.65}`,
    `${cx - fuseHalfW},${cy + chordPx * 0.65}`,
    `${cx - halfSpanPx * 0.88},${cy + chordPx * 0.45}`,
  ].join(' ');
  threeViewSvg.appendChild(svgEl('polygon', { points: wingPts, fill: '#2a587e', stroke: '#d6eaf8', 'stroke-width': 1.5 }));
  // 水平尾翼
  const tailY = cy + fuseLenPx * 0.42;
  const tailSpan = halfSpanPx * 0.36;
  threeViewSvg.appendChild(
    svgEl('polygon', {
      points: `${cx - tailSpan},${tailY} ${cx + tailSpan},${tailY} ${cx + tailSpan * 0.8},${tailY + 14} ${cx - tailSpan * 0.8},${tailY + 14}`,
      fill: '#2a587e',
      stroke: '#d6eaf8',
      'stroke-width': 1.3,
    }),
  );
  // 機身
  const noseY = cy - fuseLenPx * 0.48;
  const tailEndY = cy + fuseLenPx * 0.52;
  const noseHalfW = engine.cooling === 'radial_air' ? fuseHalfW * 0.95 : fuseHalfW * 0.52;
  threeViewSvg.appendChild(
    svgEl('polygon', {
      points: `${cx - noseHalfW},${noseY} ${cx + noseHalfW},${noseY} ${cx + fuseHalfW},${cy} ${cx + 3},${tailEndY} ${cx - 3},${tailEndY} ${cx - fuseHalfW},${cy}`,
      fill: '#356a94',
      stroke: '#ffffff',
      'stroke-width': 1.6,
    }),
  );
  // 翼砲標記（武裝重時顯示機翼突出砲管）
  if (design.armament_mass_kg >= 180) {
    for (const side of [-1, 1]) {
      const gx = cx + side * halfSpanPx * 0.42;
      threeViewSvg.appendChild(svgEl('line', { x1: gx, y1: cy - chordPx * 0.25, x2: gx, y2: cy - chordPx * 0.55, stroke: '#f9d57e', 'stroke-width': 2 }));
    }
  }

  // === 2. 側視圖 (右上) ===
  const sx = 285;
  const sy = 96;
  threeViewSvg.appendChild(svgEl('text', { x: 268, y: 20, fill: '#9ec0dc', 'font-size': 11 }, '側視圖 SIDE'));
  const sideH = 11.5 * fuseFat;
  threeViewSvg.appendChild(
    svgEl('polygon', {
      points: `${sx},${sy - sideH * 0.55} ${sx + fuseLenPx * 0.35},${sy - sideH} ${sx + fuseLenPx},${sy - 4} ${sx + fuseLenPx},${sy + 4} ${sx + fuseLenPx * 0.32},${sy + sideH * 0.85} ${sx},${sy + sideH * 0.45}`,
      fill: '#356a94',
      stroke: '#ffffff',
      'stroke-width': 1.5,
    }),
  );
  // 座艙罩與垂直尾翼
  threeViewSvg.appendChild(
    svgEl('path', {
      d: `M ${sx + fuseLenPx * 0.34} ${sy - sideH * 0.92} Q ${sx + fuseLenPx * 0.46} ${sy - sideH * 1.85} ${sx + fuseLenPx * 0.62} ${sy - sideH * 0.55}`,
      fill: '#6ba8d6',
      stroke: '#ffffff',
      'stroke-width': 1.2,
    }),
  );
  threeViewSvg.appendChild(
    svgEl('polygon', {
      points: `${sx + fuseLenPx * 0.84},${sy - 5} ${sx + fuseLenPx * 0.96},${sy - 28} ${sx + fuseLenPx},${sy - 28} ${sx + fuseLenPx},${sy - 3}`,
      fill: '#2a587e',
      stroke: '#d6eaf8',
      'stroke-width': 1.3,
    }),
  );

  // === 3. 前視圖 (右下) ===
  const fx = 360;
  const fy = 235;
  threeViewSvg.appendChild(svgEl('text', { x: 268, y: 174, fill: '#9ec0dc', 'font-size': 11 }, '前視圖 FRONT（翼厚與機身截面積）'));
  const frontHalfSpan = halfSpanPx * 0.95;
  const wingThickPx = Math.max(3, design.wing_thickness_ratio * chordPx * 1.9);
  threeViewSvg.appendChild(
    svgEl('polygon', {
      points: `${fx - frontHalfSpan},${fy - 2} ${fx},${fy - wingThickPx} ${fx + frontHalfSpan},${fy - 2} ${fx + frontHalfSpan},${fy + 2} ${fx},${fy + wingThickPx * 0.7} ${fx - frontHalfSpan},${fy + 2}`,
      fill: '#2a587e',
      stroke: '#d6eaf8',
      'stroke-width': 1.4,
    }),
  );
  threeViewSvg.appendChild(
    svgEl('ellipse', {
      cx: fx,
      cy: fy - 2,
      rx: fuseHalfW * 1.05,
      ry: sideH * 0.95,
      fill: '#356a94',
      stroke: '#ffffff',
      'stroke-width': 1.6,
    }),
  );
  threeViewSvg.appendChild(
    svgEl('text', { x: 14, y: 306, fill: '#c7d6e3', 'font-size': 11 }, `翼展 ${spanM.toFixed(1)} m ｜ 總重 ${Math.round(perf.weight.total_mass_kg)} kg ｜ 翼負荷 ${perf.wing_loading_kg_m2.toFixed(0)} kg/m²`),
  );
}

function renderSpeedCurve(perf: PerformanceResult): void {
  curveSvg.replaceChildren();
  const W = 460;
  const H = 320;
  const pad = { top: 20, right: 20, bottom: 42, left: 52 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const minSpd = 350;
  const maxSpd = 760;
  const maxAlt = 11000;
  const xOf = (spd: number) => pad.left + ((Math.max(minSpd, Math.min(maxSpd, spd)) - minSpd) / (maxSpd - minSpd)) * plotW;
  const yOf = (alt: number) => pad.top + plotH - (Math.max(0, Math.min(maxAlt, alt)) / maxAlt) * plotH;

  curveSvg.appendChild(svgEl('rect', { x: pad.left, y: pad.top, width: plotW, height: plotH, fill: '#ffffff', stroke: '#cbd4dc' }));
  for (let alt = 0; alt <= 10000; alt += 2000) {
    const y = yOf(alt);
    curveSvg.appendChild(svgEl('line', { x1: pad.left, y1: y, x2: pad.left + plotW, y2: y, stroke: '#e8eef2' }));
    curveSvg.appendChild(svgEl('text', { x: pad.left - 6, y: y + 4, 'text-anchor': 'end', 'font-size': 10, fill: '#5a6570' }, `${alt / 1000} km`));
  }
  for (let spd = 400; spd <= 750; spd += 50) {
    const x = xOf(spd);
    curveSvg.appendChild(svgEl('line', { x1: x, y1: pad.top, x2: x, y2: pad.top + plotH, stroke: '#e8eef2' }));
    curveSvg.appendChild(svgEl('text', { x, y: H - 22, 'text-anchor': 'middle', 'font-size': 10, fill: '#5a6570' }, `${spd}`));
  }
  curveSvg.appendChild(svgEl('text', { x: pad.left + plotW / 2, y: H - 6, 'text-anchor': 'middle', 'font-size': 11, fill: '#5a6570' }, '平飛極速 (km/h)'));

  // 疊加當年對手速度帶
  const band = OPPONENT_BANDS[year];
  curveTitle.textContent = `極速—高度曲線（疊加 ${band.label}）`;
  const bandPts = [
    ...band.speed_by_alt_kmh.map((p) => `${xOf(p.min_kmh).toFixed(1)},${yOf(p.altitude_m).toFixed(1)}`),
    ...[...band.speed_by_alt_kmh].reverse().map((p) => `${xOf(p.max_kmh).toFixed(1)},${yOf(p.altitude_m).toFixed(1)}`),
  ].join(' ');
  curveSvg.appendChild(svgEl('polygon', { points: bandPts, fill: 'rgba(166, 50, 38, 0.16)', stroke: 'rgba(166, 50, 38, 0.45)', 'stroke-dasharray': '4 3' }));

  // 本機速度曲線
  const linePts = perf.curve.map((p) => `${xOf(p.speed_kmh).toFixed(1)},${yOf(p.altitude_m).toFixed(1)}`).join(' ');
  curveSvg.appendChild(svgEl('polyline', { points: linePts, fill: 'none', stroke: '#17344d', 'stroke-width': 2.8 }));
}

function renderSnowball(perf: PerformanceResult): void {
  snowballSvg.replaceChildren();
  const w = perf.weight;
  const baseMass = w.total_mass_kg - w.body_mass_kg;
  const r0 = Math.max(12, Math.min(34, (baseMass / 4500) * 34));
  const r1 = Math.max(16, Math.min(44, (w.total_mass_kg / 4500) * 44));

  snowballSvg.appendChild(svgEl('line', { x1: 20, y1: 92, x2: 260, y2: 92, stroke: '#cbd4dc', 'stroke-width': 2 }));
  snowballSvg.appendChild(svgEl('circle', { cx: 65, cy: 92 - r0, r: r0, fill: '#dce7f0', stroke: '#497496', 'stroke-width': 1.5 }));
  snowballSvg.appendChild(svgEl('text', { x: 65, y: 92 - r0 + 4, 'text-anchor': 'middle', 'font-size': 10, fill: '#17344d' }, `${Math.round(baseMass)}`));
  snowballSvg.appendChild(svgEl('text', { x: 138, y: 60, 'text-anchor': 'middle', 'font-size': 12, fill: '#497496' }, `×${w.growth_factor.toFixed(2)} →`));
  snowballSvg.appendChild(svgEl('circle', { cx: 210, cy: 92 - r1, r: r1, fill: '#17344d', stroke: '#0f2233', 'stroke-width': 1.8 }));
  snowballSvg.appendChild(svgEl('text', { x: 210, y: 92 - r1 + 4, 'text-anchor': 'middle', 'font-size': 11, fill: '#ffffff', 'font-weight': 700 }, `${Math.round(w.total_mass_kg)}`));

  snowballNote.textContent = `每多加 100 kg 裝備或油料，經 ${w.iterations} 輪重量螺旋後實增 ${Math.round(w.growth_factor * 100)} kg 總重。`;
}

function update(): void {
  const engine = getEngineById(engineSelect.value);
  engineNote.textContent = `${engine.notes}（臨界高度 ${engine.critical_altitude_m} m，重 ${engine.mass_kg} kg）`;

  const design: FighterDesign = {
    engine_id: engine.id,
    wing_area_m2: Number(wingAreaEl.value),
    wing_thickness_ratio: Number(wingTcEl.value),
    fuel_mass_kg: Number(fuelMassEl.value),
    armament_mass_kg: Number(armMassEl.value),
    armor_mass_kg: Number(armorMassEl.value),
    growth_margin_ratio: Number(growthEl.value),
  };

  (document.getElementById('wing-area-val') as HTMLOutputElement).textContent = `${design.wing_area_m2.toFixed(1)} m²`;
  (document.getElementById('wing-tc-val') as HTMLOutputElement).textContent = `${(design.wing_thickness_ratio * 100).toFixed(1)}%`;
  (document.getElementById('fuel-mass-val') as HTMLOutputElement).textContent = `${design.fuel_mass_kg} kg`;
  (document.getElementById('armament-mass-val') as HTMLOutputElement).textContent = `${design.armament_mass_kg} kg`;
  (document.getElementById('armor-mass-val') as HTMLOutputElement).textContent = `${design.armor_mass_kg} kg`;
  (document.getElementById('growth-margin-val') as HTMLOutputElement).textContent = `${Math.round(design.growth_margin_ratio * 100)}%`;

  const perf = evaluatePerformance(design, engine);
  renderThreeView(design, engine, perf);
  renderSpeedCurve(perf);
  renderSnowball(perf);

  const cards = [
    { label: '最大極速', value: `${perf.max_speed_kmh.toFixed(0)} km/h @ ${perf.max_speed_altitude_m} m` },
    { label: '海平面爬升率', value: `${perf.sea_level_climb_ms.toFixed(1)} m/s` },
    { label: '簡化航程', value: `${Math.round(perf.range_km)} km` },
    { label: '翼負荷', value: `${perf.wing_loading_kg_m2.toFixed(1)} kg/m²` },
    { label: '實用升限', value: `${Math.round(perf.service_ceiling_m)} m` },
    { label: '總重 / 結構重', value: `${Math.round(perf.weight.total_mass_kg)} / ${Math.round(perf.weight.structure_mass_kg)} kg` },
  ];
  metricsGrid.replaceChildren(
    ...cards.map((c) => {
      const div = document.createElement('div');
      div.className = 'metric-card';
      const l = document.createElement('div');
      l.className = 'label';
      l.textContent = c.label;
      const v = document.createElement('div');
      v.className = 'value';
      v.textContent = c.value;
      div.append(l, v);
      return div;
    }),
  );

  const evals = evaluateMissions(design, perf, year);
  missionsGrid.replaceChildren(
    ...evals.map((ev) => {
      const card = document.createElement('div');
      card.className = `mission-card ${ev.passed ? 'pass' : 'fail'}`;
      const head = document.createElement('div');
      head.className = 'mission-head';
      const title = document.createElement('strong');
      title.textContent = `${year} ${ev.name}`;
      const badge = document.createElement('span');
      badge.className = `badge ${ev.passed ? 'pass' : 'fail'}`;
      badge.textContent = ev.passed ? '合格' : '不合格';
      head.append(title, badge);
      card.appendChild(head);
      if (ev.passed) {
        const p = document.createElement('p');
        p.className = 'note';
        p.textContent = '符合當年任務全部硬性門檻。';
        card.appendChild(p);
      } else {
        const ul = document.createElement('ul');
        ul.className = 'reasons';
        for (const r of ev.failure_reasons) {
          const li = document.createElement('li');
          li.textContent = r;
          ul.appendChild(li);
        }
        card.appendChild(ul);
      }
      return card;
    }),
  );
}

for (const eng of ENGINE_CATALOG) {
  const opt = document.createElement('option');
  opt.value = eng.id;
  opt.textContent = `${eng.year_available} ${eng.name}`;
  engineSelect.appendChild(opt);
}
engineSelect.value = 'eng-1943-2stage-v12';

for (const btn of document.querySelectorAll<HTMLButtonElement>('.year-toggle button')) {
  btn.addEventListener('click', () => {
    year = Number(btn.dataset.year) as InspectionYear;
    for (const b of document.querySelectorAll('.year-toggle button')) b.classList.remove('active');
    btn.classList.add('active');
    update();
  });
}

for (const el of [engineSelect, wingAreaEl, wingTcEl, fuelMassEl, armMassEl, armorMassEl, growthEl]) {
  el.addEventListener('input', update);
}

update();
