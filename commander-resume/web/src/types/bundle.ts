export interface ModelCoefficient {
  coef: number;
  std_err: number;
  z_value: number;
  p_value: number;
  ci_low_95: number;
  ci_high_95: number;
}

export interface ModelSpec {
  feature_names: string[];
  coefficients: Record<string, ModelCoefficient>;
  fit_stats: Record<string, number | string>;
  prediction_summary: Record<string, number | boolean>;
}

export interface BundleMeta {
  total_commanders: number;
  models: {
    simple: ModelSpec;
    full: ModelSpec;
  };
  shrinkage: {
    method: string;
    prior_mean_mu_0: number;
    sigma2_within: number;
    tau2_between: number;
    k: number;
    z_critical_95: number;
    n_commanders_scored: number;
    diagnostics_note: string;
  };
  dataset_summary: {
    total_battles: number;
    western_theater_pct: number;
    ww1_ww2_pct: number;
  };
}

export interface PositionEntry {
  title: string;
  period: string;
  source_id?: string;
}

export interface PostWarFate {
  categories: string[];
  summary: string;
  wrote_memoirs: boolean;
  memoir_note?: string | null;
  source_id?: string;
}

export interface ControversyItem {
  event: string;
  detail: string;
  basis?: string;
  source_id?: string;
}

export interface WarCrimesAndControversies {
  has_documented_record: boolean;
  severity_basis?: string;
  summary: string;
  items: ControversyItem[];
  source_id?: string;
}

export interface ContradictionEntry {
  topic: string;
  details: string;
  source_ids?: string[];
}

export interface SourceEntry {
  source_id: string;
  title: string;
  url: string;
  accessed_date?: string;
  location?: string;
}

export interface BattleRecord {
  isqno: number;
  name: string;
  year: number;
  war: string;
  role: "attacker" | "defender";
  side_score: number;
  wina_raw: number;
  crit: number;
  side_force_ratio: number;
  log_side_force_ratio: number;
  has_fortification: boolean;
  terra1: "F" | "R" | "G" | null;
  theater_region: string;
  is_western_theater: boolean;
  co_commander_count: number;
  battle_weight: number;
  is_joint_command: boolean;
  is_top_level: boolean | null;
  model_eligible: boolean;
  expected_score: number | null;
}

export interface CommanderRecord {
  commander_id: string;
  name_en: string;
  name_zh: string;
  birth_year: number;
  death_year: number;
  allegiance: string[];
  region_group: string;
  command_level_note: string;
  military_education: {
    summary: string;
    source_id?: string;
  };
  positions: PositionEntry[];
  post_war_fate: PostWarFate;
  war_crimes_and_controversies: WarCrimesAndControversies;
  contradictions: ContradictionEntry[];
  sources: SourceEntry[];
  effective_battles: number;
  raw_mean: number;
  shrunk_mean: number;
  ci_low: number;
  ci_high: number;
  low_sample_warning: boolean;
  battles: BattleRecord[];
}

export interface CommandersBundle {
  meta: BundleMeta;
  commanders: CommanderRecord[];
}
