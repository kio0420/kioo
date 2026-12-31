import { describe, expect, it } from 'vitest';
import {
  computeDailySupply,
  computeMaxRangeKm,
  computeTripBalance,
  sampleDeliveryCurve,
  type TransportSpec,
} from '../core/index';

const WAGON: TransportSpec = {
  payloadKg: 1500,
  burnPerKmKg: 2.0,
  speedKmPerDay: 20,
  turnaroundDays: 1,
  vehicleCount: 25000,
  availabilityRate: 0.75,
};

const TRUCK: TransportSpec = {
  payloadKg: 3000,
  burnPerKmKg: 0.5,
  speedKmPerDay: 200,
  turnaroundDays: 1,
  vehicleCount: 7000,
  availabilityRate: 0.67,
};

const PORTER: TransportSpec = {
  payloadKg: 25,
  burnPerKmKg: 0.1,
  speedKmPerDay: 10,
  turnaroundDays: 0.5,
  vehicleCount: 15000,
  availabilityRate: 0.7,
};

describe('T01 & T04: core supply-line formulas', () => {
  it('matches hand-calculated max ranges for wagon, truck, and porter', () => {
    expect(computeMaxRangeKm(WAGON)).toBeCloseTo(375, 10);
    expect(computeMaxRangeKm(TRUCK)).toBeCloseTo(3000, 10);
    expect(computeMaxRangeKm(PORTER)).toBeCloseTo(125, 10);
  });

  it('matches 25%, 50%, 75%, 100% hand-calculated net deliveries', () => {
    const wagonCurve = sampleDeliveryCurve(WAGON);
    expect(wagonCurve.map((p) => p.netDeliveryPerTripKg)).toEqual([1500, 1125, 750, 375, 0]);

    const truckCurve = sampleDeliveryCurve(TRUCK);
    expect(truckCurve.map((p) => p.netDeliveryPerTripKg)).toEqual([3000, 2250, 1500, 750, 0]);

    const porterCurve = sampleDeliveryCurve(PORTER);
    expect(porterCurve.map((p) => p.netDeliveryPerTripKg)).toEqual([25, 18.75, 12.5, 6.25, 0]);
  });

  it('produces identical normalized cargo-ratio curves across all transport types', () => {
    const ratios = [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1.0, 1.2];
    const w = sampleDeliveryCurve(WAGON, ratios).map((p) => Number(p.cargoRatio.toFixed(10)));
    const t = sampleDeliveryCurve(TRUCK, ratios).map((p) => Number(p.cargoRatio.toFixed(10)));
    const p = sampleDeliveryCurve(PORTER, ratios).map((p) => Number(p.cargoRatio.toFixed(10)));
    expect(w).toEqual(t);
    expect(t).toEqual(p);
  });

  it('strictly conserves mass across all distances including beyond maxRangeKm', () => {
    for (const spec of [WAGON, TRUCK, PORTER]) {
      const maxRange = computeMaxRangeKm(spec);
      for (const factor of [0, 0.1, 0.25, 0.5, 0.75, 0.999, 1.0, 1.5, 3.0]) {
        const trip = computeTripBalance(spec, maxRange * factor);
        expect(trip.actualSelfBurnKg + trip.netDeliveryPerTripKg).toBeCloseTo(spec.payloadKg, 9);
        expect(trip.outboundBurnKg + trip.returnBurnKg).toBeCloseTo(trip.actualSelfBurnKg, 9);
        expect(trip.cargoRatio + trip.selfBurnRatio).toBeCloseTo(1, 9);
        if (factor >= 1.0) {
          expect(trip.beyondLimit).toBe(true);
          expect(trip.netDeliveryPerTripKg).toBe(0);
          expect(trip.cargoRatio).toBe(0);
          expect(trip.selfBurnRatio).toBe(1);
        }
      }
    }
  });

  it('computes daily delivery and shortfall deterministically', () => {
    const distanceKm = 187.5; // 50% of WAGON maxRange
    const result = computeDailySupply({
      transport: WAGON,
      distanceKm,
      dailyDemandKg: 1_800_000,
      dailyForageKg: 450_000,
    });

    // activeVehicles = 25000 * 0.75 = 18750
    // netDeliveryPerTripKg = 750
    // roundTripDays = (2 * 187.5) / 20 + 1 = 19.75
    const expectedDaily = (18750 * 750) / 19.75;
    expect(result.activeVehicles).toBe(18750);
    expect(result.roundTripDays).toBeCloseTo(19.75, 10);
    expect(result.dailyDeliveryKg).toBeCloseTo(expectedDaily, 6);
    expect(result.dailyShortfallKg).toBeCloseTo(1_800_000 - expectedDaily - 450_000, 6);

    // Beyond limit -> daily delivery is strictly 0
    const collapsed = computeDailySupply({
      transport: PORTER,
      distanceKm: 180, // > 125 km
      dailyDemandKg: 102_000,
      dailyForageKg: 5_000,
    });
    expect(collapsed.dailyDeliveryKg).toBe(0);
    expect(collapsed.dailyShortfallKg).toBe(97_000);
  });

  it('rejects invalid parameters', () => {
    expect(() => computeMaxRangeKm({ ...WAGON, payloadKg: 0 })).toThrow(RangeError);
    expect(() => computeMaxRangeKm({ ...WAGON, burnPerKmKg: -1 })).toThrow(RangeError);
    expect(() => computeMaxRangeKm({ ...WAGON, availabilityRate: 1.2 })).toThrow(RangeError);
    expect(() => computeTripBalance(WAGON, -5)).toThrow(RangeError);
  });
});
