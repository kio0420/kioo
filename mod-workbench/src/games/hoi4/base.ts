import type { RGB, Tag } from '../../model/types';

// What the importer reads from the player's own HOI4 install (never stored in the repo).

export interface ProvinceInfo { id: number; color: RGB; type: 'land' | 'sea' | 'lake'; coastal: boolean; terrain: string; continent: number }

export interface BaseState {
  id: number;
  file: string;                       // history/states/<file name as in the game>
  name: string;                       // localisation key
  provinces: number[];
  owner: Tag | null;
  cores: Tag[];
  claims: Tag[];
  manpower: number;
  category: string;
  buildings: Record<string, number>;
  provinceBuildings: Record<number, Record<string, number>>;
  resources: Record<string, number>;
  victoryPoints: Array<[number, number]>;
  localSupplies?: number;
  impassable: boolean;
}

export interface BaseCountry {
  tag: Tag;
  file: string;                       // common/countries/... path from country_tags
  historyFile: string | null;
  colorMap: RGB | null;
  colorUi: RGB | null;
  capital: number | null;
  graphicalCulture: string | null;
}

export interface BuildingDef { maxLevel: number; sharesSlots: boolean; provincial: boolean }

export interface ImportReport {
  ms: number;
  files: number;
  stateFiles: number;
  states: number;
  countries: number;
  provinces: number;
  mapSize: [number, number] | null;
  encodings: Record<string, number>;   // utf8 / utf8bom / latin1 → file count
  problems: string[];                  // parse errors and unreadable files, with file names
}

export interface BaseIndex {
  version: string;
  fingerprint: string;
  map: { width: number; height: number; ids: Uint16Array } | null;
  provinces: Record<number, ProvinceInfo>;
  provinceCenter: Record<number, [number, number]>;  // pixel centroid
  provincePixels: Record<number, number>;
  adjacency: Record<number, number[]>;               // land/sea neighbours from the bitmap
  states: Record<number, BaseState>;
  stateFiles: Record<string, string>;                // file name → text, to rewrite on export
  provinceState: Record<number, number>;
  regions: Record<number, { id: number; name: string; provinces: number[] }>;
  provinceRegion: Record<number, number>;
  countries: Record<Tag, BaseCountry>;
  colorsTxt: string | null;
  ideologies: Record<string, string[]>;              // group → sub-types
  graphicalCultures: string[];
  graphicalCultures2d: string[];
  stateCategories: Record<string, { slots: number }>;
  buildings: Record<string, BuildingDef>;
  names: { en: Record<string, string>; zh: Record<string, string> };  // only state and country name keys
  maxStateId: number;
  /** Event ids and GFX sprite names of the base game (only the names, for EVT-003/007/016). */
  eventIds?: string[];
  sprites?: string[];
  report: ImportReport;
}

export const FALLBACK_IDEOLOGIES: Record<string, string[]> = {
  democratic: ['conservatism', 'liberalism', 'socialism'],
  communism: ['marxism', 'leninism', 'stalinism', 'anti_revisionism', 'anarchist_communism'],
  fascism: ['nazism', 'gen_nazism', 'fascism_ideology', 'falangism', 'rexism'],
  neutrality: ['despotism', 'oligarchism', 'anarchism', 'moderatism', 'centrism'],
};

export const FALLBACK_GFX = ['western_european_gfx', 'eastern_european_gfx', 'middle_eastern_gfx', 'african_gfx', 'southamerican_gfx', 'commonwealth_gfx', 'asian_gfx'];
export const FALLBACK_GFX_2D = ['western_european_2d', 'eastern_european_2d', 'middle_eastern_2d', 'african_2d', 'southamerican_2d', 'commonwealth_2d', 'asian_2d'];

export const RESOURCES = ['oil', 'aluminium', 'rubber', 'tungsten', 'steel', 'chromium'];
export const RESOURCE_ZH: Record<string, string> = { oil: '石油', aluminium: '鋁', rubber: '橡膠', tungsten: '鎢', steel: '鋼', chromium: '鉻' };
export const IDEOLOGY_ZH: Record<string, string> = { democratic: '民主', fascism: '法西斯', communism: '共產', neutrality: '不結盟' };
export const BUILDING_ZH: Record<string, string> = {
  infrastructure: '基礎設施', industrial_complex: '民用工廠', arms_factory: '軍用工廠', dockyard: '船塢',
  air_base: '空軍基地', naval_base: '海軍基地', bunker: '陸上要塞', coastal_bunker: '海岸要塞',
  anti_air_building: '防空砲', radar_station: '雷達站', synthetic_refinery: '合成煉油廠', fuel_silo: '油庫',
  rocket_site: '火箭發射場', nuclear_reactor: '核反應爐', supply_node: '補給站', rail_way: '鐵路',
};
