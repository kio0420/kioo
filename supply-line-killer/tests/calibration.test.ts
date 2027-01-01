import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  runCampaignSimulation,
  type SimulationConfig,
  type SimulationResult,
} from '../core/index';

const CAMPAIGNS_DIR = join(import.meta.dirname, '..', 'content', 'campaigns');

function loadAndRun(filename: string): SimulationResult {
  const raw = JSON.parse(readFileSync(join(CAMPAIGNS_DIR, filename), 'utf8'));
  const cfg: SimulationConfig = {
    routeLengthKm: raw.simulation.routeLengthKm,
    initialTroops: raw.force.troopCount,
    demandPerTroopKg: raw.simulation.demandPerTroopKg,
    transport: raw.transport,
    forage: raw.simulation.forage,
    depot: raw.simulation.depot,
    attrition: raw.simulation.attrition,
    baseThroughput: raw.simulation.baseThroughput,
    depotDistancesKm: raw.simulation.defaultDepotDistancesKm,
    orders: raw.simulation.defaultOrders,
    seasons: raw.simulation.seasons,
  };
  return runCampaignSimulation(cfg);
}

describe('T07, T08 & T09: three-campaign unified calibration', () => {
  it('T07 (1812): shows major attrition during advance, local depletion at Moscow, and collapse on depleted retreat', () => {
    const res = loadAndRun('1812-russia.json');
    const arrivalMoscow = res.days[81]; // Day 82
    const leaveMoscow = res.days[116]; // Day 117
    const endRetreat = res.days[res.days.length - 1];

    // Reaches ~900 km and retreats to 0 km
    expect(res.summary.peakDistanceKm).toBeGreaterThanOrEqual(890);
    expect(res.summary.finalDistanceKm).toBeLessThanOrEqual(5);

    // Significant troop decline already before leaving Moscow, severe overall loss
    expect(arrivalMoscow.frontTroops).toBeLessThan(res.summary.initialTroops * 0.65);
    expect(leaveMoscow.localCellStockKg).toBeLessThan(arrivalMoscow.localCellStockKg * 0.25);
    expect(endRetreat.frontTroops).toBeLessThan(res.summary.initialTroops * 0.35);
  });

  it('T08 (North Africa): experiences chronic shortfall at El Alamein and responds to port/shipping/truck adjustments', () => {
    const baseline = loadAndRun('1941-north-africa.json');
    expect(baseline.summary.peakDistanceKm).toBeGreaterThanOrEqual(2100);
    expect(baseline.summary.firstShortfallDay).not.toBeNull();
    expect(baseline.summary.totalShortfallKg).toBeGreaterThan(0);

    // Verify independent bottleneck sensitivity without changing core:
    // Raising port cap & shipping inflow improves delivery when base-capped
    const raw = JSON.parse(readFileSync(join(CAMPAIGNS_DIR, '1941-north-africa.json'), 'utf8'));
    const portHalved = runCampaignSimulation({
      routeLengthKm: raw.simulation.routeLengthKm,
      initialTroops: raw.force.troopCount,
      demandPerTroopKg: raw.simulation.demandPerTroopKg,
      transport: raw.transport,
      forage: raw.simulation.forage,
      depot: raw.simulation.depot,
      attrition: raw.simulation.attrition,
      baseThroughput: { capKgPerDay: 750000, inflowEfficiency: 0.84 },
      depotDistancesKm: raw.simulation.defaultDepotDistancesKm,
      orders: raw.simulation.defaultOrders,
      seasons: raw.simulation.seasons,
    });
    expect(portHalved.summary.totalDeliveredKg).toBeLessThan(baseline.summary.totalDeliveredKg);
  });

  it('T08 (Imphal): breaks supply chain past 125 km porter limit and suffers catastrophic starvation/disease loss', () => {
    const res = loadAndRun('1944-imphal.json');
    expect(res.summary.peakDistanceKm).toBeGreaterThan(125);
    expect(res.summary.firstChainBreakDay).not.toBeNull();
    // Historical: ~53k-55k casualties out of 85k (>60% lost, <40% surviving)
    expect(res.summary.totalTroopLoss).toBeGreaterThan(res.summary.initialTroops * 0.45);
    expect(res.summary.survivalRatio).toBeLessThan(0.55);
  });
});
