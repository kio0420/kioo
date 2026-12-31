import { computeMaxRangeKm, computeTripBalance, validateTransportSpec } from './supply';
import type {
  BaseThroughputSpec,
  DailySnapshot,
  ForageSpec,
  MarchAction,
  RelayChainResult,
  SeasonPeriod,
  SimulationConfig,
  SimulationResult,
  TransportSpec,
} from './types';

/**
 * Evaluates maximum sustainable daily delivery across a multi-hop relay chain:
 *   0 = x_0 < x_1 < ... < x_m < x_{m+1} = frontKm
 *
 * Working backwards from the front leg, each leg k delivers outflow + garrison
 * demand at x_{k+1}, requiring (outflow / cargoRatio_k) loaded at x_k.
 * Both total fleet usage and base departure draw are affine functions of front
 * delivery Y, so the exact maximum Y is solved in closed form.
 */
export function computeRelayChainDelivery(
  transport: TransportSpec,
  frontKm: number,
  activeDepotDistancesKm: readonly number[],
  garrisonDemandPerDepotKg: number,
  baseThroughput: BaseThroughputSpec,
): RelayChainResult {
  validateTransportSpec(transport);

  const validDepots = activeDepotDistancesKm
    .filter((d) => d > 0 && d < frontKm)
    .sort((a, b) => a - b);

  const nodes = [0, ...validDepots, Math.max(0, frontKm)];
  const legDistancesKm: number[] = [];
  for (let i = 0; i < nodes.length - 1; i++) {
    legDistancesKm.push(nodes[i + 1] - nodes[i]);
  }
  const longestLegKm = legDistancesKm.length > 0 ? Math.max(...legDistancesKm) : 0;
  const totalGarrisonDemandKg = validDepots.length * garrisonDemandPerDepotKg;

  // Compute each leg's cargoRatio and roundTripDays
  const legs = legDistancesKm.map((dist) => {
    const trip = computeTripBalance(transport, dist);
    const roundTripDays = (2 * dist) / transport.speedKmPerDay + transport.turnaroundDays;
    return {
      dist,
      beyondLimit: trip.beyondLimit,
      cargoRatio: trip.cargoRatio,
      netDeliveryPerTripKg: trip.netDeliveryPerTripKg,
      roundTripDays,
    };
  });

  if (legs.some((l) => l.beyondLimit || l.cargoRatio <= 0)) {
    return {
      legDistancesKm,
      longestLegKm,
      chainBroken: true,
      dailyDeliveryKg: 0,
      baseDrawKg: 0,
      garrisonDemandKg: totalGarrisonDemandKg,
      bottleneck: 'range',
    };
  }

  // Express load departing node k as: load_k(Y) = slopeLoad_k * Y + constLoad_k
  // Express total active vehicles needed as: veh(Y) = slopeVeh * Y + constVeh
  let slopeOutflow = 1;
  let constOutflow = 0;
  let slopeVeh = 0;
  let constVeh = 0;

  for (let k = legs.length - 1; k >= 0; k--) {
    const leg = legs[k];
    // For interior depot k+1 (k < legs.length - 1), add its garrison demand
    const extraGarrison = k < legs.length - 1 ? garrisonDemandPerDepotKg : 0;
    const reqSlope = slopeOutflow;
    const reqConst = constOutflow + extraGarrison;

    // Load departing node k to deliver req at node k+1
    const depSlope = reqSlope / leg.cargoRatio;
    const depConst = reqConst / leg.cargoRatio;

    // Active vehicles needed on leg k: depLoad * roundTripDays / payloadKg
    const vehFactor = leg.roundTripDays <= 0 ? 1 / transport.payloadKg : leg.roundTripDays / transport.payloadKg;
    slopeVeh += depSlope * vehFactor;
    constVeh += depConst * vehFactor;

    slopeOutflow = depSlope;
    constOutflow = depConst;
  }

  const activeVehicles = transport.vehicleCount * transport.availabilityRate;
  const maxByFleet = slopeVeh > 0 ? Math.max(0, (activeVehicles - constVeh) / slopeVeh) : 0;

  const effectiveBaseCap =
    baseThroughput.capKgPerDay === null
      ? Number.POSITIVE_INFINITY
      : Math.max(0, baseThroughput.capKgPerDay * baseThroughput.inflowEfficiency);

  const maxByBase =
    Number.isFinite(effectiveBaseCap) && slopeOutflow > 0
      ? Math.max(0, (effectiveBaseCap - constOutflow) / slopeOutflow)
      : Number.POSITIVE_INFINITY;

  const dailyDeliveryKg = Math.min(maxByFleet, maxByBase);
  const baseDrawKg = slopeOutflow * dailyDeliveryKg + constOutflow;

  let bottleneck: RelayChainResult['bottleneck'] = 'none';
  if (dailyDeliveryKg <= 0) {
    bottleneck = maxByBase <= maxByFleet ? 'base_cap' : 'fleet';
  } else if (maxByBase < maxByFleet) {
    bottleneck = 'base_cap';
  } else {
    bottleneck = 'fleet';
  }

  return {
    legDistancesKm,
    longestLegKm,
    chainBroken: false,
    dailyDeliveryKg,
    baseDrawKg,
    garrisonDemandKg: totalGarrisonDemandKg,
    bottleneck,
  };
}

function buildInitialCells(routeLengthKm: number, forage: ForageSpec): number[] {
  const cellCount = Math.max(1, Math.ceil(routeLengthKm / forage.cellWidthKm));
  const cells: number[] = [];
  for (let i = 0; i < cellCount; i++) {
    const midKm = (i + 0.5) * forage.cellWidthKm;
    let multiplier = 1;
    if (forage.zones) {
      for (const z of forage.zones) {
        if (midKm >= z.startKm && midKm <= z.endKm) {
          multiplier *= z.stockMultiplier;
        }
      }
    }
    cells.push(Math.max(0, forage.stockPerKmKg * forage.cellWidthKm * multiplier));
  }
  return cells;
}

function getSeasonModifiers(
  day: number,
  seasons?: readonly SeasonPeriod[],
): { speedMultiplier: number; attritionMultiplier: number; forageMultiplier: number } {
  if (!seasons || seasons.length === 0) {
    return { speedMultiplier: 1, attritionMultiplier: 1, forageMultiplier: 1 };
  }
  for (const s of seasons) {
    if (day >= s.startDay && day <= s.endDay) {
      return {
        speedMultiplier: s.speedMultiplier,
        attritionMultiplier: s.attritionMultiplier,
        forageMultiplier: s.forageMultiplier ?? 1,
      };
    }
  }
  return { speedMultiplier: 1, attritionMultiplier: 1, forageMultiplier: 1 };
}

/**
 * Runs a deterministic day-by-day supply-line simulation with:
 * - Spatial foraging depletion (staying still exhausts local stock; retreating crosses depleted cells)
 * - Relay depots (shorter legs at the cost of garrison troops & setup time)
 * - Shortfall cascade (shortfall -> troop & transport losses -> lower future delivery)
 */
export function runCampaignSimulation(config: SimulationConfig): SimulationResult {
  validateTransportSpec(config.transport);

  const cellStocks = buildInitialCells(config.routeLengthKm, config.forage);
  const plannedDepots = [...config.depotDistancesKm]
    .filter((d) => d > 0 && d < config.routeLengthKm)
    .sort((a, b) => a - b);

  // Track the day each planned depot was first reached by the advancing army
  const depotReachedDay = new Map<number, number>();
  const depotEstablished = new Set<number>();

  let positionKm = 0;
  let peakDistanceKm = 0;
  let frontTroops = config.initialTroops;
  let garrisonTroops = 0;
  let currentVehicles = config.transport.vehicleCount;
  let cumulativeTroopLoss = 0;
  let totalDeliveredKg = 0;
  let totalForagedKg = 0;
  let totalShortfallKg = 0;
  let firstShortfallDay: number | null = null;
  let firstChainBreakDay: number | null = null;

  const days: DailySnapshot[] = [];

  // Flatten orders into daily actions
  const schedule: Array<{ action: MarchAction; paceKmPerDay: number; targetKm?: number }> = [];
  for (const order of config.orders) {
    const count = Math.max(0, Math.round(order.days));
    for (let i = 0; i < count; i++) {
      schedule.push({
        action: order.action,
        paceKmPerDay: order.paceKmPerDay ?? 0,
        targetKm: order.targetKm,
      });
    }
  }

  for (let dayIdx = 0; dayIdx < schedule.length; dayIdx++) {
    const day = dayIdx + 1;
    const step = schedule[dayIdx];
    const season = getSeasonModifiers(day, config.seasons);

    // 1. Movement
    if (step.action === 'advance') {
      const pace = step.paceKmPerDay * season.speedMultiplier;
      const cap = step.targetKm !== undefined ? Math.min(config.routeLengthKm, step.targetKm) : config.routeLengthKm;
      positionKm = Math.min(cap, positionKm + pace);
    } else if (step.action === 'retreat') {
      const pace = step.paceKmPerDay * season.speedMultiplier;
      const floor = step.targetKm !== undefined ? Math.max(0, step.targetKm) : 0;
      positionKm = Math.max(floor, positionKm - pace);
    }
    if (positionKm > peakDistanceKm) peakDistanceKm = positionKm;

    // 2. Relay depot activation (deducts garrison from front troops once established)
    for (const dKm of plannedDepots) {
      if (positionKm >= dKm && !depotReachedDay.has(dKm)) {
        depotReachedDay.set(dKm, day);
      }
      const reached = depotReachedDay.get(dKm);
      if (
        reached !== undefined &&
        !depotEstablished.has(dKm) &&
        day - reached >= config.depot.setupDays
      ) {
        const assigned = Math.min(frontTroops, config.depot.garrisonPerDepot);
        frontTroops -= assigned;
        garrisonTroops += assigned;
        depotEstablished.add(dKm);
      }
    }

    // Active depots behind current front
    const activeDepots = plannedDepots.filter((dKm) => depotEstablished.has(dKm) && dKm < positionKm);

    // 3. Seasonal effective transport spec
    // Note: for slow-speed mud/monsoon, speed drops and effective burn/km rises when transport is daily-fed,
    // kept uniform here via speedMultiplier on speedKmPerDay (and burnPerKmKg inversely scaled only if needed;
    // in M1 we apply speedMultiplier to travel speed and keep burnPerKmKg invariant to preserve T01 D_max clarity).
    const todayTransport: TransportSpec = {
      ...config.transport,
      speedKmPerDay: Math.max(1, config.transport.speedKmPerDay * season.speedMultiplier),
      vehicleCount: Math.max(1e-6, currentVehicles),
    };

    const effectiveMaxRangeKm = computeMaxRangeKm(todayTransport);
    const dailyDemandKg = frontTroops * config.demandPerTroopKg;
    const garrisonDemandPerDepotKg = config.depot.garrisonPerDepot * config.demandPerTroopKg;

    // 4. Supply delivery through relay chain
    const chain = computeRelayChainDelivery(
      todayTransport,
      positionKm,
      activeDepots,
      garrisonDemandPerDepotKg,
      config.baseThroughput,
    );

    const dailyDeliveryKg = currentVehicles < 1 ? 0 : chain.dailyDeliveryKg;

    // 5. Local foraging & cell depletion
    const cellIdx = Math.min(
      cellStocks.length - 1,
      Math.max(0, Math.floor(positionKm / config.forage.cellWidthKm)),
    );
    const effectiveForageEff = Math.min(1, Math.max(0, config.forage.efficiency * season.forageMultiplier));
    const potentialForageKg = cellStocks[cellIdx] * effectiveForageEff;
    const remainingNeedKg = Math.max(0, dailyDemandKg - dailyDeliveryKg);
    const dailyForageKg = Math.min(potentialForageKg, remainingNeedKg);
    cellStocks[cellIdx] = Math.max(0, cellStocks[cellIdx] - dailyForageKg);

    // 6. Shortfall & cascade attrition
    const dailyShortfallKg = Math.max(0, dailyDemandKg - dailyDeliveryKg - dailyForageKg);
    const shortfallRatio = dailyDemandKg > 0 ? dailyShortfallKg / dailyDemandKg : 0;

    if (dailyShortfallKg > 1 && firstShortfallDay === null) {
      firstShortfallDay = day;
    }
    if (chain.chainBroken && firstChainBreakDay === null) {
      firstChainBreakDay = day;
    }

    const troopLossRate = Math.min(
      0.5,
      config.attrition.baseTroopRatePerDay +
        config.attrition.shortfallTroopRatePerDay * shortfallRatio * season.attritionMultiplier,
    );
    const troopLossToday = frontTroops * troopLossRate;
    frontTroops = Math.max(0, frontTroops - troopLossToday);
    cumulativeTroopLoss += troopLossToday;

    const vehicleLossRate = Math.min(
      0.5,
      config.attrition.baseTransportRatePerDay +
        config.attrition.shortfallTransportRatePerDay * shortfallRatio * season.attritionMultiplier,
    );
    currentVehicles = Math.max(0, currentVehicles * (1 - vehicleLossRate));

    totalDeliveredKg += dailyDeliveryKg;
    totalForagedKg += dailyForageKg;
    totalShortfallKg += dailyShortfallKg;

    days.push({
      day,
      action: step.action,
      positionKm,
      frontTroops,
      garrisonTroops,
      totalTroops: frontTroops + garrisonTroops,
      activeDepotCount: activeDepots.length,
      currentVehicles,
      effectiveMaxRangeKm,
      longestLegKm: chain.longestLegKm,
      chainBroken: chain.chainBroken,
      bottleneck: chain.bottleneck,
      dailyDemandKg,
      dailyDeliveryKg,
      dailyForageKg,
      dailyShortfallKg,
      shortfallRatio,
      localCellStockKg: cellStocks[cellIdx],
      troopLossToday,
      cumulativeTroopLoss,
    });
  }

  const finalTotalTroops = frontTroops + garrisonTroops;

  return {
    days,
    finalCellStocksKg: cellStocks,
    summary: {
      totalDays: days.length,
      peakDistanceKm,
      finalDistanceKm: positionKm,
      initialTroops: config.initialTroops,
      finalFrontTroops: frontTroops,
      finalTotalTroops,
      totalTroopLoss: cumulativeTroopLoss,
      survivalRatio: config.initialTroops > 0 ? finalTotalTroops / config.initialTroops : 0,
      firstShortfallDay,
      firstChainBreakDay,
      finalVehicles: currentVehicles,
      totalDeliveredKg,
      totalForagedKg,
      totalShortfallKg,
    },
  };
}
