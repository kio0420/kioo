// The sites listed on the hub page. The hub's headings count this list, so add or remove a site only here.
// `cat` groups the hub into sections; `variants` are other versions or sub-pages of the same site,
// shown as small links on its card; `img` names the preview in public/hub/ (<img>-480.webp and <img>-960.webp).

export type SiteCat = 'maps' | 'elections' | 'quiz' | 'transit' | 'design' | 'library';

export interface SiteVariant { href: string; key: string }
export interface Site { href: string; key: string; cat: SiteCat; img: string; variants?: SiteVariant[] }

/** Display order of the hub's sections. */
export const CATS: SiteCat[] = ['maps', 'elections', 'quiz', 'transit', 'design', 'library'];

export const SITES: Site[] = [
  {
    href: 'ancient-world/', key: 'Ancient', cat: 'maps', img: 'ancient',
    variants: [
      { href: 'ancient-world/whatif.html', key: 'AncientWhatif' },
      { href: 'ancient-world-beta/', key: 'AncientBeta' },
    ],
  },
  { href: 'china-map/', key: 'China', cat: 'maps', img: 'china' },
  { href: 'election-map/', key: 'Map', cat: 'elections', img: 'election' },
  { href: 'president-map/', key: 'President', cat: 'elections', img: 'president' },
  { href: 'us-election-map/', key: 'UsMap', cat: 'elections', img: 'us' },
  { href: 'legislative/', key: 'Legislative', cat: 'elections', img: 'legislative' },
  { href: 'axes.html', key: 'Axes', cat: 'quiz', img: 'axes' },
  { href: 'tarot/', key: 'Tarot', cat: 'quiz', img: 'tarot' },
  { href: 'horoscope/', key: 'Horoscope', cat: 'quiz', img: 'horoscope' },
  {
    href: 'taipei-bus-pulse/', key: 'Bus', cat: 'transit', img: 'bus',
    variants: [
      { href: 'taipei-bus-pulse-beta/', key: 'BusBeta' },
      { href: 'taipei-bus-pulse-gamma/', key: 'BusGamma' },
    ],
  },
  { href: 'ui-reference/', key: 'UiRef', cat: 'design', img: 'uiref' },
  { href: 'library/', key: 'Library', cat: 'library', img: 'library' },
];
