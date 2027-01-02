import aircraftJson from '../research/aircraft-ww2.json';
import routesJson from '../content/hump-routes.json';
import periodsJson from '../content/hump-periods.json';
import { filterPlayableAircraft } from '../core/shared/catalog.ts';
import { kgToMetricTons, kgToShortTons } from '../core/shared/units.ts';
import type { AircraftRecord, PlayableAircraft } from '../core/shared/types.ts';
import { simulateHumpFlight, type HumpFlightResult, type HumpRoute } from '../core/hump/flight.ts';
import {
  simulateHumpMonth,
  type HumpMonthSummary,
  type HumpPeriodSpec,
  type WeatherMinimum,
} from '../core/hump/campaign.ts';

type WeightUnit = 'kg' | 'short_ton' | 'metric_ton';
type AppMode = 'single' | 'monthly';

const SVG_NS = 'http://www.w3.org/2000/svg';
const playableAircraft: PlayableAircraft[] = filterPlayableAircraft(
  aircraftJson.aircraft as unknown as AircraftRecord[],
);
const routes: HumpRoute[] = routesJson.routes as unknown as HumpRoute[];
const periods: HumpPeriodSpec[] = periodsJson.periods as unknown as HumpPeriodSpec[];

let unit: WeightUnit = 'kg';
let mode: AppMode = 'single';

const viewSingle = document.getElementById('view-single') as HTMLElement;
const viewMonthly = document.getElementById('view-monthly') as HTMLElement;

// === Single-flight elements ===
const aircraftSelect = document.getElementById('aircraft-select') as HTMLSelectElement;
const routeSelect = document.getElementById('route-select') as HTMLSelectElement;
const routeNote = document.getElementById('route-note') as HTMLParagraphElement;
const cargoSlider = document.getElementById('cargo-slider') as HTMLInputElement;
const fuelSlider = document.getElementById('fuel-slider') as HTMLInputElement;
const altSlider = document.getElementById('alt-slider') as HTMLInputElement;
const windSlider = document.getElementById('wind-slider') as HTMLInputElement;
const icingSlider = document.getElementById('icing-slider') as HTMLInputElement;
const statusBanner = document.getElementById('status-banner') as HTMLDivElement;
const profileSvg = document.getElementById('profile-svg') as unknown as SVGSVGElement;
const metricsGrid = document.getElementById('metrics-grid') as HTMLElement;

// === Monthly-command elements ===
const periodSelect = document.getElementById('period-select') as HTMLSelectElement;
const seedInput = document.getElementById('seed-input') as HTMLInputElement;
const periodNote = document.getElementById('period-note') as HTMLParagraphElement;
const tempoSlider = document.getElementById('tempo-slider') as HTMLInputElement;
const wxMinSelect = document.getElementById('wx-min-select') as HTMLSelectElement;
const payloadSlider = document.getElementById('payload-slider') as HTMLInputElement;
const maintSlider = document.getElementById('maint-slider') as HTMLInputElement;
const restSlider = document.getElementById('rest-slider') as HTMLInputElement;
const monthlyBanner = document.getElementById('monthly-summary-banner') as HTMLDivElement;
const monthlyMetrics = document.getElementById('monthly-metrics') as HTMLElement;
const monthlySvg = document.getElementById('monthly-svg') as unknown as SVGSVGElement;
const monthlyLogBody = document.getElementById('monthly-log-body') as HTMLTableSectionElement;

function formatWeight(kg: number): string {
  if (unit === 'short_ton') return `${kgToShortTons(kg).toFixed(1)} 短噸`;
  if (unit === 'metric_ton') return `${kgToMetricTons(kg).toFixed(1)} 公噸`;
  return `${Math.round(kg).toLocaleString('en-US')} kg`;
}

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

function renderCards(
  container: HTMLElement,
  cards: Array<{ label: string; value: string; warn?: boolean }>,
): void {
  container.replaceChildren(
    ...cards.map((c) => {
      const div = document.createElement('div');
      div.className = c.warn ? 'metric-card warn' : 'metric-card';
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
}

function renderSingleSvg(route: HumpRoute, res: HumpFlightResult): void {
  profileSvg.replaceChildren();
  const W = 960;
  const H = 400;
  const pad = { top: 24, right: 28, bottom: 52, left: 62 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const maxDist = route.distance_km;
  const maxAlt = 8500;
  const xOf = (d: number) => pad.left + (d / maxDist) * plotW;
  const yOf = (m: number) => pad.top + plotH - (Math.max(0, Math.min(maxAlt, m)) / maxAlt) * plotH;

  profileSvg.appendChild(svgEl('rect', { x: pad.left, y: pad.top, width: plotW, height: plotH, fill: '#f9f6ee', stroke: '#d5ccb8' }));
  for (let alt = 0; alt <= 8000; alt += 2000) {
    const y = yOf(alt);
    profileSvg.appendChild(svgEl('line', { x1: pad.left, y1: y, x2: pad.left + plotW, y2: y, stroke: '#e2dac8', 'stroke-dasharray': '3 3' }));
    profileSvg.appendChild(svgEl('text', { x: pad.left - 8, y: y + 4, 'text-anchor': 'end', 'font-size': 11, fill: '#655f54' }, `${alt} m`));
  }
  for (let d = 0; d <= maxDist; d += 100) {
    const x = xOf(d);
    profileSvg.appendChild(svgEl('line', { x1: x, y1: pad.top, x2: x, y2: pad.top + plotH, stroke: '#ebe5d7' }));
    profileSvg.appendChild(svgEl('text', { x, y: H - 28, 'text-anchor': 'middle', 'font-size': 11, fill: '#655f54' }, `${d} km`));
  }

  if (res.segments.length > 1) {
    const segW = (route.segment_km / maxDist) * plotW;
    for (const seg of res.segments) {
      if (seg.engine_out_fatal) {
        profileSvg.appendChild(svgEl('rect', { x: xOf(seg.dist_km) - segW / 2, y: pad.top, width: Math.max(2, segW + 0.5), height: plotH, fill: 'rgba(169, 50, 38, 0.22)' }));
      }
    }
  }

  const terrainPts = [
    `${xOf(0)},${yOf(0)}`,
    ...route.segments.map((s) => `${xOf(s.dist_km).toFixed(1)},${yOf(s.terrain_peak_m).toFixed(1)}`),
    `${xOf(maxDist)},${yOf(0)}`,
  ].join(' ');
  profileSvg.appendChild(svgEl('polygon', { points: terrainPts, fill: '#7d7463', opacity: '0.88' }));

  if (res.segments.length > 0) {
    const ceilPts = res.segments.map((s) => `${xOf(s.dist_km).toFixed(1)},${yOf(s.max_ceiling_m).toFixed(1)}`).join(' ');
    profileSvg.appendChild(svgEl('polyline', { points: ceilPts, fill: 'none', stroke: '#5d7b93', 'stroke-width': 1.8, 'stroke-dasharray': '6 4' }));
    const trajPts = res.segments.map((s) => `${xOf(s.dist_km).toFixed(1)},${yOf(s.flight_alt_m).toFixed(1)}`).join(' ');
    profileSvg.appendChild(svgEl('polyline', { points: trajPts, fill: 'none', stroke: res.success ? '#224b6e' : '#a93226', 'stroke-width': 2.8 }));
  }

  for (const lm of route.landmarks) {
    const x = xOf(lm.dist_km);
    profileSvg.appendChild(svgEl('line', { x1: x, y1: pad.top + plotH, x2: x, y2: pad.top + plotH + 6, stroke: '#24211c' }));
    profileSvg.appendChild(svgEl('text', { x, y: H - 10, 'text-anchor': 'middle', 'font-size': 10, fill: '#24211c' }, lm.label.split(' ')[0]));
  }
}

function updateSingle(): void {
  const aircraft = playableAircraft[aircraftSelect.selectedIndex] ?? playableAircraft[0];
  const route = routes[routeSelect.selectedIndex] ?? routes[0];
  routeNote.textContent = `${route.era_note}（最高地形 ${route.max_terrain_m} m）`;

  const cargoKg = Number(cargoSlider.value);
  const fuelKg = Number(fuelSlider.value);
  const targetAltM = Number(altSlider.value);
  const windKmh = Number(windSlider.value);
  const icingPct = Number(icingSlider.value);

  (document.getElementById('cargo-val') as HTMLOutputElement).textContent = formatWeight(cargoKg);
  (document.getElementById('fuel-val') as HTMLOutputElement).textContent = formatWeight(fuelKg);
  (document.getElementById('alt-val') as HTMLOutputElement).textContent = `${targetAltM} m`;
  (document.getElementById('wind-val') as HTMLOutputElement).textContent =
    windKmh === 0 ? '無風' : windKmh > 0 ? `順風 +${windKmh} km/h` : `逆風 ${windKmh} km/h`;
  (document.getElementById('icing-val') as HTMLOutputElement).textContent = `${icingPct}%`;

  const res = simulateHumpFlight(aircraft, route, {
    cargo_kg: cargoKg,
    fuel_kg: fuelKg,
    target_cruise_alt_m: targetAltM,
    wind_kmh: windKmh,
    icing_severity: icingPct / 100,
  });

  statusBanner.className = `status-banner ${res.success ? 'ok' : 'fail'}`;
  statusBanner.textContent = res.success
    ? `任務成功：安全飛越${route.short_name}，淨運補 ${formatWeight(res.net_delivered_kg)}（單發致命區 ${res.fatal_engine_out_km} km）`
    : `任務失敗：${res.failure_reason ?? '未知原因'}`;

  renderSingleSvg(route, res);
  renderCards(metricsGrid, [
    { label: '淨運補量（卸貨 − 昆明加油）', value: formatWeight(res.net_delivered_kg), warn: res.net_delivered_kg <= 0 },
    { label: '起飛總重 / MTOW', value: `${formatWeight(res.takeoff_weight_kg)} / ${formatWeight(aircraft.mtow_kg)}`, warn: res.takeoff_weight_kg > aircraft.mtow_kg },
    { label: '去程耗油 / 抵昆明剩油', value: `${formatWeight(res.fuel_burned_kg)} / ${formatWeight(res.fuel_remaining_kg)}` },
    { label: '昆明加注回程油', value: formatWeight(res.kunming_refuel_kg) },
    { label: '飛行時間', value: `${res.flight_time_h.toFixed(2)} 小時` },
    { label: '最小離地淨空', value: `${Math.round(res.min_clearance_m)} m`, warn: res.min_clearance_m < 150 },
    { label: '單發致命危險區長度', value: `${res.fatal_engine_out_km} km`, warn: res.fatal_engine_out_km > 0 },
  ]);
}

function renderMonthlySvg(summary: HumpMonthSummary): void {
  monthlySvg.replaceChildren();
  const W = 960;
  const H = 320;
  const pad = { top: 20, right: 44, bottom: 36, left: 62 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const n = summary.days.length;
  const maxDayKg = Math.max(1000, ...summary.days.map((d) => d.net_delivered_kg));
  const barStep = plotW / n;

  monthlySvg.appendChild(svgEl('rect', { x: pad.left, y: pad.top, width: plotW, height: plotH, fill: '#f9f6ee', stroke: '#d5ccb8' }));

  summary.days.forEach((d, idx) => {
    const x = pad.left + idx * barStep;
    if (d.weather.condition === 'storm') {
      monthlySvg.appendChild(svgEl('rect', { x, y: pad.top, width: barStep, height: plotH, fill: 'rgba(169, 50, 38, 0.14)' }));
    }
    const barH = (d.net_delivered_kg / maxDayKg) * (plotH - 12);
    monthlySvg.appendChild(
      svgEl('rect', {
        x: x + 3,
        y: pad.top + plotH - barH,
        width: Math.max(4, barStep - 6),
        height: barH,
        fill: '#224b6e',
        opacity: '0.85',
      }),
    );
    if ((idx + 1) % 5 === 0 || idx === 0 || idx === n - 1) {
      monthlySvg.appendChild(svgEl('text', { x: x + barStep / 2, y: H - 12, 'text-anchor': 'middle', 'font-size': 10, fill: '#655f54' }, `第${d.day}日`));
    }
  });

  // 疲勞度折線（右軸 0..100%）
  const fatiguePts = summary.days
    .map((d, idx) => {
      const x = pad.left + idx * barStep + barStep / 2;
      const y = pad.top + plotH - d.crew_fatigue * plotH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  monthlySvg.appendChild(svgEl('polyline', { points: fatiguePts, fill: 'none', stroke: '#a93226', 'stroke-width': 2.2, 'stroke-dasharray': '5 3' }));

  monthlySvg.appendChild(svgEl('text', { x: pad.left - 8, y: pad.top + 10, 'text-anchor': 'end', 'font-size': 10, fill: '#655f54' }, formatWeight(maxDayKg)));
  monthlySvg.appendChild(svgEl('text', { x: pad.left + plotW + 6, y: pad.top + 10, 'font-size': 10, fill: '#a93226' }, '疲勞 100%'));
}

function updateMonthly(): void {
  const period = periods[periodSelect.selectedIndex] ?? periods[0];
  const seed = Math.floor(Number(seedInput.value)) || 194307;
  const tempo = Number(tempoSlider.value);
  const wxMin = wxMinSelect.value as WeatherMinimum;
  const payloadRatio = Number(payloadSlider.value);
  const maintEffort = Number(maintSlider.value);
  const restLevel = Number(restSlider.value);

  (document.getElementById('tempo-val') as HTMLOutputElement).textContent = `${Math.round(tempo * 100)}%`;
  (document.getElementById('payload-val') as HTMLOutputElement).textContent = `${Math.round(payloadRatio * 100)}%`;
  (document.getElementById('maint-val') as HTMLOutputElement).textContent = `${Math.round(maintEffort * 100)}%`;
  (document.getElementById('rest-val') as HTMLOutputElement).textContent = `${Math.round(restLevel * 100)}%`;
  periodNote.textContent = `機隊 ${period.fleet_total} 架、日容量上限 ${period.base_sortie_cap_per_day} 架次；史實同月淨運補 ${period.historical_net_short_tons.toLocaleString('en-US')} 短噸。`;

  const summary = simulateHumpMonth(
    period,
    {
      sortie_tempo: tempo,
      weather_minimum: wxMin,
      payload_ratio: payloadRatio,
      maintenance_effort: maintEffort,
      crew_rest_level: restLevel,
    },
    seed,
  );

  // SPEC §5.4：多指標並列、不合併總分；傷亡以平實文字呈現
  monthlyBanner.className = 'status-banner';
  monthlyBanner.textContent = `${period.label}結算：完成 ${summary.total_sorties.toLocaleString('en-US')} 架次，淨運補 ${formatWeight(summary.total_net_kg)}；本月損失 ${summary.aircraft_lost} 架飛機，共 ${summary.casualties} 名機組員傷亡。`;

  renderCards(monthlyMetrics, [
    { label: '本月淨運補量（史實對照 ' + period.historical_net_short_tons.toLocaleString('en-US') + ' 短噸）', value: formatWeight(summary.total_net_kg) },
    { label: '損失飛機', value: `${summary.aircraft_lost} 架` },
    { label: '機組傷亡人數', value: `${summary.casualties} 人` },
    { label: '每千短噸代價', value: `${summary.casualties_per_1000_short_tons.toFixed(2)} 人 / 千短噸` },
    { label: '月底機組疲勞 / 維修積欠', value: `${Math.round(summary.ending_state.crew_fatigue * 100)}% / ${summary.ending_state.maintenance_debt.toFixed(1)}` },
  ]);

  renderMonthlySvg(summary);

  const wxLabel: Record<string, string> = { clear: '晴朗', marginal: '邊緣', storm: '暴風雨' };
  monthlyLogBody.replaceChildren(
    ...summary.days.map((d) => {
      const tr = document.createElement('tr');
      const cells = [
        `${d.day}`,
        `${wxLabel[d.weather.condition]} (${d.weather.wind_kmh} km/h)`,
        `${d.available_aircraft}`,
        `${d.sorties_flown}`,
        formatWeight(d.net_delivered_kg),
        `${Math.round(d.crew_fatigue * 100)}%`,
        d.maintenance_debt.toFixed(1),
        d.aircraft_lost > 0 ? `損機 ${d.aircraft_lost} 架，傷亡 ${d.casualties} 人` : '無',
      ];
      for (const text of cells) {
        const td = document.createElement('td');
        td.textContent = text;
        tr.appendChild(td);
      }
      return tr;
    }),
  );
}

function update(): void {
  if (mode === 'single') updateSingle();
  else updateMonthly();
}

// 初始化選單
for (const ac of playableAircraft) {
  const opt = document.createElement('option');
  opt.value = ac.id;
  opt.textContent = `${ac.name}（MTOW ${ac.mtow_kg} kg）`;
  aircraftSelect.appendChild(opt);
}
for (const r of routes) {
  const opt = document.createElement('option');
  opt.value = r.id;
  opt.textContent = `${r.short_name}（${r.distance_km} km，峰高 ${r.max_terrain_m} m）`;
  routeSelect.appendChild(opt);
}
routeSelect.selectedIndex = 1;

for (const p of periods) {
  const opt = document.createElement('option');
  opt.value = p.id;
  opt.textContent = p.label;
  periodSelect.appendChild(opt);
}

periodSelect.addEventListener('change', () => {
  const p = periods[periodSelect.selectedIndex];
  if (p) {
    tempoSlider.value = String(p.default_command.sortie_tempo);
    wxMinSelect.value = p.default_command.weather_minimum;
    payloadSlider.value = String(p.default_command.payload_ratio);
    maintSlider.value = String(p.default_command.maintenance_effort);
    restSlider.value = String(p.default_command.crew_rest_level);
  }
  updateMonthly();
});

for (const btn of document.querySelectorAll<HTMLButtonElement>('.mode-toggle button')) {
  btn.addEventListener('click', () => {
    mode = btn.dataset.mode as AppMode;
    for (const b of document.querySelectorAll('.mode-toggle button')) {
      const active = b === btn;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
    }
    viewSingle.classList.toggle('hidden', mode !== 'single');
    viewMonthly.classList.toggle('hidden', mode !== 'monthly');
    update();
  });
}

for (const btn of document.querySelectorAll<HTMLButtonElement>('.unit-toggle button')) {
  btn.addEventListener('click', () => {
    unit = btn.dataset.unit as WeightUnit;
    for (const b of document.querySelectorAll('.unit-toggle button')) b.classList.remove('active');
    btn.classList.add('active');
    update();
  });
}

for (const el of [aircraftSelect, routeSelect, cargoSlider, fuelSlider, altSlider, windSlider, icingSlider]) {
  el.addEventListener('input', updateSingle);
}
for (const el of [seedInput, tempoSlider, wxMinSelect, payloadSlider, maintSlider, restSlider]) {
  el.addEventListener('input', updateMonthly);
}

update();
