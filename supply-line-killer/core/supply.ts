import type {
  CurvePoint,
  DailySupplyResult,
  SupplyLineInput,
  TransportSpec,
  TripBalance,
} from './types';

function assertFinitePositive(value: number, name: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} must be a finite positive number, got ${value}`);
  }
}

function assertFiniteNonNegative(value: number, name: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} must be a finite non-negative number, got ${value}`);
  }
}

export function validateTransportSpec(transport: TransportSpec): void {
  assertFinitePositive(transport.payloadKg, 'payloadKg');
  assertFinitePositive(transport.burnPerKmKg, 'burnPerKmKg');
  assertFinitePositive(transport.speedKmPerDay, 'speedKmPerDay');
  assertFiniteNonNegative(transport.turnaroundDays, 'turnaroundDays');
  assertFinitePositive(transport.vehicleCount, 'vehicleCount');
  if (!Number.isFinite(transport.availabilityRate) || transport.availabilityRate <= 0 || transport.availabilityRate > 1) {
    throw new RangeError(`availabilityRate must be in (0, 1], got ${transport.availabilityRate}`);
  }
}

/**
 * Maximum one-way distance at which net cargo reaches zero:
 *   D_max = payloadKg / (2 * burnPerKmKg)
 */
export function computeMaxRangeKm(transport: TransportSpec): number {
  validateTransportSpec(transport);
  return transport.payloadKg / (2 * transport.burnPerKmKg);
}

/**
 * Computes single-trip mass balance for one transport unit.
 * Conservation invariant: actualSelfBurnKg + netDeliveryPerTripKg === payloadKg
 * and cargoRatio + selfBurnRatio === 1.
 */
export function computeTripBalance(transport: TransportSpec, distanceKm: number): TripBalance {
  validateTransportSpec(transport);
  assertFiniteNonNegative(distanceKm, 'distanceKm');

  const maxRangeKm = transport.payloadKg / (2 * transport.burnPerKmKg);
  const theoreticalRoundTripBurnKg = 2 * distanceKm * transport.burnPerKmKg;
  const rawNet = transport.payloadKg - theoreticalRoundTripBurnKg;
  const beyondLimit = rawNet <= 0;
  const netDeliveryPerTripKg = beyondLimit ? 0 : rawNet;
  const actualSelfBurnKg = transport.payloadKg - netDeliveryPerTripKg;
  const outboundBurnKg = Math.min(actualSelfBurnKg, distanceKm * transport.burnPerKmKg);
  const returnBurnKg = actualSelfBurnKg - outboundBurnKg;

  const cargoRatio = netDeliveryPerTripKg / transport.payloadKg;
  const selfBurnRatio = actualSelfBurnKg / transport.payloadKg;

  return {
    distanceKm,
    maxRangeKm,
    distanceRatio: distanceKm / maxRangeKm,
    beyondLimit,
    payloadKg: transport.payloadKg,
    theoreticalRoundTripBurnKg,
    actualSelfBurnKg,
    outboundBurnKg,
    returnBurnKg,
    netDeliveryPerTripKg,
    cargoRatio,
    selfBurnRatio,
  };
}

/**
 * Computes daily throughput and front-line shortfall for a supply line.
 */
export function computeDailySupply(input: SupplyLineInput): DailySupplyResult {
  const trip = computeTripBalance(input.transport, input.distanceKm);
  assertFiniteNonNegative(input.dailyDemandKg, 'dailyDemandKg');
  assertFiniteNonNegative(input.dailyForageKg, 'dailyForageKg');

  const activeVehicles = input.transport.vehicleCount * input.transport.availabilityRate;
  const roundTripDays = (2 * input.distanceKm) / input.transport.speedKmPerDay + input.transport.turnaroundDays;

  const dailyDeliveryKg =
    trip.netDeliveryPerTripKg <= 0
      ? 0
      : roundTripDays <= 0
        ? activeVehicles * trip.netDeliveryPerTripKg
        : (activeVehicles * trip.netDeliveryPerTripKg) / roundTripDays;

  const totalAvailableKg = dailyDeliveryKg + input.dailyForageKg;
  const dailyShortfallKg = Math.max(0, input.dailyDemandKg - totalAvailableKg);
  const dailySurplusKg = Math.max(0, totalAvailableKg - input.dailyDemandKg);
  const coverageRatio =
    input.dailyDemandKg === 0 ? 1 : Math.min(1, totalAvailableKg / input.dailyDemandKg);

  return {
    trip,
    activeVehicles,
    roundTripDays,
    dailyDeliveryKg,
    dailyForageKg: input.dailyForageKg,
    dailyDemandKg: input.dailyDemandKg,
    dailyShortfallKg,
    dailySurplusKg,
    coverageRatio,
  };
}

const DEFAULT_SAMPLE_RATIOS: readonly number[] = [0, 0.25, 0.5, 0.75, 1];

/**
 * Evaluates net cargo and daily throughput across normalized distance ratios (d / D_max).
 */
export function sampleDeliveryCurve(
  transport: TransportSpec,
  ratios: readonly number[] = DEFAULT_SAMPLE_RATIOS,
): CurvePoint[] {
  const maxRangeKm = computeMaxRangeKm(transport);
  return ratios.map((ratio) => {
    assertFiniteNonNegative(ratio, 'ratio');
    const distanceKm = ratio * maxRangeKm;
    const daily = computeDailySupply({
      transport,
      distanceKm,
      dailyDemandKg: 0,
      dailyForageKg: 0,
    });
    return {
      distanceKm,
      distanceRatio: ratio,
      netDeliveryPerTripKg: daily.trip.netDeliveryPerTripKg,
      cargoRatio: daily.trip.cargoRatio,
      selfBurnRatio: daily.trip.selfBurnRatio,
      dailyDeliveryKg: daily.dailyDeliveryKg,
    };
  });
}
