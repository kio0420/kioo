import './style.css';
import {
  computeDailySupply,
  computeMaxRangeKm,
  evaluateScenario,
  runCampaignSimulation,
  sampleDeliveryCurve,
  type AttritionSpec,
  type DepotSpec,
  type ForageSpec,
  type MarchOrder,
  type PlanBounds,
  type PlayerPlan,
  type ScenarioObjective,
  type SeasonPeriod,
  type SimulationResult,
  type TransportSpec,
} from '../core/index';
import { drawSupplyLineCanvas } from './convoy-canvas';
import { renderCurveChartSvg, type CurveSeries } from './curve-chart';
import { renderGuideView } from './guide-view';
import { renderSimulationChartSvg } from './sim-chart';

import campaign1812 from '../content/campaigns/1812-russia.json';
import campaignNorthAfrica from '../content/campaigns/1941-north-africa.json';
import campaignImphal from '../content/campaigns/1944-imphal.json';
import scenariosData from '../content/scenarios.json';
import sourcesData from '../content/sources.json';

interface CampaignSimulationSpec {
  routeLengthKm: number;
  demandPerTroopKg: number;
  forage: ForageSpec;
  depot: DepotSpec;
  attrition: AttritionSpec;
  baseThroughput: {
    capKgPerDay: number | null;
    inflowEfficiency: number;
    capLabel?: string;
    inflowLabel?: string;
  };
  defaultDepotDistancesKm: number[];
  defaultOrders: MarchOrder[];
  seasons?: SeasonPeriod[];
}

interface CampaignData {
  id: string;
  name: string;
  yearLabel: string;
  summary: string;
  route: {
    depotLabel: string;
    frontLabel: string;
    defaultDistanceKm: number;
    minDistanceKm: number;
    maxDistanceKm: number;
    landmarks: Array<{ label: string; distanceKm: number }>;
  };
  transport: TransportSpec & {
    label: string;
    selfConsumptionLabel: string;
    cargoLabel: string;
    parameterNotes: string;
  };
  force: {
    troopCount: number;
    dailyDemandKg: number;
    dailyForageKg: number;
    bottleneckSummary: string;
  };
  simulation: CampaignSimulationSpec;
  historicalOutcome: {
    humanCostSummary: string;
    sourceIds: Array<string | null>;
  };
  controversies: Array<{
    topic: string;
    positions: string[];
    sourceIds: Array<string | null>;
  }>;
  sourceIds: Array<string | null>;
}

interface SourceRecord {
  id: string;
  title: string;
  author: string;
  year: number | null;
  type: string;
  url: string;
  accessedDate: string;
  location: string;
  notes: string;
}

interface ScenarioData {
  id: string;
  campaignId: string;
  title: string;
  subtitle: string;
  dilemma: string;
  defaultPlan: PlayerPlan;
  bounds: PlanBounds;
  objective: ScenarioObjective;
}

const CAMPAIGNS: readonly CampaignData[] = [
  campaign1812 as CampaignData,
  campaignNorthAfrica as CampaignData,
  campaignImphal as CampaignData,
];

const SCENARIOS: readonly ScenarioData[] = scenariosData.scenarios as ScenarioData[];

const SERIES_COLORS: Record<string, string> = {
  '1812-russia': '#faff69',
  '1941-north-africa': '#3b82f6',
  '1944-imphal': '#ef4444',
};

const SOURCE_MAP = new Map<string, SourceRecord>(
  (sourcesData.sources as SourceRecord[]).map((s) => [s.id, s]),
);

const scenarioPlanById = new Map<string, PlayerPlan>(
  SCENARIOS.map((sc) => [sc.id, { ...sc.defaultPlan }]),
);

interface CampaignRuntime {
  distanceKm: number;
  transport: TransportSpec;
  depotCount: number;
  customDepotsKm: number[] | null;
  baseCapKgPerDay: number | null;
  inflowEfficiency: number;
  simDay: number;
}

function defaultRuntimeFor(c: CampaignData): CampaignRuntime {
  return {
    distanceKm: c.route.defaultDistanceKm,
    transport: {
      payloadKg: c.transport.payloadKg,
      burnPerKmKg: c.transport.burnPerKmKg,
      speedKmPerDay: c.transport.speedKmPerDay,
      turnaroundDays: c.transport.turnaroundDays,
      vehicleCount: c.transport.vehicleCount,
      availabilityRate: c.transport.availabilityRate,
    },
    depotCount: c.simulation.defaultDepotDistancesKm.length,
    customDepotsKm: [...c.simulation.defaultDepotDistancesKm],
    baseCapKgPerDay: c.simulation.baseThroughput.capKgPerDay,
    inflowEfficiency: c.simulation.baseThroughput.inflowEfficiency,
    simDay: 1,
  };
}

const runtimeById = new Map<string, CampaignRuntime>(
  CAMPAIGNS.map((c) => [c.id, defaultRuntimeFor(c)]),
);

let activeCampaignId = CAMPAIGNS[0].id;
let activeScenarioId = SCENARIOS[0].id;
let viewMode: 'challenge' | 'campaign' | 'single' | 'parallel' | 'guide' = 'campaign';
let curveMode: 'normalized' | 'absolute' = 'normalized';
let parallelRatio = 0.5;
let playing = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let simPlaying = false;
let simAccumulator = 0;
let phase = 0;
let lastTs = 0;

function esc(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtMass(kg: number): string {
  if (kg >= 1000) {
    return `${(kg / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })} t`;
  }
  return `${kg.toLocaleString('en-US', { maximumFractionDigits: 2 })} kg`;
}

function fmtKm(km: number): string {
  return `${km.toLocaleString('en-US', { maximumFractionDigits: 1 })} km`;
}

function fmtTroops(n: number): string {
  return `${Math.round(n).toLocaleString('en-US')} 人`;
}

function getActiveCampaign(): CampaignData {
  return CAMPAIGNS.find((c) => c.id === activeCampaignId) ?? CAMPAIGNS[0];
}

function getRuntime(id: string): CampaignRuntime {
  return runtimeById.get(id)!;
}

function resetCampaign(id: string): void {
  const c = CAMPAIGNS.find((item) => item.id === id);
  if (!c) return;
  runtimeById.set(id, defaultRuntimeFor(c));
}

function computeDepotPositions(c: CampaignData, rt: CampaignRuntime): number[] {
  if (rt.customDepotsKm !== null) return rt.customDepotsKm;
  if (rt.depotCount <= 0) return [];
  const peakTarget = Math.max(
    ...c.simulation.defaultOrders.map((o) => o.targetKm ?? 0),
    c.route.defaultDistanceKm,
  );
  const step = peakTarget / (rt.depotCount + 1);
  return Array.from({ length: rt.depotCount }, (_, i) => Math.round(step * (i + 1)));
}

function runActiveSimulation(c: CampaignData, rt: CampaignRuntime): SimulationResult {
  return runCampaignSimulation({
    routeLengthKm: c.simulation.routeLengthKm,
    initialTroops: c.force.troopCount,
    demandPerTroopKg: c.simulation.demandPerTroopKg,
    transport: rt.transport,
    forage: c.simulation.forage,
    depot: c.simulation.depot,
    attrition: c.simulation.attrition,
    baseThroughput: {
      capKgPerDay: rt.baseCapKgPerDay,
      inflowEfficiency: rt.inflowEfficiency,
    },
    depotDistancesKm: computeDepotPositions(c, rt),
    orders: c.simulation.defaultOrders,
    seasons: c.simulation.seasons,
  });
}

function renderSourceTags(ids: ReadonlyArray<string | null>): string {
  const unique = [...new Set(ids.filter((id): id is string => id !== null))];
  return unique
    .map((id) => {
      const src = SOURCE_MAP.get(id);
      if (!src) return '';
      const label = src.year ? `${src.author} (${src.year})` : src.author;
      return `<a class="source-tag" href="${esc(src.url)}" target="_blank" rel="noopener noreferrer" title="${esc(src.title)}">${esc(id)} · ${esc(label)}</a>`;
    })
    .join('');
}

function renderCampaignTabs(c: CampaignData): string {
  return `
    <div class="campaign-tabs" role="tablist" aria-label="選擇戰役">
      ${CAMPAIGNS.map((item) => {
        const itemRange = computeMaxRangeKm(getRuntime(item.id).transport);
        return `
          <button
            type="button"
            class="tab-btn"
            role="tab"
            aria-selected="${item.id === c.id ? 'true' : 'false'}"
            data-campaign="${esc(item.id)}"
          >
            <span class="tab-title">${esc(item.name)}</span>
            <span class="tab-meta">${esc(item.transport.label)} · 極限 ${Math.round(itemRange).toLocaleString('en-US')} km</span>
          </button>
        `;
      }).join('')}
    </div>
  `;
}

function renderHistorySection(c: CampaignData): string {
  const controversiesHtml = c.controversies
    .map(
      (ct) => `
      <div class="history-box">
        <h3>史學爭議：${esc(ct.topic)}</h3>
        <ul>
          ${ct.positions.map((pos) => `<li>${esc(pos)}</li>`).join('')}
        </ul>
        <div class="sources-list">${renderSourceTags(ct.sourceIds)}</div>
      </div>
    `,
    )
    .join('');

  return `
    <section class="card" aria-label="史料脈絡與人員代價">
      <div class="card-header">
        <h2 class="card-title">史料脈絡、瓶頸與人員代價</h2>
      </div>
      <div class="history-grid">
        <div class="history-box">
          <h3>人員損失與歷史結果</h3>
          <p>${esc(c.historicalOutcome.humanCostSummary)}</p>
          <p style="font-size:12px;color:var(--muted);">主要瓶頸：${esc(c.force.bottleneckSummary)}</p>
          <div class="sources-list">${renderSourceTags(c.historicalOutcome.sourceIds)}</div>
        </div>
        <div class="history-box">
          <h3>運具參數依據</h3>
          <p>${esc(c.transport.parameterNotes)}</p>
          <div class="sources-list">${renderSourceTags(c.sourceIds)}</div>
        </div>
        ${controversiesHtml}
      </div>
    </section>
  `;
}

const ACTION_LABELS: Record<string, string> = {
  advance: '推進中',
  hold: '原地停留（消耗當地存糧）',
  retreat: '撤退中（行經已耗竭路線）',
};

const BOTTLENECK_LABELS: Record<string, string> = {
  none: '無',
  range: '單段距離超過極限（斷鏈）',
  fleet: '運具與妥善率上限',
  base_cap: '後方基地／港口與抵達率上限',
};

function renderCampaignSimView(): string {
  const c = getActiveCampaign();
  const rt = getRuntime(c.id);
  const sim = runActiveSimulation(c, rt);
  const totalDays = sim.days.length;
  const clampedDay = Math.min(totalDays, Math.max(1, rt.simDay));
  rt.simDay = clampedDay;
  const snap = sim.days[clampedDay - 1];
  const depots = computeDepotPositions(c, rt);

  const capLabel = c.simulation.baseThroughput.capLabel ?? '後方基地每日吞吐上限';
  const inflowLabel = c.simulation.baseThroughput.inflowLabel ?? '後方補給抵達率';
  const hasCap = c.simulation.baseThroughput.capKgPerDay !== null;
  const defaultCap = c.simulation.baseThroughput.capKgPerDay ?? 2000000;

  const maxVehicles = Math.round(c.transport.vehicleCount * 2);
  const minVehicles = Math.max(100, Math.round(c.transport.vehicleCount * 0.2));

  const statusText = snap.chainBroken
    ? `<strong>第 ${snap.day} 天（${ACTION_LABELS[snap.action]}）· 補給鏈中斷</strong>：最長單段 ${fmtKm(snap.longestLegKm)} ≥ 極限距離 ${fmtKm(snap.effectiveMaxRangeKm)}，當日補給送達為 <strong>0</strong>。`
    : `<strong>第 ${snap.day} 天（${ACTION_LABELS[snap.action]}）</strong>：位置 ${fmtKm(snap.positionKm)}，啟用中繼站 ${snap.activeDepotCount} 座（守軍 ${fmtTroops(snap.garrisonTroops)}），瓶頸：${BOTTLENECK_LABELS[snap.bottleneck]}。`;

  return `
    ${renderCampaignTabs(c)}

    <section class="card" aria-label="戰役逐日動態模擬">
      <div class="card-header">
        <div>
          <h2 class="card-title">${esc(c.name)}｜M1 逐日模擬（就地耗竭・中繼站・缺糧連鎖）</h2>
          <p class="subtitle" style="margin-top:4px;font-size:13px;">${esc(c.summary)}</p>
        </div>
        <div class="legend">
          <span class="legend-item"><span class="swatch swatch-cargo"></span>淨送物資</span>
          <span class="legend-item"><span class="swatch swatch-self"></span>往返自耗</span>
          <span class="legend-item"><span class="swatch" style="background:#3b82f6;"></span>中繼站</span>
          <span class="legend-item"><span class="swatch" style="background:#22c55e;"></span>當地剩餘存糧</span>
          <button type="button" class="btn btn-primary" id="toggle-sim-play">${simPlaying ? '暫停推進' : '播放戰役'}</button>
          <button type="button" class="btn btn-ghost" id="reset-btn">重設基準</button>
        </div>
      </div>

      <div class="canvas-wrap">
        <canvas class="convoy-canvas" id="sim-canvas" aria-label="${esc(c.name)} 逐日補給線動畫"></canvas>
      </div>

      <div class="status-banner ${snap.chainBroken || snap.shortfallRatio > 0.4 ? 'is-collapsed' : ''}" role="status" aria-live="polite">
        <span>${statusText}</span>
        <span style="font-family:var(--font-mono);font-size:12px;">第 ${snap.day} / ${totalDays} 天</span>
      </div>

      <label class="control" style="margin-top:14px;">
        <span class="control-top">
          <span>戰役時間軸（拖曳檢視每日狀態）</span>
          <span class="control-val">第 ${snap.day} 天 · ${fmtKm(snap.positionKm)}</span>
        </span>
        <input type="range" id="ctrl-sim-day" min="1" max="${totalDays}" step="1" value="${clampedDay}" />
      </label>

      <div class="metrics-grid">
        <div class="metric">
          <div class="metric-label">當日前線兵力（初期 ${fmtTroops(sim.summary.initialTroops)}）</div>
          <div class="metric-value ${snap.frontTroops < sim.summary.initialTroops * 0.4 ? 'is-danger' : ''}">${fmtTroops(snap.frontTroops)}</div>
          <div class="metric-sub">含守軍 ${fmtTroops(snap.totalTroops)} · 累計損耗 ${fmtTroops(snap.cumulativeTroopLoss)}</div>
        </div>
        <div class="metric">
          <div class="metric-label">當日補給送達 ＋ 就地徵集</div>
          <div class="metric-value ${snap.dailyDeliveryKg === 0 ? 'is-danger' : ''}">${fmtMass(snap.dailyDeliveryKg + snap.dailyForageKg)}</div>
          <div class="metric-sub">車隊 ${fmtMass(snap.dailyDeliveryKg)} ＋ 徵集 ${fmtMass(snap.dailyForageKg)}（當地剩 ${fmtMass(snap.localCellStockKg)}）</div>
        </div>
        <div class="metric">
          <div class="metric-label">當日短缺（需求 ${fmtMass(snap.dailyDemandKg)}）</div>
          <div class="metric-value ${snap.dailyShortfallKg > 0 ? 'is-danger' : 'is-ok'}">${snap.dailyShortfallKg > 0 ? `-${fmtMass(snap.dailyShortfallKg)}` : '0 kg'}</div>
          <div class="metric-sub">短缺率 ${Math.round(snap.shortfallRatio * 100)}% · 剩餘運具 ${Math.round(snap.currentVehicles).toLocaleString('en-US')}</div>
        </div>
        <div class="metric">
          <div class="metric-label">全役最終結果（第 ${totalDays} 天）</div>
          <div class="metric-value ${sim.summary.survivalRatio < 0.4 ? 'is-danger' : ''}">${Math.round(sim.summary.survivalRatio * 100)}% 殘存</div>
          <div class="metric-sub">最終前線 ${fmtTroops(sim.summary.finalFrontTroops)} · 首次斷鏈 ${sim.summary.firstChainBreakDay ? `第 ${sim.summary.firstChainBreakDay} 天` : '未斷鏈'}</div>
        </div>
      </div>

      <div class="curve-layout" style="margin-top:18px;">
        <div>
          ${renderSimulationChartSvg(sim, clampedDay)}
        </div>
        <div class="history-box">
          <h3>調整中繼站與瓶頸參數</h3>
          <div class="control" style="margin-bottom:12px;">
            <span class="control-top">
              <span>中繼站數量（每站守軍 ${c.simulation.depot.garrisonPerDepot.toLocaleString('en-US')} 人）</span>
              <span class="control-val">${depots.length} 座</span>
            </span>
            <input type="range" id="ctrl-sim-depots" min="0" max="8" step="1" value="${depots.length}" />
          </div>
          <div class="control" style="margin-bottom:12px;">
            <span class="control-top"><span>初期運具數量</span><span class="control-val">${rt.transport.vehicleCount.toLocaleString('en-US')}</span></span>
            <input type="range" id="ctrl-vehicles" min="${minVehicles}" max="${maxVehicles}" step="100" value="${rt.transport.vehicleCount}" />
          </div>
          <div class="control" style="margin-bottom:12px;">
            <span class="control-top"><span>運具妥善率</span><span class="control-val">${Math.round(rt.transport.availabilityRate * 100)}%</span></span>
            <input type="range" id="ctrl-avail" min="0.2" max="1" step="0.01" value="${rt.transport.availabilityRate}" />
          </div>
          ${
            hasCap
              ? `
            <div class="control" style="margin-bottom:12px;">
              <span class="control-top"><span>${esc(capLabel)}</span><span class="control-val">${fmtMass(rt.baseCapKgPerDay ?? defaultCap)}/日</span></span>
              <input type="range" id="ctrl-base-cap" min="${Math.round(defaultCap * 0.2)}" max="${Math.round(defaultCap * 2.5)}" step="${Math.round(defaultCap * 0.05)}" value="${rt.baseCapKgPerDay ?? defaultCap}" />
            </div>
            <div class="control">
              <span class="control-top"><span>${esc(inflowLabel)}</span><span class="control-val">${Math.round(rt.inflowEfficiency * 100)}%</span></span>
              <input type="range" id="ctrl-inflow" min="0.2" max="1" step="0.02" value="${rt.inflowEfficiency}" />
            </div>
          `
              : `<p style="font-size:12px;color:var(--muted);margin-top:8px;">本戰役後方基地採無上限陸上倉庫，瓶頸集中在運具、草料與中繼站守軍分配。</p>`
          }
        </div>
      </div>
    </section>

    ${renderHistorySection(c)}
  `;
}

function renderSingleView(): string {
  const c = getActiveCampaign();
  const rt = getRuntime(c.id);
  const daily = computeDailySupply({
    transport: rt.transport,
    distanceKm: rt.distanceKm,
    dailyDemandKg: c.force.dailyDemandKg,
    dailyForageKg: c.force.dailyForageKg,
  });
  const { trip } = daily;

  const statusText = trip.beyondLimit
    ? `<strong>已越過極限距離（${fmtKm(trip.maxRangeKm)}）</strong>：車隊出發時滿載 ${fmtMass(trip.payloadKg)}，往返理論自耗達 ${fmtMass(trip.theoreticalRoundTripBurnKg)}，抵達前線時淨送達為 <strong>0</strong>。`
    : `單趟載重 ${fmtMass(trip.payloadKg)} 中，<strong>${Math.round(trip.selfBurnRatio * 100)}%</strong> 耗於往返${esc(c.transport.selfConsumptionLabel)}，僅 <strong>${Math.round(trip.cargoRatio * 100)}%</strong>（${fmtMass(trip.netDeliveryPerTripKg)}）實際送達前線。`;

  const landmarkChips = c.route.landmarks
    .filter((lm) => lm.distanceKm > 0)
    .map(
      (lm) =>
        `<button type="button" class="chip" data-jump-km="${lm.distanceKm}">${esc(lm.label)} (${lm.distanceKm} km)</button>`,
    )
    .join('');

  const ratioChips = [0.25, 0.5, 0.75, 1.0]
    .map((r) => {
      const km = Math.round(trip.maxRangeKm * r * 10) / 10;
      return `<button type="button" class="chip" data-jump-km="${km}">${Math.round(r * 100)}% 極限 (${km} km)</button>`;
    })
    .join('');

  const payloadMin = Math.max(5, Math.round(c.transport.payloadKg * 0.4));
  const payloadMax = Math.round(c.transport.payloadKg * 1.6);
  const payloadStep = c.transport.payloadKg >= 500 ? 50 : 1;

  const burnMin = Number((c.transport.burnPerKmKg * 0.4).toFixed(3));
  const burnMax = Number((c.transport.burnPerKmKg * 2.0).toFixed(3));
  const burnStep = c.transport.burnPerKmKg >= 1 ? 0.1 : 0.01;

  const maxVehicles = Math.round(c.transport.vehicleCount * 2);
  const minVehicles = Math.max(100, Math.round(c.transport.vehicleCount * 0.2));

  return `
    ${renderCampaignTabs(c)}

    <section class="card" aria-label="水平補給線靜態公式探索">
      <div class="card-header">
        <div>
          <h2 class="card-title">${esc(c.name)}｜${esc(c.transport.label)}（單段公式）</h2>
          <p class="subtitle" style="margin-top:4px;font-size:13px;">${esc(c.summary)}</p>
        </div>
        <div class="legend">
          <span class="legend-item"><span class="swatch swatch-cargo"></span>${esc(c.transport.cargoLabel)}</span>
          <span class="legend-item"><span class="swatch swatch-self"></span>${esc(c.transport.selfConsumptionLabel)}</span>
          <span class="legend-item"><span class="swatch swatch-limit"></span>極限距離</span>
          <button type="button" class="btn" id="toggle-play">${playing ? '暫停動畫' : '播放動畫'}</button>
          <button type="button" class="btn btn-ghost" id="reset-btn">重設基準</button>
        </div>
      </div>

      <div class="canvas-wrap">
        <canvas class="convoy-canvas" id="single-canvas" aria-label="${esc(c.name)} 補給線車隊動畫"></canvas>
      </div>

      <div class="status-banner ${trip.beyondLimit ? 'is-collapsed' : ''}" role="status" aria-live="polite">
        <span>${statusText}</span>
        <span style="font-family:var(--font-mono);font-size:12px;">距離比：${Math.round(trip.distanceRatio * 100)}% D_max</span>
      </div>

      <div class="metrics-grid">
        <div class="metric">
          <div class="metric-label">極限距離 D_max</div>
          <div class="metric-value">${fmtKm(trip.maxRangeKm)}</div>
          <div class="metric-sub">= ${fmtMass(trip.payloadKg)} ÷ (2 × ${rt.transport.burnPerKmKg} kg/km)</div>
        </div>
        <div class="metric">
          <div class="metric-label">單趟淨送達</div>
          <div class="metric-value ${trip.beyondLimit ? 'is-danger' : ''}">${fmtMass(trip.netDeliveryPerTripKg)}</div>
          <div class="metric-sub">淨貨 ${Math.round(trip.cargoRatio * 100)}% ／ 自耗 ${Math.round(trip.selfBurnRatio * 100)}%</div>
        </div>
        <div class="metric">
          <div class="metric-label">每日送達量</div>
          <div class="metric-value ${daily.dailyDeliveryKg === 0 ? 'is-danger' : ''}">${fmtMass(daily.dailyDeliveryKg)}/日</div>
          <div class="metric-sub">往返 ${daily.roundTripDays.toFixed(1)} 天 · 出勤 ${Math.round(daily.activeVehicles).toLocaleString('en-US')}</div>
        </div>
        <div class="metric">
          <div class="metric-label">每日短缺（需求 ${fmtMass(daily.dailyDemandKg)}）</div>
          <div class="metric-value ${daily.dailyShortfallKg > 0 ? 'is-danger' : 'is-ok'}">${daily.dailyShortfallKg > 0 ? `-${fmtMass(daily.dailyShortfallKg)}` : '0 kg'}</div>
          <div class="metric-sub">滿足率 ${Math.round(daily.coverageRatio * 100)}%（含就地取得 ${fmtMass(daily.dailyForageKg)}）</div>
        </div>
      </div>

      <div class="controls-grid">
        <label class="control">
          <span class="control-top"><span>推進距離</span><span class="control-val">${fmtKm(rt.distanceKm)}</span></span>
          <input type="range" id="ctrl-distance" min="${c.route.minDistanceKm}" max="${c.route.maxDistanceKm}" step="1" value="${rt.distanceKm}" />
        </label>
        <label class="control">
          <span class="control-top"><span>單車載重 (P)</span><span class="control-val">${fmtMass(rt.transport.payloadKg)}</span></span>
          <input type="range" id="ctrl-payload" min="${payloadMin}" max="${payloadMax}" step="${payloadStep}" value="${rt.transport.payloadKg}" />
        </label>
        <label class="control">
          <span class="control-top"><span>每公里自耗 (b)</span><span class="control-val">${rt.transport.burnPerKmKg.toFixed(2)} kg/km</span></span>
          <input type="range" id="ctrl-burn" min="${burnMin}" max="${burnMax}" step="${burnStep}" value="${rt.transport.burnPerKmKg}" />
        </label>
        <label class="control">
          <span class="control-top"><span>運具數量 (N)</span><span class="control-val">${rt.transport.vehicleCount.toLocaleString('en-US')}</span></span>
          <input type="range" id="ctrl-vehicles" min="${minVehicles}" max="${maxVehicles}" step="100" value="${rt.transport.vehicleCount}" />
        </label>
        <label class="control">
          <span class="control-top"><span>妥善率 (a)</span><span class="control-val">${Math.round(rt.transport.availabilityRate * 100)}%</span></span>
          <input type="range" id="ctrl-avail" min="0.2" max="1" step="0.01" value="${rt.transport.availabilityRate}" />
        </label>
      </div>

      <div class="quick-row">
        <span class="quick-label">歷史地標：</span>
        ${landmarkChips}
      </div>
      <div class="quick-row">
        <span class="quick-label">極限比例：</span>
        ${ratioChips}
      </div>
    </section>

    ${renderHistorySection(c)}
  `;
}

function renderParallelView(): string {
  const cards = CAMPAIGNS.map((c) => {
    const rt = getRuntime(c.id);
    const maxR = computeMaxRangeKm(rt.transport);
    const dist = Math.round(maxR * parallelRatio * 10) / 10;
    const daily = computeDailySupply({
      transport: rt.transport,
      distanceKm: dist,
      dailyDemandKg: c.force.dailyDemandKg,
      dailyForageKg: c.force.dailyForageKg,
    });
    return `
      <div class="card parallel-card" style="margin-bottom:0;">
        <div class="card-header" style="margin-bottom:10px;">
          <div>
            <h3 class="card-title">${esc(c.name)} · ${esc(c.transport.label)}</h3>
            <span style="font-family:var(--font-mono);font-size:12px;color:var(--muted);">
              距離 ${fmtKm(dist)} ／ 極限 ${fmtKm(maxR)} · 淨送達 ${fmtMass(daily.trip.netDeliveryPerTripKg)}（${Math.round(daily.trip.cargoRatio * 100)}%）
            </span>
          </div>
          <span style="font-family:var(--font-mono);font-size:13px;color:${daily.trip.beyondLimit ? 'var(--danger)' : 'var(--primary)'};">
            每日送達 ${fmtMass(daily.dailyDeliveryKg)}/日
          </span>
        </div>
        <div class="canvas-wrap">
          <canvas class="convoy-canvas" data-parallel-canvas="${esc(c.id)}" aria-label="${esc(c.name)} 並排補給線"></canvas>
        </div>
      </div>
    `;
  }).join('');

  return `
    <section class="card" aria-label="三場戰役並排同步控制">
      <div class="card-header" style="margin-bottom:10px;">
        <div>
          <h2 class="card-title">三場戰役並排同步播放</h2>
          <p class="subtitle" style="margin-top:4px;font-size:13px;">以相同的「距離 ÷ 極限距離」比例同步推進：無論是馬車、卡車還是挑夫，車身貨物的黃色都在同一比例消失。</p>
        </div>
        <div class="legend">
          <button type="button" class="btn" id="toggle-play">${playing ? '暫停動畫' : '播放動畫'}</button>
        </div>
      </div>
      <label class="control">
        <span class="control-top"><span>同步推進比例 (d / D_max)</span><span class="control-val">${Math.round(parallelRatio * 100)}%</span></span>
        <input type="range" id="ctrl-parallel-ratio" min="0.05" max="1.25" step="0.01" value="${parallelRatio}" />
      </label>
      <div class="quick-row">
        <span class="quick-label">快速跳轉：</span>
        <button type="button" class="chip" data-parallel-ratio="0.25">25% 極限</button>
        <button type="button" class="chip" data-parallel-ratio="0.5">50% 極限</button>
        <button type="button" class="chip" data-parallel-ratio="0.75">75% 極限</button>
        <button type="button" class="chip" data-parallel-ratio="1">100% 極限</button>
        <button type="button" class="chip" data-parallel-ratio="1.15">115% 崩潰</button>
      </div>
    </section>

    <div class="parallel-grid">
      ${cards}
    </div>
  `;
}

function renderCurveSection(): string {
  const series: CurveSeries[] = CAMPAIGNS.map((c) => ({
    id: c.id,
    label: `${c.name}（${c.transport.label}）`,
    color: SERIES_COLORS[c.id] ?? '#faff69',
    transport: getRuntime(c.id).transport,
  }));

  const rows = series
    .map((s) => {
      const maxR = computeMaxRangeKm(s.transport);
      const pts = sampleDeliveryCurve(s.transport, [0.25, 0.5, 0.75]);
      return `
        <tr>
          <td><span class="swatch" style="background:${s.color};margin-right:6px;vertical-align:middle;"></span>${esc(s.label)}</td>
          <td>${fmtKm(maxR)}</td>
          <td>${fmtMass(pts[0].netDeliveryPerTripKg)}</td>
          <td>${fmtMass(pts[1].netDeliveryPerTripKg)}</td>
          <td>${fmtMass(pts[2].netDeliveryPerTripKg)}</td>
        </tr>
      `;
    })
    .join('');

  return `
    <section class="card" aria-label="T01 三種運具曲線對照">
      <div class="card-header">
        <div>
          <h2 class="card-title">三種運具的極限距離與淨送達曲線（T01）</h2>
          <p class="subtitle" style="margin-top:4px;font-size:13px;">馬車吃飼料、卡車吃汽油、挑夫吃米，同一條公式畫在同一張圖上。</p>
        </div>
        <div class="mode-switch" role="group" aria-label="曲線座標模式">
          <button type="button" class="btn" data-curve-mode="normalized" aria-pressed="${curveMode === 'normalized'}">正規化比例 (d/D_max)</button>
          <button type="button" class="btn" data-curve-mode="absolute" aria-pressed="${curveMode === 'absolute'}">絕對距離 (km)</button>
        </div>
      </div>

      <div class="curve-layout">
        <div>
          ${renderCurveChartSvg(series, curveMode)}
        </div>
        <div class="history-box">
          <h3>三條曲線形狀一樣嗎？為什麼？</h3>
          <p>
            <strong>正規化後三條曲線完全重合</strong>，都是一條從 100% 線性降到 0% 的直線（25% 距離送 75%、50% 送 50%、75% 送 25%）。
          </p>
          <p>
            因為載重 <code>P</code> 與每公里自耗 <code>b</code> 只是線性縮放係數：一旦除以各自極限距離 <code>D_max = P / (2b)</code>，所有運具都化約為同一條無因次方程式 <code>Net / P = 1 − d / D_max</code>。切換到「絕對距離」後，才會看到 125 km、375 km 與 3,000 km 之間 24 倍的尺度差異。
          </p>
          <table class="data-table">
            <thead>
              <tr>
                <th>運具</th>
                <th>極限距離</th>
                <th>25%</th>
                <th>50%</th>
                <th>75%</th>
              </tr>
            </thead>
            <tbody>
              ${rows}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  `;
}

const CHECK_LABELS: Record<string, (actual: number, required: number) => string> = {
  peak_distance: (a, r) => `最遠推進距離：${a.toLocaleString('en-US')} km（需 ≥ ${r.toLocaleString('en-US')} km）`,
  hold_days: (a, r) => `目標前線駐守：${a} 天（需 ≥ ${r} 天）`,
  final_front_troops: (a, r) => `最終前線戰力：${a.toLocaleString('en-US')} 人（需 ≥ ${r.toLocaleString('en-US')} 人）`,
  final_total_troops: (a, r) => `最終總殘存兵力：${a.toLocaleString('en-US')} 人（需 ≥ ${r.toLocaleString('en-US')} 人）`,
  return_to_base: (a, r) => `撤回基地位置：${a.toLocaleString('en-US')} km（需 ≤ ${r} km）`,
  no_chain_break: (a) => (a === 0 ? '補給鏈全程未中斷' : `第 ${a} 天發生斷鏈（需全程不斷鏈）`),
};

function renderChallengeView(): string {
  const sc = SCENARIOS.find((s) => s.id === activeScenarioId) ?? SCENARIOS[0];
  const c = CAMPAIGNS.find((item) => item.id === sc.campaignId) ?? CAMPAIGNS[0];
  const plan = scenarioPlanById.get(sc.id) ?? { ...sc.defaultPlan };

  const ev = evaluateScenario(
    {
      routeLengthKm: c.simulation.routeLengthKm,
      initialTroops: c.force.troopCount,
      demandPerTroopKg: c.simulation.demandPerTroopKg,
      transport: c.transport,
      forage: c.simulation.forage,
      depot: c.simulation.depot,
      attrition: c.simulation.attrition,
      baseThroughput: {
        capKgPerDay: c.simulation.baseThroughput.capKgPerDay,
        inflowEfficiency: c.simulation.baseThroughput.inflowEfficiency,
      },
      seasons: c.simulation.seasons,
    },
    plan,
    sc.bounds,
    sc.objective,
  );

  const scenarioTabs = SCENARIOS.map(
    (item) => `
      <button
        type="button"
        class="tab-btn"
        role="tab"
        aria-selected="${item.id === sc.id ? 'true' : 'false'}"
        data-scenario="${esc(item.id)}"
      >
        <span class="tab-title">${esc(item.title)}</span>
        <span class="tab-meta">${esc(CAMPAIGNS.find((x) => x.id === item.campaignId)?.name ?? item.campaignId)}</span>
      </button>
    `,
  ).join('');

  const checklistHtml = ev.checks
    .map((chk) => {
      const formatter = CHECK_LABELS[chk.key];
      const text = formatter ? formatter(chk.actual, chk.required) : `${chk.key}: ${chk.actual}/${chk.required}`;
      return `
        <li style="color:${chk.passed ? 'var(--ok)' : 'var(--danger)'};font-family:var(--font-mono);font-size:13px;">
          ${chk.passed ? '✓' : '✗'} ${esc(text)}
        </li>
      `;
    })
    .join('');

  const sum = ev.simulation.summary;

  return `
    <div class="campaign-tabs" role="tablist" aria-label="選擇作戰關卡">
      ${scenarioTabs}
    </div>

    <section class="card" aria-label="T10 作戰後勤關卡">
      <div class="card-header">
        <div>
          <h2 class="card-title">${esc(sc.title)}</h2>
          <p class="subtitle" style="margin-top:4px;font-size:13px;">${esc(sc.subtitle)}</p>
        </div>
        <div class="legend">
          <button type="button" class="btn btn-ghost" id="reset-scenario-btn">重設關卡</button>
        </div>
      </div>

      <div class="status-banner ${ev.passed ? '' : 'is-collapsed'}" role="status" aria-live="polite" style="${ev.passed ? 'border-color:var(--ok);background:rgba(34,197,94,0.12);color:#dcfce7;' : ''}">
        <span>
          ${
            ev.passed
              ? `<strong>作戰後勤目標達成</strong>：在 ${sum.totalDays} 天內完成作戰要求（累計人員損失 ${fmtTroops(sum.totalTroopLoss)}，平實紀錄、不計分）。`
              : `<strong>尚未達成作戰目標</strong>：調整推進距離、中繼站數量、停留天數與行軍節奏，突破後勤困境。`
          }
        </span>
        <span style="font-family:var(--font-mono);font-size:12px;">
          中繼站位置：${ev.depotDistancesKm.length > 0 ? ev.depotDistancesKm.map((d) => `${d}km`).join(' / ') : '無'}
        </span>
      </div>

      <div class="curve-layout" style="margin-top:16px;">
        <div>
          ${renderSimulationChartSvg(ev.simulation, ev.simulation.days.length)}
          <div class="history-box" style="margin-top:12px;">
            <h3>後勤困境</h3>
            <p>${esc(sc.dilemma)}</p>
            <p style="font-size:12px;color:var(--muted);margin-bottom:0;">
              本模擬結果：初期 ${fmtTroops(sum.initialTroops)} → 最終前線 ${fmtTroops(sum.finalFrontTroops)}（含守軍 ${fmtTroops(sum.finalTotalTroops)}），累計非戰鬥與缺糧損耗 ${fmtTroops(sum.totalTroopLoss)}。
            </p>
          </div>
        </div>
        <div class="history-box">
          <h3>關卡檢核條件</h3>
          <ul style="list-style:none;padding-left:0;margin-bottom:16px;">
            ${checklistHtml}
          </ul>

          <h3>你的後勤計畫</h3>
          <div class="control" style="margin-bottom:10px;">
            <span class="control-top"><span>目標推進距離</span><span class="control-val">${plan.targetDistanceKm} km</span></span>
            <input type="range" id="sc-target" min="${sc.bounds.minTargetKm}" max="${sc.bounds.maxTargetKm}" step="10" value="${plan.targetDistanceKm}" />
          </div>
          <div class="control" style="margin-bottom:10px;">
            <span class="control-top"><span>中繼站數量（每站守軍 ${c.simulation.depot.garrisonPerDepot.toLocaleString('en-US')} 人）</span><span class="control-val">${plan.depotCount} 座</span></span>
            <input type="range" id="sc-depots" min="${sc.bounds.minDepots}" max="${sc.bounds.maxDepots}" step="1" value="${plan.depotCount}" />
          </div>
          <div class="control" style="margin-bottom:10px;">
            <span class="control-top"><span>前進速度</span><span class="control-val">${plan.advancePaceKmPerDay} km/日</span></span>
            <input type="range" id="sc-adv-pace" min="${sc.bounds.minAdvancePace}" max="${sc.bounds.maxAdvancePace}" step="0.5" value="${plan.advancePaceKmPerDay}" />
          </div>
          <div class="control" style="margin-bottom:10px;">
            <span class="control-top"><span>前線停留天數</span><span class="control-val">${plan.holdDays} 天</span></span>
            <input type="range" id="sc-hold" min="${sc.bounds.minHoldDays}" max="${sc.bounds.maxHoldDays}" step="1" value="${plan.holdDays}" />
          </div>
          ${
            sc.objective.requireReturnToBase
              ? `
            <div class="control">
              <span class="control-top"><span>撤退速度</span><span class="control-val">${plan.retreatPaceKmPerDay} km/日</span></span>
              <input type="range" id="sc-ret-pace" min="${sc.bounds.minRetreatPace}" max="${sc.bounds.maxRetreatPace}" step="0.5" value="${plan.retreatPaceKmPerDay}" />
            </div>
          `
              : ''
          }
        </div>
      </div>
    </section>
  `;
}

function renderApp(): void {
  const root = document.getElementById('app');
  if (!root) return;

  root.innerHTML = `
    <main class="page">
      <header class="topbar">
        <div>
          <p class="eyebrow">SUPPLY LINE KILLER · M2 RELEASE</p>
          <h1>補給線殺手</h1>
          <p class="subtitle">不用打仗，光是往前走，軍隊就會自己垮掉。用同一套後勤公式，看 1812 征俄、北非與英帕爾各死在第幾公里。</p>
        </div>
        <div class="mode-switch" role="group" aria-label="檢視模式">
          <button type="button" class="btn" data-view-mode="campaign" aria-pressed="${viewMode === 'campaign'}">戰役模擬</button>
          <button type="button" class="btn" data-view-mode="challenge" aria-pressed="${viewMode === 'challenge'}">關卡挑戰</button>
          <button type="button" class="btn" data-view-mode="single" aria-pressed="${viewMode === 'single'}">單段公式</button>
          <button type="button" class="btn" data-view-mode="parallel" aria-pressed="${viewMode === 'parallel'}">三場並排</button>
          <button type="button" class="btn" data-view-mode="guide" aria-pressed="${viewMode === 'guide'}">說明與史料</button>
        </div>
      </header>

      ${
        viewMode === 'challenge'
          ? renderChallengeView()
          : viewMode === 'campaign'
            ? renderCampaignSimView()
            : viewMode === 'single'
              ? renderSingleView()
              : viewMode === 'parallel'
                ? renderParallelView()
                : renderGuideView(sourcesData.sources as SourceRecord[])
      }
      ${viewMode !== 'guide' ? renderCurveSection() : ''}
    </main>
  `;

  bindEvents();
  drawAllCanvases();
}

function bindEvents(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-view-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = btn.dataset.viewMode;
      if (m === 'challenge' || m === 'campaign' || m === 'single' || m === 'parallel' || m === 'guide') {
        viewMode = m;
      }
      simPlaying = false;
      renderApp();
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-scenario]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.scenario) {
        activeScenarioId = btn.dataset.scenario;
        renderApp();
      }
    });
  });

  document.getElementById('reset-scenario-btn')?.addEventListener('click', () => {
    const sc = SCENARIOS.find((s) => s.id === activeScenarioId);
    if (sc) {
      scenarioPlanById.set(sc.id, { ...sc.defaultPlan });
      renderApp();
    }
  });

  const updateScenarioField = (field: keyof PlayerPlan, val: number): void => {
    const cur = scenarioPlanById.get(activeScenarioId);
    if (!cur) return;
    scenarioPlanById.set(activeScenarioId, { ...cur, [field]: val });
    renderApp();
  };

  document.getElementById('sc-target')?.addEventListener('input', (e) => {
    updateScenarioField('targetDistanceKm', Number((e.target as HTMLInputElement).value));
  });
  document.getElementById('sc-depots')?.addEventListener('input', (e) => {
    updateScenarioField('depotCount', Number((e.target as HTMLInputElement).value));
  });
  document.getElementById('sc-adv-pace')?.addEventListener('input', (e) => {
    updateScenarioField('advancePaceKmPerDay', Number((e.target as HTMLInputElement).value));
  });
  document.getElementById('sc-hold')?.addEventListener('input', (e) => {
    updateScenarioField('holdDays', Number((e.target as HTMLInputElement).value));
  });
  document.getElementById('sc-ret-pace')?.addEventListener('input', (e) => {
    updateScenarioField('retreatPaceKmPerDay', Number((e.target as HTMLInputElement).value));
  });

  document.querySelectorAll<HTMLButtonElement>('[data-curve-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      curveMode = btn.dataset.curveMode === 'absolute' ? 'absolute' : 'normalized';
      renderApp();
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-campaign]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.campaign) {
        activeCampaignId = btn.dataset.campaign;
        simPlaying = false;
        renderApp();
      }
    });
  });

  document.getElementById('toggle-play')?.addEventListener('click', () => {
    playing = !playing;
    renderApp();
  });

  document.getElementById('toggle-sim-play')?.addEventListener('click', () => {
    const rt = getRuntime(activeCampaignId);
    const c = getActiveCampaign();
    const total = c.simulation.defaultOrders.reduce((s, o) => s + o.days, 0);
    if (!simPlaying && rt.simDay >= total) rt.simDay = 1;
    simPlaying = !simPlaying;
    renderApp();
  });

  document.getElementById('reset-btn')?.addEventListener('click', () => {
    resetCampaign(activeCampaignId);
    simPlaying = false;
    renderApp();
  });

  const rt = getRuntime(activeCampaignId);

  document.getElementById('ctrl-sim-day')?.addEventListener('input', (e) => {
    simPlaying = false;
    rt.simDay = Number((e.target as HTMLInputElement).value);
    renderApp();
  });

  document.getElementById('ctrl-sim-depots')?.addEventListener('input', (e) => {
    rt.depotCount = Number((e.target as HTMLInputElement).value);
    rt.customDepotsKm = null;
    renderApp();
  });

  document.getElementById('ctrl-base-cap')?.addEventListener('input', (e) => {
    rt.baseCapKgPerDay = Number((e.target as HTMLInputElement).value);
    renderApp();
  });

  document.getElementById('ctrl-inflow')?.addEventListener('input', (e) => {
    rt.inflowEfficiency = Number((e.target as HTMLInputElement).value);
    renderApp();
  });

  document.getElementById('ctrl-distance')?.addEventListener('input', (e) => {
    rt.distanceKm = Number((e.target as HTMLInputElement).value);
    renderApp();
  });

  document.getElementById('ctrl-payload')?.addEventListener('input', (e) => {
    rt.transport = { ...rt.transport, payloadKg: Number((e.target as HTMLInputElement).value) };
    renderApp();
  });

  document.getElementById('ctrl-burn')?.addEventListener('input', (e) => {
    rt.transport = { ...rt.transport, burnPerKmKg: Number((e.target as HTMLInputElement).value) };
    renderApp();
  });

  document.getElementById('ctrl-vehicles')?.addEventListener('input', (e) => {
    rt.transport = { ...rt.transport, vehicleCount: Number((e.target as HTMLInputElement).value) };
    renderApp();
  });

  document.getElementById('ctrl-avail')?.addEventListener('input', (e) => {
    rt.transport = { ...rt.transport, availabilityRate: Number((e.target as HTMLInputElement).value) };
    renderApp();
  });

  document.querySelectorAll<HTMLButtonElement>('[data-jump-km]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const km = Number(btn.dataset.jumpKm);
      const c = getActiveCampaign();
      rt.distanceKm = Math.min(c.route.maxDistanceKm, Math.max(c.route.minDistanceKm, km));
      renderApp();
    });
  });

  document.getElementById('ctrl-parallel-ratio')?.addEventListener('input', (e) => {
    parallelRatio = Number((e.target as HTMLInputElement).value);
    renderApp();
  });

  document.querySelectorAll<HTMLButtonElement>('[data-parallel-ratio]').forEach((btn) => {
    btn.addEventListener('click', () => {
      parallelRatio = Number(btn.dataset.parallelRatio);
      renderApp();
    });
  });
}

function drawAllCanvases(): void {
  if (viewMode === 'campaign') {
    const canvas = document.getElementById('sim-canvas') as HTMLCanvasElement | null;
    if (!canvas) return;
    const c = getActiveCampaign();
    const rt = getRuntime(c.id);
    const sim = runActiveSimulation(c, rt);
    const snap = sim.days[Math.min(sim.days.length - 1, Math.max(0, rt.simDay - 1))];
    const depots = computeDepotPositions(c, rt).filter((d) => d < snap.positionKm);

    const tripForCanvas = computeDailySupply({
      transport: rt.transport,
      distanceKm: snap.longestLegKm,
      dailyDemandKg: snap.dailyDemandKg,
      dailyForageKg: snap.dailyForageKg,
    });

    // Normalize forage cells against baseline per-cell capacity
    const baseCellCap = Math.max(1, c.simulation.forage.stockPerKmKg * c.simulation.forage.cellWidthKm);
    const forageRatios =
      c.simulation.forage.stockPerKmKg > 0
        ? sim.finalCellStocksKg.map((s) => Math.min(1, s / baseCellCap))
        : [];

    drawSupplyLineCanvas(canvas, {
      depotLabel: c.route.depotLabel,
      frontLabel: c.route.frontLabel,
      transportLabel: c.transport.label,
      maxAxisKm: c.simulation.routeLengthKm,
      result: {
        ...tripForCanvas,
        trip: {
          ...tripForCanvas.trip,
          distanceKm: snap.positionKm,
          beyondLimit: snap.chainBroken,
        },
        dailyShortfallKg: snap.dailyShortfallKg,
      },
      landmarks: c.route.landmarks,
      phase,
      relayDepotsKm: depots,
      forageCellRatios: forageRatios,
    });
  } else if (viewMode === 'single') {
    const canvas = document.getElementById('single-canvas') as HTMLCanvasElement | null;
    if (!canvas) return;
    const c = getActiveCampaign();
    const rt = getRuntime(c.id);
    const result = computeDailySupply({
      transport: rt.transport,
      distanceKm: rt.distanceKm,
      dailyDemandKg: c.force.dailyDemandKg,
      dailyForageKg: c.force.dailyForageKg,
    });
    drawSupplyLineCanvas(canvas, {
      depotLabel: c.route.depotLabel,
      frontLabel: c.route.frontLabel,
      transportLabel: c.transport.label,
      maxAxisKm: c.route.maxDistanceKm,
      result,
      landmarks: c.route.landmarks,
      phase,
    });
  } else {
    for (const c of CAMPAIGNS) {
      const canvas = document.querySelector<HTMLCanvasElement>(`[data-parallel-canvas="${c.id}"]`);
      if (!canvas) continue;
      const rt = getRuntime(c.id);
      const maxR = computeMaxRangeKm(rt.transport);
      const dist = maxR * parallelRatio;
      const result = computeDailySupply({
        transport: rt.transport,
        distanceKm: dist,
        dailyDemandKg: c.force.dailyDemandKg,
        dailyForageKg: c.force.dailyForageKg,
      });
      drawSupplyLineCanvas(canvas, {
        depotLabel: c.route.depotLabel,
        frontLabel: c.route.frontLabel,
        transportLabel: c.transport.label,
        maxAxisKm: maxR * 1.25,
        result,
        landmarks: c.route.landmarks,
        phase,
      });
    }
  }
}

function tick(ts: number): void {
  if (lastTs === 0) lastTs = ts;
  const dt = Math.min(0.05, (ts - lastTs) / 1000);
  lastTs = ts;

  if (playing) {
    phase = (phase + dt * 0.16) % 1;
    drawAllCanvases();
  }

  if (simPlaying && viewMode === 'campaign') {
    simAccumulator += dt;
    if (simAccumulator >= 0.08) {
      simAccumulator = 0;
      const rt = getRuntime(activeCampaignId);
      const c = getActiveCampaign();
      const total = c.simulation.defaultOrders.reduce((s, o) => s + o.days, 0);
      if (rt.simDay < total) {
        rt.simDay += 1;
        renderApp();
      } else {
        simPlaying = false;
        renderApp();
      }
    }
  }

  requestAnimationFrame(tick);
}

renderApp();
window.addEventListener('resize', () => drawAllCanvases());
requestAnimationFrame(tick);
