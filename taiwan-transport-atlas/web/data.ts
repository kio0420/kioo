// 讀入 data/ 的資料。內容全部打包進網頁，執行時不連外部網站。
import basemapText from '../data/ogdl/basemap.geojson?raw';
import type { Segment } from './status';

export type Point = [number, number];

export const MODES = ['rail', 'hsr', 'metro'] as const;
/** 運具切換用的分組：輕軌併入捷運。 */
export type Mode = (typeof MODES)[number];

export interface AtlasSegment extends Segment {
  mode: Mode;
  line_id: string;
  names: readonly { from: string | null; to: string | null; name: string; source_ids: readonly string[] }[];
  geometry_ref: string | null;
  geometry_grade: 'A' | 'B' | 'C' | null;
  geometry_basis: string | null;
  dossier_id: string | null;
  /** 沒有可用圖資的線段是空陣列：不畫、不計里程，但仍列在面板。 */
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

const flat = <T>(files: Record<string, unknown>) => Object.values(files).flat() as T[];

// 線段的幾何檔；其餘 ogdl 檔是切線用的原始圖資，不打包
const lines = import.meta.glob<string>(
  ['../data/traced/*.geojson', '../data/ogdl/*.geojson', '!../data/ogdl/{tra,hsr,metro}-{lines,gaps,stations}.geojson', '!../data/ogdl/basemap.geojson'],
  { query: '?raw', import: 'default', eager: true },
);

export const segments = flat<Omit<AtlasSegment, 'mode' | 'coords'> & { mode: string }>(import.meta.glob('../data/events/*.json', { import: 'default', eager: true })).map((s): AtlasSegment => {
  const text = s.geometry_ref === null ? null : lines[`../data/${s.geometry_ref}`];
  if (text === undefined) throw new Error(`找不到幾何檔：${s.geometry_ref}`);
  return { ...s, mode: s.mode === 'light_rail' ? 'metro' : (s.mode as Mode), coords: text === null ? [] : JSON.parse(text).features[0].geometry.coordinates };
});

export const sources = new Map(flat<Source>(import.meta.glob('../data/sources/*.json', { import: 'default', eager: true })).map((s) => [s.id, s]));

export const dossiers = new Map(flat<Dossier>(import.meta.glob('../data/dossiers/*.json', { import: 'default', eager: true })).map((d) => [d.id, d]));

export const basemap = JSON.parse(basemapText) as Basemap;
