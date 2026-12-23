import type { Policy, VoiceLines } from '../engine';
import voices from '../../content/voices/standard.json';

const files = import.meta.glob<Policy[]>('../../content/policies/*.json', { eager: true, import: 'default' });

export const POLICIES: Policy[] = Object.values(files).flat();
export const POLICY_BY_ID = new Map(POLICIES.map((p) => [p.id, p]));
export const POLICY_IDS: ReadonlySet<string> = new Set(POLICY_BY_ID.keys());
export const VOICE_LINES: VoiceLines = voices;
