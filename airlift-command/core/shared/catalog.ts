// 歷史空運調度：飛機型錄守門員（CLAUDE.md：含 null 的飛機不可出現在遊戲中）
import type { AircraftRecord, PlayableAircraft } from './types.ts';

const REQUIRED_NUMERIC_FIELDS = [
  'wingspan_m',
  'empty_kg',
  'mtow_kg',
  'max_payload_kg',
  'crew_mass_kg',
  'fuel_capacity_kg',
  'cruise_kmh',
  'burn_kg_h',
  'ceiling_m_at_mtow',
  'ceiling_m_light',
  'engine_out_ceiling_m',
  'runway_required_m',
  'cargo_volume_m3',
  'turnaround_min',
] as const;

export function listMissingFields(record: AircraftRecord): string[] {
  const missing: string[] = [];
  for (const key of REQUIRED_NUMERIC_FIELDS) {
    if (record[key] === null) missing.push(key);
  }
  return missing;
}

export function isPlayableAircraft(record: AircraftRecord): record is AircraftRecord & PlayableAircraft {
  return listMissingFields(record).length === 0 && record.source_ids.length > 0;
}

export function filterPlayableAircraft(records: readonly AircraftRecord[]): PlayableAircraft[] {
  return records.filter(isPlayableAircraft);
}
