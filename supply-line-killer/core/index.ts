export type {
  AttritionSpec,
  BaseThroughputSpec,
  CurvePoint,
  DailySnapshot,
  DailySupplyResult,
  DepotSpec,
  ForageSpec,
  ForageZone,
  MarchAction,
  MarchOrder,
  RelayChainResult,
  SeasonPeriod,
  SimulationConfig,
  SimulationResult,
  SimulationSummary,
  SupplyLineInput,
  TransportSpec,
  TripBalance,
} from './types';

export type {
  ObjectiveCheck,
  PlanBounds,
  PlayerPlan,
  ScenarioEvaluation,
  ScenarioObjective,
} from './scenarios';

export {
  computeDailySupply,
  computeMaxRangeKm,
  computeTripBalance,
  sampleDeliveryCurve,
  validateTransportSpec,
} from './supply';

export { computeRelayChainDelivery, runCampaignSimulation } from './simulation';

export {
  buildEvenDepots,
  buildOrdersFromPlan,
  clampPlan,
  evaluateScenario,
} from './scenarios';
