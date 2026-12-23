import crises from '../../content/crises.json';
import incidents from '../../content/incidents.json';
import type { Incident, Policy, VoiceLines } from '../engine';
import voices from '../../content/voices/standard.json';

const files = import.meta.glob<Policy[]>('../../content/policies/*.json', { eager: true, import: 'default' });

/** 含危機應變卡；抽卡時只有危機期間才會出現。 */
export const POLICIES: Policy[] = [...Object.values(files).flat(), ...(crises as unknown as Policy[])];
export const INCIDENTS = incidents as unknown as Incident[];
export const INCIDENT_BY_ID = new Map(INCIDENTS.map((x) => [x.id, x]));
export const POLICY_BY_ID = new Map(POLICIES.map((p) => [p.id, p]));
export const POLICY_IDS: ReadonlySet<string> = new Set(POLICY_BY_ID.keys());
export const VOICE_LINES: VoiceLines = voices;
