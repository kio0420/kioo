import type { Axis, Figure, Ideology, PoleInfo, Polity, Question } from '../engine';
import questionsJson from '../../data/questions.json';
import axesJson from '../../data/axes.json';
import ideologiesJson from '../../data/ideologies.json';
import figuresJson from '../../data/figures.json';
import ideologyExtJson from '../../data/ideology-coords-ext.json';
import ideologiesExtraJson from '../../data/ideologies-extra.json';
import countriesJson from '../../data/countries.json';
import partiesJson from '../../data/parties.json';
import { pick } from './i18n';
import type { Edition } from './edition';
import { twQuestions } from './tw-data';

export const questions = questionsJson as unknown as Question[];
/** Questions for an edition; the engine is the same, only the texts differ. */
export const questionsFor = (ed: Edition): Question[] => (ed === 'tw' ? twQuestions : questions);
export const axes = axesJson as unknown as Axis[];
type Bilingual = string | { zh?: string; en?: string };
interface PolityFile { method?: string; method_en?: string; disclaimer?: Bilingual }

/** Upstream ideologies (4 axes, data/ideologies.json) are kept as they are; the project's own coordinates for the
 *  other 8 axes (data/ideology-coords-ext.json) are merged in here, and the project's extra ideologies are appended. */
export function mergeIdeologies(
  upstream: readonly Ideology[],
  ext: readonly { id: string; coords: Ideology['coords']; sources?: Record<string, string> }[],
  extra: readonly Ideology[],
): Ideology[] {
  const byId = new Map(ext.map((e) => [e.id, e]));
  const merged = upstream.map((i) => {
    const e = byId.get(i.id);
    return e ? { ...i, coords: { ...i.coords, ...e.coords }, sources: e.sources } : { ...i };
  });
  return [...merged, ...extra];
}
export const upstreamIdeologies = ideologiesJson as unknown as Ideology[];
export const extraIdeologies = (ideologiesExtraJson as unknown as { ideologies: Ideology[] }).ideologies;
export const ideologies: Ideology[] = mergeIdeologies(
  upstreamIdeologies,
  (ideologyExtJson as unknown as { ideologies: { id: string; coords: Ideology['coords']; sources?: Record<string, string> }[] }).ideologies,
  extraIdeologies,
);
const cj = countriesJson as unknown as PolityFile & { countries: Polity[] };
const pj = partiesJson as unknown as PolityFile & { parties: Polity[] };
export const countries: Polity[] = cj.countries;
export const parties: Polity[] = pj.parties;
const fj = figuresJson as unknown as { disclaimer?: string | { zh?: string; en?: string }; figures: Figure[] };
export const figures: Figure[] = fj.figures;

export const CATEGORIES = ['government', 'foreign', 'economy', 'society'] as const;

export const qText = (q: Question) => pick(q.text_zh, q.text_en);
export const poleName = (p: PoleInfo) => pick(p.name_zh, p.name_en);
export const ideoName = (i: Ideology) => pick(i.name_zh, i.name_en);
export const ideoDesc = (i: Ideology) => pick(i.desc_zh, i.desc_en);
export const figName = (f: Figure) => pick(f.name_zh, f.name_en);
/** Country of a figure or polity in the page language (falls back to the Chinese name if no English one exists). */
export const countryName = (x: { country?: string; country_en?: string }) => pick(x.country, x.country_en || x.country);

export function figureDisclaimer(): { zh: string; en: string } {
  const d = fj.disclaimer;
  if (!d) return { zh: '', en: '' };
  if (typeof d === 'object') return { zh: d.zh ?? '', en: d.en ?? '' };
  const i = d.indexOf(' / ');
  return i < 0 ? { zh: d, en: d } : { zh: d.slice(0, i), en: d.slice(i + 3) };
}

export const polityName = (p: Polity) => pick(p.name_zh, p.name_en);
export const polityPeriod = (p: Polity) => pick(p.period, p.period_en || p.period);

function splitBilingual(d: Bilingual | undefined): { zh: string; en: string } {
  if (!d) return { zh: '', en: '' };
  if (typeof d === 'object') return { zh: d.zh ?? '', en: d.en ?? '' };
  const i = d.indexOf(' / ');
  return i < 0 ? { zh: d, en: d } : { zh: d.slice(0, i), en: d.slice(i + 3) };
}
export const countryDisclaimer = () => splitBilingual(cj.disclaimer);
export const partyDisclaimer = () => splitBilingual(pj.disclaimer);
