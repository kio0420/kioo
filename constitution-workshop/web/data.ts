// content/*.json 打包成引擎要的 Content。
/// <reference types="vite/client" />
import catalog from '../content/catalog.json';
import baseline from '../content/baseline.json';
import params from '../content/params.json';
import contexts from '../content/contexts.json';
import factions from '../content/factions.json';
import system from '../content/clauses/system.json';
import electoral from '../content/clauses/electoral.json';
import threshold from '../content/clauses/threshold.json';
import chamber from '../content/clauses/chamber.json';
import noconf from '../content/clauses/noconf.json';
import dissolve from '../content/clauses/dissolve.json';
import term from '../content/clauses/term.json';
import emergency from '../content/clauses/emergency.json';
import courts from '../content/clauses/courts.json';
import party_ban from '../content/clauses/party_ban.json';
import amend from '../content/clauses/amend.json';
import entrench from '../content/clauses/entrench.json';
import military from '../content/clauses/military.json';
import regions from '../content/clauses/regions.json';
import type { Preset } from '../core/api.ts';
import type { Content } from '../core/types.ts';

const clauses = { system, electoral, threshold, chamber, noconf, dissolve, term, emergency, courts, party_ban, amend, entrench, military, regions };

export const text = { clauses, contexts, factions };
export const content = { catalog, baseline, params, clauses, contexts, factions } as unknown as Content;

/** 六部預設憲法（T14）。格式由 tools/validate.mjs 檢查。 */
export const presets = Object.values(import.meta.glob<Preset>('../content/presets/*.json', { eager: true, import: 'default' }))
  .sort((a, b) => a.year - b.year);
