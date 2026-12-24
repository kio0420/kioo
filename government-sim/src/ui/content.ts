import crises from '../../content/crises.json';
import incidents from '../../content/incidents.json';
import type { Incident, Policy, VoiceLines } from '../engine';
import voices from '../../content/voices/standard.json';

const files = import.meta.glob<Policy[]>('../../content/policies/*.json', { eager: true, import: 'default' });

/** 內建題庫，含危機應變卡；抽卡時只有危機期間才會出現。 */
export const BASE_POLICIES: readonly Policy[] = [...Object.values(files).flat(), ...(crises as unknown as Policy[])];
/** 這一局的題庫：內建題庫加上這一局的自製卡，由 useCustom 更新。 */
export const POLICIES: Policy[] = [...BASE_POLICIES];
export const INCIDENTS = incidents as unknown as Incident[];
export const INCIDENT_BY_ID = new Map(INCIDENTS.map((x) => [x.id, x]));
export const POLICY_BY_ID = new Map(POLICIES.map((p) => [p.id, p]));
export const POLICY_IDS: ReadonlySet<string> = new Set(POLICY_BY_ID.keys());
export const VOICE_LINES: VoiceLines = voices;

/** 換局或讀檔時，把題庫換成這一局的內容。 */
export function useCustom(cards: readonly Policy[] = []): void {
  POLICIES.splice(0, POLICIES.length, ...BASE_POLICIES, ...cards);
  POLICY_BY_ID.clear();
  for (const p of POLICIES) POLICY_BY_ID.set(p.id, p);
}
