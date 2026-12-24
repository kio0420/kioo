export type Lang = 'zh' | 'en';
export type Mode = 'full' | 'quick' | 'mini';
export type Pole = 'first' | 'second';
/** Answer scale: 7 = the standard 7-point scale, 9 = the experimental 9-point beta scale (URL `scale=9`). */
export type Scale = 7 | 9;

export interface PoleInfo {
  id: string;
  name_en: string;
  name_zh: string;
  adj_en?: string;
  noun_en?: string;
  adj_zh?: string;
  noun_zh?: string;
}

export interface Axis {
  id: string;
  index: number;
  category: string;
  first: PoleInfo;
  second: PoleInfo;
  labels_en: string[];
  labels_zh: string[];
}

export interface Question {
  id: string;
  axis: string;
  level: number;
  pole: Pole;
  text_en: string;
  text_zh: string;
}

export interface Ideology {
  id: string;
  name_en: string;
  name_zh: string;
  link?: string;
  desc_en?: string;
  desc_zh?: string;
  coords: Record<string, number | null | undefined>;
  /** Basis for each non-null coordinate (only the project's own additions carry these). */
  sources?: Record<string, string>;
}

/** A country (in a stated period) or a party (as of a stated year) from data/countries.json / parties.json. */
export interface Polity {
  id: string;
  name_en: string;
  name_zh: string;
  country: string;
  /** English name of the country, for the English pages. */
  country_en?: string;
  /** Countries only: 'current' or 'historical' (drives the two tabs). */
  era?: 'current' | 'historical';
  /** Free-text period, e.g. 「法國第五共和・戴高樂時期（1958–1969）」 or 「2024年版黨綱／政見」. */
  period: string;
  /** English version of period. */
  period_en?: string;
  /** Parties only: the year the platform is dated. */
  asof?: number;
  lean?: string;
  coords: Record<string, number | null | undefined>;
  sources?: Record<string, string>;
}

export interface Figure {
  id: string;
  name_en: string;
  name_zh: string;
  country?: string;
  /** English name of the country, for the English pages. */
  country_en?: string;
  lean?: string;
  /** File name of a freely licensed portrait on Wikimedia Commons (no "File:" prefix). */
  photo?: string;
  coords: Record<string, number | null | undefined>;
  sources?: Record<string, string>;
}

export type Scores = Record<string, number>;
export type Answers = Record<string, number>;

export interface BuildOptions {
  seed: number;
  levelSets?: number[];
  mirrorFraction?: number;
}

export interface Quiz {
  items: Question[];
  mirroredAxes: string[];
  seed: number;
}
