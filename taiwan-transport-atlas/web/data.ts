// 讀入 data/ 的資料。內容全部打包進網頁，執行時不連外部網站。
import north from '../data/events/trunk-north.json';
import south from '../data/events/trunk-south.json';
import coast from '../data/events/coast.json';
import northSources from '../data/sources/trunk-north.json';
import southSources from '../data/sources/trunk-south.json';
import coastSources from '../data/sources/coast.json';
import dossierData from '../data/dossiers/railway-m0.json';
import basemapText from '../data/ogdl/basemap.geojson?raw';
import type { Segment } from './status';

export type Point = [number, number];

export interface AtlasSegment extends Segment {
  line_id: string;
  names: readonly { from: string | null; to: string | null; name: string; source_ids: readonly string[] }[];
  geometry_ref: string;
  geometry_grade: 'A' | 'B' | 'C';
  geometry_basis: string;
  dossier_id: string | null;
  coords: Point[];
}

export interface Source {
  id: string;
  title: string;
  publisher: string | null;
  published: string | null;
  url: string | null;
  accessed: string;
  locator: string | null;
}

export interface Statement {
  text: string;
  source_ids: readonly string[];
  attributed_to?: string;
}

export const DOSSIER_FIELDS = ['decision', 'official_reasons', 'other_motives', 'opposition', 'costs', 'aftermath'] as const;
export type Dossier = { id: string; title: string } & Record<(typeof DOSSIER_FIELDS)[number], readonly Statement[]>;

export interface Basemap {
  features: { properties: { kind: string; name?: string; minzoom?: number }; geometry: { type: string; coordinates: unknown } }[];
}

const files = import.meta.glob<string>(['../data/traced/*.geojson', '../data/ogdl/{trunk,coast}-*.geojson'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

export const segments = [...north, ...south, ...coast].map((s) => {
  const text = files[`../data/${s.geometry_ref}`];
  if (text === undefined) throw new Error(`找不到幾何檔：${s.geometry_ref}`);
  return { ...s, coords: JSON.parse(text).features[0].geometry.coordinates };
}) as unknown as AtlasSegment[];

export const sources = new Map<string, Source>(
  ([...northSources, ...southSources, ...coastSources] as unknown as Source[]).map((s) => [s.id, s]),
);

export const dossiers = new Map((dossierData as unknown as Dossier[]).map((d) => [d.id, d]));

export const basemap = JSON.parse(basemapText) as Basemap;
