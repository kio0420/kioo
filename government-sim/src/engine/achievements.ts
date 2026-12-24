import { averageSupport } from './game';
import { ownLaws } from './laws';
import { groupEntries } from './types';
import type { GameState } from './types';

const won = (s: GameState) => s.history.filter((x) => x.election?.won).length;
const solvedMany = (s: GameState) => (s.politics?.tally.crisesSolved ?? 0) >= 3;

/** 成就條件。每個月月底檢查，用過作弊的局不算。 */
const TESTS = {
  reelected: (s) => won(s) >= 1,
  complete: (s) => s.outcome === 'complete',
  landslide: (s) => s.history.some((x) => x.election?.won && x.election.share >= 55),
  lawmaker: (s) => ownLaws(s).length >= 15,
  surplus: (s) => s.stats.treasury >= 100,
  miracle: (s) => s.stats.economy >= 85,
  harmony: (s) => s.month > 12 && groupEntries(s.groups).every(([, x]) => x.support >= 50),
  firefighter: solvedMany,
  spotless: (s) => s.month > 24 && (s.politics?.tally.scandals ?? 1) === 0,
  comeback: (s) => s.history.some((x) => x.support < 40) && averageSupport(s.groups) >= 52,
  tightrope: (s) => s.outcome === 'complete' && s.history.some((x) => x.stats.treasury < 0),
  ironfist: (s) => s.outcome === 'complete' && s.politics?.regime === 'authoritarian',
  democrat: (s) => s.outcome === 'complete' && s.stats.liberty >= 80 && s.stats.checks >= 70,
  challenger: (s) => s.scenario?.done === true,
  blindfold: (s) => s.blind === true && won(s) >= 1,
} satisfies Record<string, (s: GameState) => boolean>;

export type AchievementId = keyof typeof TESTS;
export const ACHIEVEMENT_IDS = Object.keys(TESTS) as AchievementId[];
export const achieved = (state: GameState): AchievementId[] => (state.cheated ? [] : ACHIEVEMENT_IDS.filter((id) => TESTS[id](state)));
