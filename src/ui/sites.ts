// The sites listed on the hub page. The hub's headings count this list, so add or remove a site only here.
// `cat` groups the hub into sections; `variants` are other versions or sub-pages of the same site,
// shown as small links on its card; `img` names the preview in public/hub/ (<img>-480.webp and <img>-960.webp).
// `out` marks a project that lives in another repository: 'site' is its own GitHub Pages site,
// 'repo' has no site yet, so the card links to its GitHub repository.

export type SiteCat = 'maps' | 'elections' | 'sims' | 'quiz' | 'transit' | 'tools' | 'design' | 'library';

export interface SiteVariant { href: string; key: string }
export interface Site { href: string; key: string; cat: SiteCat; img: string; out?: 'site' | 'repo'; variants?: SiteVariant[] }

/** Display order of the hub's sections. */
export const CATS: SiteCat[] = ['maps', 'elections', 'sims', 'quiz', 'transit', 'tools', 'design', 'library'];

export const SITES: Site[] = [
  {
    href: 'ancient-world/', key: 'Ancient', cat: 'maps', img: 'ancient',
    variants: [
      { href: 'ancient-world/whatif.html', key: 'AncientWhatif' },
      { href: 'ancient-world-beta/', key: 'AncientBeta' },
    ],
  },
  {
    href: 'china-map/', key: 'China', cat: 'maps', img: 'china',
    variants: [{ href: 'china-map-beta/', key: 'ChinaBeta' }],
  },
  { href: 'election-map/', key: 'Map', cat: 'elections', img: 'election' },
  { href: 'president-map/', key: 'President', cat: 'elections', img: 'president' },
  { href: 'us-election-map/', key: 'UsMap', cat: 'elections', img: 'us' },
  { href: 'legislative/', key: 'Legislative', cat: 'elections', img: 'legislative' },
  {
    href: 'https://kio0420.github.io/taiwan-election-lab/', key: 'ElectionLab', cat: 'elections', img: 'electionlab', out: 'site',
    variants: [{ href: 'https://github.com/kio0420/taiwan-election-lab', key: 'ElectionLabRepo' }],
  },
  {
    href: 'government-sim/', key: 'GovSim', cat: 'sims', img: 'govsim',
    variants: [{ href: 'government-sim/beta/', key: 'GovSimBeta' }],
  },
  { href: 'aml-sandbox/', key: 'Aml', cat: 'sims', img: 'aml' },
  { href: 'https://github.com/kio0420/code-wargame-league', key: 'Wargame', cat: 'sims', img: 'wargame', out: 'repo' },
  { href: 'https://github.com/kio0420/history-10000', key: 'History10k', cat: 'sims', img: 'history10k', out: 'repo' },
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
  { href: 'https://github.com/kio0420/parallel-taipei', key: 'ParallelTaipei', cat: 'transit', img: 'paralleltaipei', out: 'repo' },
  { href: 'mod-workbench/', key: 'ModWb', cat: 'tools', img: 'modwb' },
  { href: 'https://github.com/kio0420/coderedact', key: 'Coderedact', cat: 'tools', img: 'coderedact', out: 'repo' },
  { href: 'ui-reference/', key: 'UiRef', cat: 'design', img: 'uiref' },
  { href: 'library/', key: 'Library', cat: 'library', img: 'library' },
];
