/**
 * Pure filtering and non-ranking sorting functions for the commander directory.
 * Strictly forbids any single-score ranking or score-based sorting.
 */

export const REGION_FILTER_OPTIONS = [
  { id: "all", label: "全部戰區", groups: null },
  { id: "europe", label: "歐洲（含歐亞）", groups: ["Europe", "Europe / Eurasia"] },
  { id: "north_america", label: "北美", groups: ["North America"] },
  { id: "east_asia", label: "東亞", groups: ["East Asia"] },
  { id: "mena", label: "中東與北非", groups: ["Middle East / North Africa"] },
  { id: "latin_america", label: "拉丁美洲", groups: ["Latin America"] },
  { id: "south_africa", label: "南非", groups: ["Sub-Saharan Africa"] },
];

export const REGION_ZH_LABELS = {
  Europe: "歐洲",
  "Europe / Eurasia": "歐洲／歐亞",
  "North America": "北美",
  "East Asia": "東亞",
  "Middle East / North Africa": "中東與北非",
  "Latin America": "拉丁美洲",
  "Sub-Saharan Africa": "南非",
};

export const MEMOIR_FILTER_OPTIONS = [
  { id: "all", label: "全部去向" },
  { id: "yes", label: "著有回憶錄" },
  { id: "no", label: "未寫回憶錄" },
];

export const SORT_OPTIONS_NO_RANK = [
  { id: "region_era", label: "依戰區與年代（預設）" },
  { id: "era_asc", label: "依出生年代（早 → 晚）" },
  { id: "era_desc", label: "依出生年代（晚 → 早）" },
  { id: "name_zh", label: "依姓名筆畫／字序" },
];

const REGION_ORDER = [
  "Europe",
  "Europe / Eurasia",
  "North America",
  "East Asia",
  "Middle East / North Africa",
  "Latin America",
  "Sub-Saharan Africa",
];

/**
 * Get localized Traditional Chinese label for region_group.
 * @param {string} regionGroup
 * @returns {string}
 */
export function getRegionZhLabel(regionGroup) {
  return REGION_ZH_LABELS[regionGroup] ?? regionGroup;
}

/**
 * Check whether commander matches selected region filter id.
 * @param {{ region_group: string }} commander
 * @param {string} regionFilterId
 * @returns {boolean}
 */
export function matchesRegionFilter(commander, regionFilterId) {
  if (!regionFilterId || regionFilterId === "all") return true;
  const opt = REGION_FILTER_OPTIONS.find((o) => o.id === regionFilterId);
  if (!opt || !opt.groups) return true;
  return opt.groups.includes(commander.region_group);
}

/**
 * Check whether commander matches memoir filter ("all" | "yes" | "no").
 * @param {{ post_war_fate?: { wrote_memoirs?: boolean } }} commander
 * @param {string} memoirFilter
 * @returns {boolean}
 */
export function matchesMemoirFilter(commander, memoirFilter) {
  const wrote = Boolean(commander.post_war_fate?.wrote_memoirs);
  if (memoirFilter === "yes") return wrote;
  if (memoirFilter === "no") return !wrote;
  return true;
}

/**
 * Check whether commander matches keyword search across name, allegiance, battles, fate, controversies.
 * @param {object} commander
 * @param {string} keyword
 * @returns {boolean}
 */
export function matchesKeywordFilter(commander, keyword) {
  const q = (keyword ?? "").trim().toLowerCase();
  if (!q) return true;

  const haystack = [
    commander.name_zh,
    commander.name_en,
    commander.commander_id,
    getRegionZhLabel(commander.region_group),
    commander.region_group,
    commander.command_level_note,
    ...(commander.allegiance ?? []),
    ...(commander.post_war_fate?.categories ?? []),
    commander.post_war_fate?.summary,
    commander.war_crimes_and_controversies?.summary,
    ...(commander.battles ?? []).flatMap((b) => [b.name, b.war]),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  return haystack.includes(q);
}

/**
 * Filter commanders by region, memoir status, and keyword.
 * @param {Array<object>} commanders
 * @param {{ region?: string, memoir?: string, keyword?: string }} criteria
 * @returns {Array<object>}
 */
export function filterCommanders(commanders, criteria = {}) {
  const { region = "all", memoir = "all", keyword = "" } = criteria;
  return commanders.filter(
    (c) =>
      matchesRegionFilter(c, region) &&
      matchesMemoirFilter(c, memoir) &&
      matchesKeywordFilter(c, keyword)
  );
}

/**
 * Sort commanders ONLY by neutral metadata (region/era/name), never by score or rank.
 * @param {Array<object>} commanders
 * @param {"region_era"|"era_asc"|"era_desc"|"name_zh"} [sortId="region_era"]
 * @returns {Array<object>}
 */
export function sortCommandersWithoutRank(commanders, sortId = "region_era") {
  const copy = [...commanders];
  if (sortId === "era_asc") {
    return copy.sort(
      (a, b) => a.birth_year - b.birth_year || a.name_zh.localeCompare(b.name_zh, "zh-Hant")
    );
  }
  if (sortId === "era_desc") {
    return copy.sort(
      (a, b) => b.birth_year - a.birth_year || a.name_zh.localeCompare(b.name_zh, "zh-Hant")
    );
  }
  if (sortId === "name_zh") {
    return copy.sort((a, b) => a.name_zh.localeCompare(b.name_zh, "zh-Hant"));
  }
  // Default: region_era
  return copy.sort((a, b) => {
    const ra = REGION_ORDER.indexOf(a.region_group);
    const rb = REGION_ORDER.indexOf(b.region_group);
    const regionDiff = (ra === -1 ? 99 : ra) - (rb === -1 ? 99 : rb);
    if (regionDiff !== 0) return regionDiff;
    return a.birth_year - b.birth_year || a.name_zh.localeCompare(b.name_zh, "zh-Hant");
  });
}
