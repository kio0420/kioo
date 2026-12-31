// 編制工坊前端靜態資料匯入（由 Vite 打包，不需執行期 fetch）。
import type { Component, Formation } from '../core/formation.ts';
import type { Scenario } from '../core/sim.ts';

import gBnHq from '../content/components/g-bn-hq.json';
import gMechCoy from '../content/components/g-mech-coy.json';
import gLtCoy from '../content/components/g-lt-coy.json';
import gTankCoy from '../content/components/g-tank-coy.json';
import gFiresCoy from '../content/components/g-fires-coy.json';
import gAtPlt from '../content/components/g-at-plt.json';
import gAdPlt from '../content/components/g-ad-plt.json';
import gRecPlt from '../content/components/g-rec-plt.json';
import gEngPlt from '../content/components/g-eng-plt.json';
import gLogCoy from '../content/components/g-log-coy.json';

import bnJia from '../content/formations/game-bn-jia.json';
import bnYi from '../content/formations/game-bn-yi.json';

import cityHold from '../content/scenarios/city-hold.json';
import longMarch from '../content/scenarios/long-march.json';
import riverCrossing from '../content/scenarios/river-crossing.json';
import droneSwarm from '../content/scenarios/drone-swarm.json';
import noResupply72h from '../content/scenarios/no-resupply-72h.json';
import missionShift from '../content/scenarios/mission-shift.json';

export const COMPONENT_LIST: readonly Component[] = [
  gBnHq,
  gMechCoy,
  gLtCoy,
  gTankCoy,
  gFiresCoy,
  gAtPlt,
  gAdPlt,
  gRecPlt,
  gEngPlt,
  gLogCoy,
] as Component[];

export const COMPONENT_MAP: ReadonlyMap<string, Component> = new Map(
  COMPONENT_LIST.map((c) => [c.id, c]),
);

export const PRESET_FORMATIONS: readonly Formation[] = [
  bnJia as Formation,
  bnYi as Formation,
];

export const SCENARIOS: readonly Scenario[] = [
  cityHold as Scenario,
  longMarch as Scenario,
  riverCrossing as Scenario,
  droneSwarm as Scenario,
  noResupply72h as Scenario,
  missionShift as Scenario,
];

export const SCENARIO_MAP: ReadonlyMap<string, Scenario> = new Map(
  SCENARIOS.map((s) => [s.id, s]),
);
