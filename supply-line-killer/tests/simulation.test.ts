import { describe, expect, it } from 'vitest';
import {
  computeDailySupply,
  computeRelayChainDelivery,
  runCampaignSimulation,
  type SimulationConfig,
  type TransportSpec,
} from '../core/index';

const BASE_TRANSPORT: TransportSpec = {
  payloadKg: 1500,
  burnPerKmKg: 2.0, // D_max = 375 km
  speedKmPerDay: 20,
  turnaroundDays: 1,
  vehicleCount: 10000,
  availabilityRate: 0.8,
};

function makeConfig(overrides: Partial<SimulationConfig> = {}): SimulationConfig {
  return {
    routeLengthKm: 800,
    initialTroops: 100000,
    demandPerTroopKg: 3,
    transport: BASE_TRANSPORT,
    forage: {
      cellWidthKm: 25,
      stockPerKmKg: 20000, // 500,000 kg per 25 km cell
      efficiency: 0.35,
    },
    depot: {
      garrisonPerDepot: 10000,
      setupDays: 3,
    },
    attrition: {
      baseTroopRatePerDay: 0.001,
      shortfallTroopRatePerDay: 0.02,
      baseTransportRatePerDay: 0.001,
      shortfallTransportRatePerDay: 0.015,
    },
    baseThroughput: {
      capKgPerDay: null,
      inflowEfficiency: 1,
    },
    depotDistancesKm: [],
    orders: [{ action: 'advance', days: 30, paceKmPerDay: 15 }],
    ...overrides,
  };
}

describe('T06: M1 dynamic mechanics (foraging, relay depots, shortfall cascade)', () => {
  it('matches M0 single-hop delivery identically when no depots and no base cap', () => {
    const distanceKm = 180;
    const m0 = computeDailySupply({
      transport: BASE_TRANSPORT,
      distanceKm,
      dailyDemandKg: 300000,
      dailyForageKg: 0,
    });
    const m1 = computeRelayChainDelivery(
      BASE_TRANSPORT,
      distanceKm,
      [],
      0,
      { capKgPerDay: null, inflowEfficiency: 1 },
    );
    expect(m1.chainBroken).toBe(false);
    expect(m1.dailyDeliveryKg).toBeCloseTo(m0.dailyDeliveryKg, 6);
  });

  it('depletes local forage rapidly when holding still vs advancing into fresh cells', () => {
    const holdRes = runCampaignSimulation(
      makeConfig({
        transport: { ...BASE_TRANSPORT, vehicleCount: 1 }, // isolate foraging
        orders: [
          { action: 'advance', days: 1, paceKmPerDay: 30 },
          { action: 'hold', days: 20 },
        ],
      }),
    );

    const advanceRes = runCampaignSimulation(
      makeConfig({
        transport: { ...BASE_TRANSPORT, vehicleCount: 1 },
        orders: [{ action: 'advance', days: 21, paceKmPerDay: 25 }],
      }),
    );

    // Holding still drains the single occupied cell nearly to zero
    const holdDay2 = holdRes.days[1];
    const holdLast = holdRes.days[holdRes.days.length - 1];
    expect(holdLast.localCellStockKg).toBeLessThan(holdDay2.localCellStockKg * 0.05);
    expect(holdLast.dailyForageKg).toBeLessThan(holdDay2.dailyForageKg * 0.05);

    // Advancing into fresh cells collects far more total forage than staying put
    expect(advanceRes.summary.totalForagedKg).toBeGreaterThan(holdRes.summary.totalForagedKg * 3);
  });

  it('yields less forage when retreating across already-depleted cells', () => {
    const res = runCampaignSimulation(
      makeConfig({
        transport: { ...BASE_TRANSPORT, vehicleCount: 1 },
        orders: [
          { action: 'advance', days: 15, paceKmPerDay: 25 },
          { action: 'retreat', days: 15, paceKmPerDay: 25 },
        ],
      }),
    );

    const advanceForage = res.days.slice(0, 15).reduce((s, d) => s + d.dailyForageKg, 0);
    const retreatForage = res.days.slice(15).reduce((s, d) => s + d.dailyForageKg, 0);
    expect(retreatForage).toBeLessThan(advanceForage);
  });

  it('unlocks delivery beyond single-hop D_max with a relay depot, while too many depots drain front troops', () => {
    // 500 km > D_max (375 km) -> broken without depot
    const noDepot = computeRelayChainDelivery(
      BASE_TRANSPORT,
      500,
      [],
      30000,
      { capKgPerDay: null, inflowEfficiency: 1 },
    );
    expect(noDepot.chainBroken).toBe(true);
    expect(noDepot.dailyDeliveryKg).toBe(0);

    // With a relay depot at 250 km -> each leg is 250 km < 375 km
    const oneDepot = computeRelayChainDelivery(
      BASE_TRANSPORT,
      500,
      [250],
      30000,
      { capKgPerDay: null, inflowEfficiency: 1 },
    );
    expect(oneDepot.chainBroken).toBe(false);
    expect(oneDepot.dailyDeliveryKg).toBeGreaterThan(0);

    // Too many depots consume combat front troops as garrisons
    const fewDepots = runCampaignSimulation(
      makeConfig({
        depotDistancesKm: [200],
        orders: [{ action: 'advance', days: 30, paceKmPerDay: 20 }],
      }),
    );
    const manyDepots = runCampaignSimulation(
      makeConfig({
        depotDistancesKm: [60, 120, 180, 240, 300, 360, 420, 480],
        orders: [{ action: 'advance', days: 30, paceKmPerDay: 20 }],
      }),
    );
    expect(manyDepots.summary.finalFrontTroops).toBeLessThan(fewDepots.summary.finalFrontTroops);
  });

  it('triggers shortfall cascade reducing both troops and vehicles, and respects base throughput caps', () => {
    const uncapped = computeRelayChainDelivery(
      BASE_TRANSPORT,
      150,
      [],
      0,
      { capKgPerDay: null, inflowEfficiency: 1 },
    );
    const capped = computeRelayChainDelivery(
      BASE_TRANSPORT,
      150,
      [],
      0,
      { capKgPerDay: 50000, inflowEfficiency: 0.5 },
    );
    expect(capped.bottleneck).toBe('base_cap');
    expect(capped.dailyDeliveryKg).toBeLessThan(uncapped.dailyDeliveryKg);

    const cascade = runCampaignSimulation(
      makeConfig({
        forage: { cellWidthKm: 25, stockPerKmKg: 0, efficiency: 0 },
        orders: [
          { action: 'advance', days: 25, paceKmPerDay: 20 }, // reaches 500 km > 375 km
          { action: 'hold', days: 20 },
        ],
      }),
    );
    expect(cascade.summary.firstChainBreakDay).not.toBeNull();
    expect(cascade.summary.finalVehicles).toBeLessThan(BASE_TRANSPORT.vehicleCount * 0.8);
    expect(cascade.summary.finalFrontTroops).toBeLessThan(cascade.summary.initialTroops * 0.7);
  });

  it('is strictly deterministic for identical inputs', () => {
    const cfg = makeConfig({ depotDistancesKm: [200, 400] });
    const a = runCampaignSimulation(cfg);
    const b = runCampaignSimulation(cfg);
    expect(a).toEqual(b);
  });
});
