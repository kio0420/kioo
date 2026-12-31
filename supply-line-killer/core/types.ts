/**
 * Pure domain types for the universal supply-line model (M0 + M1).
 * All units follow SI: distance in km, mass in kg, time in days.
 */

export interface TransportSpec {
  /** Single-unit full load at depot departure (kg). */
  readonly payloadKg: number;
  /** Self-consumption per kilometer traveled (kg/km). */
  readonly burnPerKmKg: number;
  /** Average travel speed along the supply line (km/day). */
  readonly speedKmPerDay: number;
  /** Fixed loading/unloading turnaround overhead per round trip (days). */
  readonly turnaroundDays: number;
  /** Total assigned transport units (vehicles or porters). */
  readonly vehicleCount: number;
  /** Operational availability ratio in (0, 1]. */
  readonly availabilityRate: number;
}

export interface SupplyLineInput {
  readonly transport: TransportSpec;
  /** One-way distance from depot to front line (km). */
  readonly distanceKm: number;
  /** Front-line daily total supply demand (kg/day). */
  readonly dailyDemandKg: number;
  /** Daily local procurement / foraging supply (kg/day). */
  readonly dailyForageKg: number;
}

export interface TripBalance {
  readonly distanceKm: number;
  readonly maxRangeKm: number;
  /** Ratio distanceKm / maxRangeKm (>= 1 means at or beyond collapse limit). */
  readonly distanceRatio: number;
  readonly beyondLimit: boolean;
  readonly payloadKg: number;
  /** Unclamped 2 * distanceKm * burnPerKmKg (kg). */
  readonly theoreticalRoundTripBurnKg: number;
  /** Actual self-consumption bounded by payloadKg (kg). */
  readonly actualSelfBurnKg: number;
  /** Self-consumption on the outbound leg (kg). */
  readonly outboundBurnKg: number;
  /** Self-consumption reserved for the return leg (kg). */
  readonly returnBurnKg: number;
  /** Net cargo delivered to the front per round trip (kg). Strictly 0 when beyondLimit. */
  readonly netDeliveryPerTripKg: number;
  /** Fraction of payload delivered as net cargo in [0, 1]. */
  readonly cargoRatio: number;
  /** Fraction of payload consumed by the convoy itself in [0, 1]. */
  readonly selfBurnRatio: number;
}

export interface DailySupplyResult {
  readonly trip: TripBalance;
  readonly activeVehicles: number;
  readonly roundTripDays: number;
  readonly dailyDeliveryKg: number;
  readonly dailyForageKg: number;
  readonly dailyDemandKg: number;
  readonly dailyShortfallKg: number;
  readonly dailySurplusKg: number;
  /** Fraction of daily demand met by delivery + forage, clamped to [0, 1]. */
  readonly coverageRatio: number;
}

export interface CurvePoint {
  readonly distanceKm: number;
  readonly distanceRatio: number;
  readonly netDeliveryPerTripKg: number;
  readonly cargoRatio: number;
  readonly selfBurnRatio: number;
  readonly dailyDeliveryKg: number;
}

/* ---------------- M1 Dynamic Simulation Types ---------------- */

export interface ForageZone {
  readonly startKm: number;
  readonly endKm: number;
  readonly stockMultiplier: number;
}

export interface ForageSpec {
  /** Spatial cell width along the 1D route (km). */
  readonly cellWidthKm: number;
  /** Baseline local supply stock per kilometer of route (kg/km). */
  readonly stockPerKmKg: number;
  /** Fraction of current cell stock that can be gathered per day in [0, 1]. */
  readonly efficiency: number;
  /** Optional spatial multipliers (e.g. arid zones or devastated belts). */
  readonly zones?: readonly ForageZone[];
}

export interface DepotSpec {
  /** Garrison troops required per active relay depot. */
  readonly garrisonPerDepot: number;
  /** Days required to establish a depot once the front passes its location. */
  readonly setupDays: number;
}

export interface AttritionSpec {
  /** Baseline daily non-combat march/disease attrition rate in [0, 1). */
  readonly baseTroopRatePerDay: number;
  /** Additional daily troop attrition rate at 100% supply shortfall. */
  readonly shortfallTroopRatePerDay: number;
  /** Baseline daily transport wear/breakdown loss rate in [0, 1). */
  readonly baseTransportRatePerDay: number;
  /** Additional daily transport loss rate at 100% supply shortfall. */
  readonly shortfallTransportRatePerDay: number;
}

export interface SeasonPeriod {
  readonly startDay: number;
  readonly endDay: number;
  /** Multiplier applied to transport speed (e.g. 0.6 in mud/monsoon). */
  readonly speedMultiplier: number;
  /** Multiplier applied to shortfall attrition (e.g. 1.8 in winter/monsoon). */
  readonly attritionMultiplier: number;
  /** Optional multiplier applied to foraging efficiency. */
  readonly forageMultiplier?: number;
}

export type MarchAction = 'advance' | 'hold' | 'retreat';

export interface MarchOrder {
  readonly action: MarchAction;
  /** Number of days to execute this order. */
  readonly days: number;
  /** Daily movement speed for advance/retreat (km/day). Ignored for hold. */
  readonly paceKmPerDay?: number;
  /** Optional stop distance cap (km). */
  readonly targetKm?: number;
}

export interface BaseThroughputSpec {
  /** Maximum cargo departing base per day (kg/day), null if unconstrained. */
  readonly capKgPerDay: number | null;
  /** Fraction of base cap arriving safely (e.g. maritime/route interdiction), in (0, 1]. */
  readonly inflowEfficiency: number;
}

export interface SimulationConfig {
  readonly routeLengthKm: number;
  readonly initialTroops: number;
  /** Daily total supply requirement per soldier (kg/person/day). */
  readonly demandPerTroopKg: number;
  readonly transport: TransportSpec;
  readonly forage: ForageSpec;
  readonly depot: DepotSpec;
  readonly attrition: AttritionSpec;
  readonly baseThroughput: BaseThroughputSpec;
  /** Planned relay depot distances along the route (km). */
  readonly depotDistancesKm: readonly number[];
  readonly orders: readonly MarchOrder[];
  readonly seasons?: readonly SeasonPeriod[];
}

export interface RelayChainResult {
  readonly legDistancesKm: readonly number[];
  readonly longestLegKm: number;
  readonly chainBroken: boolean;
  readonly dailyDeliveryKg: number;
  readonly baseDrawKg: number;
  readonly garrisonDemandKg: number;
  readonly bottleneck: 'none' | 'range' | 'fleet' | 'base_cap';
}

export interface DailySnapshot {
  readonly day: number;
  readonly action: MarchAction;
  readonly positionKm: number;
  readonly frontTroops: number;
  readonly garrisonTroops: number;
  readonly totalTroops: number;
  readonly activeDepotCount: number;
  readonly currentVehicles: number;
  readonly effectiveMaxRangeKm: number;
  readonly longestLegKm: number;
  readonly chainBroken: boolean;
  readonly bottleneck: RelayChainResult['bottleneck'];
  readonly dailyDemandKg: number;
  readonly dailyDeliveryKg: number;
  readonly dailyForageKg: number;
  readonly dailyShortfallKg: number;
  readonly shortfallRatio: number;
  readonly localCellStockKg: number;
  readonly troopLossToday: number;
  readonly cumulativeTroopLoss: number;
}

export interface SimulationSummary {
  readonly totalDays: number;
  readonly peakDistanceKm: number;
  readonly finalDistanceKm: number;
  readonly initialTroops: number;
  readonly finalFrontTroops: number;
  readonly finalTotalTroops: number;
  readonly totalTroopLoss: number;
  readonly survivalRatio: number;
  readonly firstShortfallDay: number | null;
  readonly firstChainBreakDay: number | null;
  readonly finalVehicles: number;
  readonly totalDeliveredKg: number;
  readonly totalForagedKg: number;
  readonly totalShortfallKg: number;
}

export interface SimulationResult {
  readonly days: readonly DailySnapshot[];
  readonly finalCellStocksKg: readonly number[];
  readonly summary: SimulationSummary;
}
