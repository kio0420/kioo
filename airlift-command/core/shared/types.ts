// 歷史空運調度：共用飛機與任務型別（SPEC.md §4 + T01 補齊三欄位）

export type AircraftEra = 'ww2' | 'cold_war' | 'modern';
export type RunwaySurface = 'paved' | 'gravel' | 'psp' | 'grass';

/** 研究階段飛機紀錄：查無來源的欄位允許為 null，但含 null 的飛機不可進入模擬。 */
export interface AircraftRecord {
  readonly id: string;
  readonly name: string;
  readonly era: AircraftEra;
  readonly wingspan_m: number | null;
  readonly empty_kg: number | null;
  readonly mtow_kg: number | null;
  readonly max_payload_kg: number | null;
  readonly crew_mass_kg: number | null;
  readonly fuel_capacity_kg: number | null;
  readonly cruise_kmh: number | null;
  readonly burn_kg_h: number | null;
  readonly ceiling_m_at_mtow: number | null;
  readonly ceiling_m_light: number | null;
  readonly engine_out_ceiling_m: number | null;
  readonly runway_required_m: number | null;
  readonly surface: readonly RunwaySurface[];
  readonly cargo_volume_m3: number | null;
  readonly turnaround_min: number | null;
  readonly pressurized: boolean;
  readonly source_ids: readonly string[];
  readonly notes: string;
}

/** 可進入模擬的完整飛機規格（所有數值欄位皆非 null）。 */
export interface PlayableAircraft {
  readonly id: string;
  readonly name: string;
  readonly era: AircraftEra;
  readonly wingspan_m: number;
  readonly empty_kg: number;
  readonly mtow_kg: number;
  readonly max_payload_kg: number;
  readonly crew_mass_kg: number;
  readonly fuel_capacity_kg: number;
  readonly cruise_kmh: number;
  readonly burn_kg_h: number;
  readonly ceiling_m_at_mtow: number;
  readonly ceiling_m_light: number;
  readonly engine_out_ceiling_m: number;
  readonly runway_required_m: number;
  readonly surface: readonly RunwaySurface[];
  readonly cargo_volume_m3: number;
  readonly turnaround_min: number;
  readonly pressurized: boolean;
  readonly source_ids: readonly string[];
}
