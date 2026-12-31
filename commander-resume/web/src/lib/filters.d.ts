import type { CommanderRecord } from "../types/bundle";

export interface RegionFilterOption {
  id: string;
  label: string;
  groups: string[] | null;
}

export const REGION_FILTER_OPTIONS: RegionFilterOption[];
export const REGION_ZH_LABELS: Record<string, string>;
export const MEMOIR_FILTER_OPTIONS: Array<{ id: string; label: string }>;
export const SORT_OPTIONS_NO_RANK: Array<{
  id: "region_era" | "era_asc" | "era_desc" | "name_zh";
  label: string;
}>;

export function getRegionZhLabel(regionGroup: string): string;
export function matchesRegionFilter(
  commander: Pick<CommanderRecord, "region_group">,
  regionFilterId: string
): boolean;
export function matchesMemoirFilter(
  commander: Pick<CommanderRecord, "post_war_fate">,
  memoirFilter: string
): boolean;
export function matchesKeywordFilter(commander: CommanderRecord, keyword: string): boolean;
export function filterCommanders(
  commanders: CommanderRecord[],
  criteria?: { region?: string; memoir?: string; keyword?: string }
): CommanderRecord[];
export function sortCommandersWithoutRank(
  commanders: CommanderRecord[],
  sortId?: "region_era" | "era_asc" | "era_desc" | "name_zh"
): CommanderRecord[];
