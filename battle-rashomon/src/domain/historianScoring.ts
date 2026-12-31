import rawHistorianCases from '../../data/historian-cases.json';

export interface HistorianSliderBounds {
  min: number;
  max: number;
  step: number;
}

export interface IntervalEstimate {
  min: number;
  max: number;
}

export interface HistorianExcerpt {
  side_label: string;
  text: string;
  source_id: string;
}

export interface HistorianClue {
  order: number;
  title: string;
  body: string;
  hint_tag: string;
}

export interface HistorianAnswer {
  min: number;
  max: number;
  assessment_id: string;
  reasoning: string;
}

export interface HistorianCase {
  id: string;
  battle_id: string;
  title: string;
  question: string;
  unit: string;
  unit_label: string;
  slider_bounds: HistorianSliderBounds;
  initial_guess: IntervalEstimate;
  initial_excerpts: HistorianExcerpt[];
  clues: HistorianClue[];
  answer: HistorianAnswer;
}

export type HistorianCalibration =
  | 'calibrated'
  | 'too_wide'
  | 'near_miss'
  | 'too_narrow_miss';

export interface HistorianScoreResult {
  score: number;
  calibration: HistorianCalibration;
  calibrationLabel: string;
  diagnosis: string;
  distance: number;
  excessWidth: number;
  overlaps: boolean;
  normalizedEstimate: IntervalEstimate;
  normalizedReference: IntervalEstimate;
}

export interface HistorianEstimateStep {
  step: number;
  label: string;
  estimate: IntervalEstimate;
}

export interface HistorianSessionState {
  activeCaseId: string;
  estimate: IntervalEstimate;
  revealedClues: number;
  history: HistorianEstimateStep[];
  revealed: boolean;
  scoreResult: HistorianScoreResult | null;
  completedScores: Record<string, HistorianScoreResult>;
}

const DISTANCE_WEIGHT = 1.6;
const WIDTH_WEIGHT = 0.45;
const MAX_CALIBRATED_EXCESS_WIDTH = 1.1;
const MAX_NEAR_MISS_DISTANCE = 0.35;

function clampNonNegative(value: number): number {
  if (!Number.isFinite(value) || value < 0) {
    return 0;
  }
  return value;
}

export function normalizeInterval(interval: IntervalEstimate): IntervalEstimate {
  const a = clampNonNegative(interval.min);
  const b = clampNonNegative(interval.max);
  return a <= b ? { min: a, max: b } : { min: b, max: a };
}

function logTransform(value: number): number {
  return Math.log(value + 1);
}

export function loadHistorianCases(): HistorianCase[] {
  return (rawHistorianCases as HistorianCase[]).map((item) => ({
    ...item,
    slider_bounds: { ...item.slider_bounds },
    initial_guess: { ...item.initial_guess },
    initial_excerpts: item.initial_excerpts.map((excerpt) => ({ ...excerpt })),
    clues: [...item.clues]
      .map((clue) => ({ ...clue }))
      .sort((a, b) => a.order - b.order),
    answer: { ...item.answer },
  }));
}

export function scoreIntervalEstimate(
  estimate: { min: number; max: number },
  reference: { min: number; max: number },
): HistorianScoreResult {
  const normalizedEstimate = normalizeInterval(estimate);
  const normalizedReference = normalizeInterval(reference);

  const uMin = normalizedEstimate.min;
  const uMax = normalizedEstimate.max;
  const rMin = normalizedReference.min;
  const rMax = normalizedReference.max;

  const overlaps = uMax >= rMin && uMin <= rMax;
  const distance = overlaps
    ? 0
    : Math.min(
        Math.abs(logTransform(uMax) - logTransform(rMin)),
        Math.abs(logTransform(uMin) - logTransform(rMax)),
      );

  const userLogWidth = logTransform(uMax) - logTransform(uMin);
  const referenceLogWidth = logTransform(rMax) - logTransform(rMin);
  const excessWidth = Math.max(0, userLogWidth - referenceLogWidth);

  const rawScore =
    100 * Math.exp(-(DISTANCE_WEIGHT * distance + WIDTH_WEIGHT * excessWidth));
  const score = Math.max(0, Math.min(100, Math.round(rawScore)));

  let calibration: HistorianCalibration;
  let calibrationLabel: string;
  let diagnosis: string;

  if (distance === 0 && excessWidth <= MAX_CALIBRATED_EXCESS_WIDTH) {
    calibration = 'calibrated';
    calibrationLabel = '精準校準';
    diagnosis =
      '你的估計區間涵蓋了後來綜合雙邊檔案的研究結論，且區間收斂得宜，兼具準確性與實質資訊量。';
  } else if (distance === 0) {
    calibration = 'too_wide';
    calibrationLabel = '命中但區間過寬';
    diagnosis =
      '你的估計區間雖涵蓋研究結論，但跨度過於寬鬆、資訊價值偏低；可再依據線索的統計口徑與規模上限收窄範圍。';
  } else if (distance <= MAX_NEAR_MISS_DISTANCE) {
    calibration = 'near_miss';
    calibrationLabel = '接近結論';
    diagnosis =
      '你的估計區間未與研究結論重疊，但已相當接近；微調統計口徑或略放寬不確定區間即可命中。';
  } else {
    calibration = 'too_narrow_miss';
    calibrationLabel = '偏離結論';
    diagnosis =
      '你的估計區間過窄，或受單邊戰報與口徑差異誤導，與後來綜合雙邊檔案的研究結論有明顯落差。';
  }

  return {
    score,
    calibration,
    calibrationLabel,
    diagnosis,
    distance,
    excessWidth,
    overlaps,
    normalizedEstimate,
    normalizedReference,
  };
}

function findCase(
  cases: HistorianCase[],
  caseId: string,
): HistorianCase | undefined {
  return cases.find((item) => item.id === caseId);
}

function formatStepLabel(revealedClues: number, isFinal = false): string {
  if (revealedClues === 0) {
    return isFinal ? '翻開線索前（直接揭曉）' : '翻開線索前';
  }
  return isFinal
    ? `第 ${revealedClues} 張線索後（最終估計）`
    : `第 ${revealedClues} 張線索後`;
}

export function createInitialHistorianState(
  cases: HistorianCase[],
  initialCaseId?: string,
): HistorianSessionState {
  const sourceCases = cases.length > 0 ? cases : loadHistorianCases();
  const activeCase =
    (initialCaseId ? findCase(sourceCases, initialCaseId) : undefined) ??
    sourceCases[0];

  if (!activeCase) {
    return {
      activeCaseId: '',
      estimate: { min: 0, max: 0 },
      revealedClues: 0,
      history: [],
      revealed: false,
      scoreResult: null,
      completedScores: {},
    };
  }

  return {
    activeCaseId: activeCase.id,
    estimate: normalizeInterval(activeCase.initial_guess),
    revealedClues: 0,
    history: [],
    revealed: false,
    scoreResult: null,
    completedScores: {},
  };
}

export function selectHistorianCase(
  state: HistorianSessionState,
  caseId: string,
  cases: HistorianCase[] = loadHistorianCases(),
): HistorianSessionState {
  const targetCase = findCase(cases, caseId);
  if (!targetCase) {
    return state;
  }

  return {
    activeCaseId: targetCase.id,
    estimate: normalizeInterval(targetCase.initial_guess),
    revealedClues: 0,
    history: [],
    revealed: false,
    scoreResult: null,
    completedScores: { ...state.completedScores },
  };
}

export function updateHistorianEstimate(
  state: HistorianSessionState,
  min: number,
  max: number,
): HistorianSessionState {
  if (state.revealed) {
    return state;
  }

  const normalized = normalizeInterval({ min, max });
  return {
    ...state,
    estimate: normalized,
  };
}

export function revealNextClue(
  state: HistorianSessionState,
  cases: HistorianCase[] = loadHistorianCases(),
): HistorianSessionState {
  if (state.revealed) {
    return state;
  }

  const activeCase = findCase(cases, state.activeCaseId);
  if (!activeCase || state.revealedClues >= activeCase.clues.length) {
    return state;
  }

  const stepEntry: HistorianEstimateStep = {
    step: state.revealedClues,
    label: formatStepLabel(state.revealedClues, false),
    estimate: { ...state.estimate },
  };

  return {
    ...state,
    revealedClues: state.revealedClues + 1,
    history: [...state.history, stepEntry],
  };
}

export function revealHistorianAnswer(
  state: HistorianSessionState,
  cases: HistorianCase[] = loadHistorianCases(),
): HistorianSessionState {
  if (state.revealed) {
    return state;
  }

  const activeCase = findCase(cases, state.activeCaseId);
  if (!activeCase) {
    return state;
  }

  const scoreResult = scoreIntervalEstimate(state.estimate, activeCase.answer);
  const finalEntry: HistorianEstimateStep = {
    step: state.revealedClues,
    label: formatStepLabel(state.revealedClues, true),
    estimate: { ...state.estimate },
  };

  return {
    ...state,
    history: [...state.history, finalEntry],
    revealed: true,
    scoreResult,
    completedScores: {
      ...state.completedScores,
      [activeCase.id]: scoreResult,
    },
  };
}

export function resetHistorianCase(
  state: HistorianSessionState,
  cases: HistorianCase[] = loadHistorianCases(),
): HistorianSessionState {
  const activeCase = findCase(cases, state.activeCaseId);
  if (!activeCase) {
    return state;
  }

  return {
    ...state,
    estimate: normalizeInterval(activeCase.initial_guess),
    revealedClues: 0,
    history: [],
    revealed: false,
    scoreResult: null,
    completedScores: { ...state.completedScores },
  };
}
