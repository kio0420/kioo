// The sites listed on the hub page. The hub's headings count this list, so add or remove a site only here.
// `cat` groups the hub into sections; `variants` are other versions or sub-pages of the same site,
// shown as small links on its card; `img` names the preview in public/hub/ (<img>-480.webp and <img>-960.webp).
// `tags` are short labels for the card and the search box; `beta` marks a site still in development.
// `out` marks a project that lives in another repository: 'site' is its own GitHub Pages site,
// 'repo' has no site yet, so the card links to its GitHub repository.

export type SiteCat = 'maps' | 'elections' | 'sims' | 'quiz' | 'transit' | 'tools' | 'design' | 'library';

export interface SiteVariant { href: string; key: string }
export interface Site {
  href: string; key: string; cat: SiteCat; img: string; out?: 'site' | 'repo'; variants?: SiteVariant[];
  /** Short labels shown on the card and searched; 'zh|en', or one text for both languages. */
  tags: string[];
  /** Still in development (shown as a Beta badge). */
  beta?: boolean;
}

/** A tag in the current language ('zh|en' → the half for that language). */
export const tagText = (tag: string, lang: 'zh' | 'en'): string => {
  const [zh, en] = tag.split('|');
  return lang === 'en' ? en ?? zh : zh;
};

/** Display order of the hub's sections. */
export const CATS: SiteCat[] = ['maps', 'elections', 'sims', 'quiz', 'transit', 'tools', 'design', 'library'];

export const SITES: Site[] = [
  {
    href: 'ancient-world/', key: 'Ancient', cat: 'maps', img: 'ancient', tags: ['時間軸|Timeline', '疆域變化|Borders', '統治者|Rulers', 'what-if|What-if'],
    variants: [
      { href: 'ancient-world/whatif.html', key: 'AncientWhatif' },
      { href: 'ancient-world-beta/', key: 'AncientBeta' },
    ],
  },
  {
    href: 'china-map/', key: 'China', cat: 'maps', img: 'china', tags: ['行政區|Admin areas', '鄉鎮街道|Townships', '鐵路|Railways'],
    variants: [{ href: 'china-map-beta/', key: 'ChinaBeta' }],
  },
  { href: 'taiwan-transport-atlas/', key: 'TransportAtlas', cat: 'maps', img: 'transportatlas', tags: ['時間軸|Timeline', '縱貫線與海線|West Coast railways', '1887–1922'], beta: true },
  { href: 'battle-rashomon/', key: 'BattleRashomon', cat: 'maps', img: 'battlerashomon', tags: ['雙邊戰報|Bilateral reports', '落差表|Discrepancies', '史家模式|Historian mode'] },
  { href: 'election-map/', key: 'Map', cat: 'elections', img: 'election', tags: ['九合一|Local elections', '議員選區|Council districts', '公投|Referendum'] },
  { href: 'president-map/', key: 'President', cat: 'elections', img: 'president', tags: ['總統大選|Presidential', '投開票所|Polling stations', '1996–2024'] },
  { href: 'us-election-map/', key: 'UsMap', cat: 'elections', img: 'us', tags: ['期中選舉|Midterms', '眾議院選區|House districts', '1960–2024'] },
  { href: 'legislative/', key: 'Legislative', cat: 'elections', img: 'legislative', tags: ['記名表決|Roll calls', '議案|Bills', '每日更新|Daily updates'] },
  {
    href: 'https://kio0420.github.io/taiwan-election-lab/', key: 'ElectionLab', cat: 'elections', img: 'electionlab', out: 'site', tags: ['村里|Villages', '選制實驗|Electoral systems', '重畫選區|Redistricting'],
    variants: [{ href: 'https://github.com/kio0420/taiwan-election-lab', key: 'ElectionLabRepo' }],
  },
  {
    href: 'government-sim/', key: 'GovSim', cat: 'sims', img: 'govsim', tags: ['回合制|Turn-based', '15 DLC', '歷史劇本|Scenarios'],
    variants: [{ href: 'government-sim/beta/', key: 'GovSimBeta' }],
  },
  { href: 'aml-sandbox/', key: 'Aml', cat: 'sims', img: 'aml', tags: ['反洗錢|AML', '偵測規則|Detection rules', '紅藍隊|Red/blue team'] },
  { href: 'https://github.com/kio0420/code-wargame-league', key: 'Wargame', cat: 'sims', img: 'wargame', out: 'repo', tags: ['程式對戰|Bot battles', '六角格|Hex map', '重播|Replays'] },
  { href: 'https://github.com/kio0420/history-10000', key: 'History10k', cat: 'sims', img: 'history10k', out: 'repo', tags: ['模擬|Simulation', '一萬次|10,000 runs', '虛構世界|Fictional world'] },
  { href: 'china-1948/', key: 'China1948', cat: 'sims', img: 'china1948', tags: ['三個戰場|Three fronts', '虛構戰報|Fictional reports', '手擺地圖|Hand-placed map'], beta: true },
  { href: 'constitution-workshop/', key: 'Constitution', cat: 'sims', img: 'constitution', tags: ['14 條條文|14 clauses', '40 年模擬|40-year run', '驗屍報告|Autopsy report'], beta: true },
  { href: 'rails-of-empire/', key: 'Rails', cat: 'sims', img: 'rails', tags: ['滿洲 1896–1914|Manchuria 1896–1914', '鐵路與借款|Railways and loans', '電腦對手|Computer opponents'], beta: true },
  { href: 'commander-resume/', key: 'CommanderResume', cat: 'sims', img: 'commanderresume', tags: ['歷史統計|Historical stats', '30 位將領|30 commanders', '不確定區間|Uncertainty'] },
  { href: 'formation-workshop/', key: 'FormationWorkshop', cat: 'sims', img: 'formationworkshop', tags: ['營級拼裝|Battalion builder', '72 小時模擬|72h simulation', '短缺時間軸|Shortage timeline'] },
  { href: 'supply-line-killer/', key: 'SupplyLine', cat: 'sims', img: 'supplyline', tags: ['後勤|Logistics', '三場戰役|Three campaigns', '中繼站|Supply depots'] },
  { href: 'axes.html', key: 'Axes', cat: 'quiz', img: 'axes', tags: ['12 軸|12 axes', '測驗|Quiz', '意識形態|Ideologies'] },
  { href: 'tarot/', key: 'Tarot', cat: 'quiz', img: 'tarot', tags: ['78 張牌|78 cards', '牌陣|Spreads', '每日一牌|Daily card'] },
  { href: 'horoscope/', key: 'Horoscope', cat: 'quiz', img: 'horoscope', tags: ['行星位置|Planets', '每日運勢|Daily', '星盤|Birth chart'] },
  {
    href: 'taipei-bus-pulse/', key: 'Bus', cat: 'transit', img: 'bus', tags: ['即時位置|Live', '路線規劃|Trip planning', '統計|Statistics'],
    variants: [
      { href: 'taipei-bus-pulse-beta/', key: 'BusBeta' },
      { href: 'taipei-bus-pulse-gamma/', key: 'BusGamma' },
    ],
  },
  {
    href: 'https://kio0420.github.io/parallel-taipei/', key: 'ParallelTaipei', cat: 'transit', img: 'paralleltaipei', out: 'site', tags: ['合成市民|Synthetic citizens', '捷運停駛|Metro closures', '設計公車|Bus design'],
    variants: [{ href: 'https://github.com/kio0420/parallel-taipei', key: 'ParallelTaipeiRepo' }],
  },
  { href: 'zhuyin-rescue/', key: 'ZhuyinRescue', cat: 'tools', img: 'zhuyinrescue', tags: ['大千注音|Daqian Zhuyin', '亂碼還原|Garbled text', '離線詞庫|Offline dict'] },
  { href: 'mod-workbench/', key: 'ModWb', cat: 'tools', img: 'modwb', tags: ['鋼鐵雄心4|HOI4', '地圖編輯|Map editor', '匯出 mod|Mod export'], beta: true },
  { href: 'https://github.com/kio0420/coderedact', key: 'Coderedact', cat: 'tools', img: 'coderedact', out: 'repo', tags: ['Python', '去識別化|Redaction', '命令列|CLI'] },
  { href: 'ui-reference/', key: 'UiRef', cat: 'design', img: 'uiref', tags: ['設計系統|Design systems', '元件庫|Components', '動態特效|Motion'] },
  { href: 'library/', key: 'Library', cat: 'library', img: 'library', tags: ['設計書|Specs', '書架|Bookshelf', '打包下載|Download'] },
];
