// 讀入 data/ 的資料。內容全部打包進網頁，執行時不連外部網站。
import basemapText from '../data/ogdl/basemap.geojson?raw';
import type { Segment } from './status';

export type Point = [number, number];

export interface AtlasSegment extends Segment {
  mode: 'rail' | 'hsr' | 'metro' | 'light_rail' | 'road';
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

export interface StoryStep {
  heading: string;
  year: number;
  compare?: number;
  line?: string;
  seg?: string;
  paragraphs: readonly Statement[];
}
export interface Story {
  id: string;
  title: string;
  lead: string;
  dossier_ids: readonly string[];
  steps: readonly StoryStep[];
}

export interface Basemap {
  features: { properties: { kind: string; name?: string; minzoom?: number }; geometry: { type: string; coordinates: unknown } }[];
}

const all = <T>(files: Record<string, unknown>) => Object.values(files).flat() as T[];
const eventFiles = import.meta.glob('../data/events/*.json', { import: 'default', eager: true });
const sourceFiles = import.meta.glob('../data/sources/*.json', { import: 'default', eager: true });
const dossierFiles = import.meta.glob('../data/dossiers/*.json', { import: 'default', eager: true });
const storyFiles = import.meta.glob('../data/stories/*.json', { import: 'default', eager: true });
// 線段檔名至少有兩個連字號；tra-lines、disused-rail 等整包原始圖資不打包
const files = import.meta.glob<string>('../data/{traced,ogdl,osm}/*-*-*.geojson', {
  query: '?raw',
  import: 'default',
  eager: true,
});

export const segments = all<Omit<AtlasSegment, 'coords'>>(eventFiles).map((s): AtlasSegment => {
  const text = files[`../data/${s.geometry_ref}`];
  if (text === undefined) throw new Error(`找不到幾何檔：${s.geometry_ref}`);
  return { ...s, coords: JSON.parse(text).features[0].geometry.coordinates };
});

export const sources = new Map(all<Source>(sourceFiles).map((s) => [s.id, s]));

export const dossiers = new Map(all<Dossier>(dossierFiles).map((d) => [d.id, d]));

export const stories = all<Story>(storyFiles);

export const basemap = JSON.parse(basemapText) as Basemap;
