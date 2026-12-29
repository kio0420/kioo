export type Side = 'side_a' | 'side_b';
export type SourceSide = Side | 'neutral';
export type SourceTier = 'primary' | 'secondary_quoted' | 'historiography';
export type SourcePurpose = 'internal' | 'public' | 'scholarly';
export type ClaimPurpose = 'internal' | 'public';
export type RevisionStatus = 'initial' | 'revised' | 'final';
export type RatingLevel = 'high' | 'medium' | 'low';
export type ScholarlyConsensus = 'strong' | 'moderate' | 'disputed';
export type BattleStatus = 'draft' | 'review' | 'published';

export type NeutralTopic =
  | 'aircraft_lost'
  | 'aircraft_damaged'
  | 'aircraft_lost_or_damaged'
  | 'ship_sunk'
  | 'ship_damaged'
  | 'ship_sunk_or_damaged'
  | 'carrier_sunk'
  | 'carrier_damaged'
  | 'personnel_kia'
  | 'personnel_mia'
  | 'personnel_wia'
  | 'personnel_pow'
  | 'personnel_casualties_total'
  | 'force_deployed_ships'
  | 'force_deployed_aircraft'
  | 'force_deployed_personnel'
  | 'tanks_destroyed'
  | 'artillery_destroyed';

export type ScopeQualifier =
  | 'destroyed'
  | 'damaged'
  | 'destroyed_or_damaged'
  | 'kia'
  | 'kia_and_mia'
  | 'total_casualties'
  | 'pow'
  | 'deployed'
  | 'sunk'
  | 'sunk_or_damaged';

export interface ValueRange {
  min: number;
  max: number;
}

export interface NullableValueRange {
  min: number | null;
  max: number | null;
}

export interface ClaimScope {
  time_window_utc: string;
  qualifier: ScopeQualifier;
  includes: string[];
  excludes: string[];
  note: string;
}

export interface BattleSideInfo {
  name: string;
  short_name?: string;
  code?: string;
  local_timezone?: string;
  notes?: string;
}

export interface BattleMetadata {
  id: string;
  title: string;
  date_range_utc: string;
  theater_timezone: string;
  sides: {
    side_a: BattleSideInfo;
    side_b: BattleSideInfo;
  };
  summary: string;
  status: BattleStatus;
}

export interface SourceRecord {
  id: string;
  battle_id: string;
  source_tier: SourceTier;
  side: SourceSide;
  title: string;
  author_or_org: string;
  doc_type: string;
  purpose: SourcePurpose;
  date_written: string;
  language: string;
  url: string | null;
  accessed_on: string | null;
  citation_location: string;
  license_or_access: string;
  original_document_ref?: string | null;
  notes?: string;
}

export interface EventRecord {
  id: string;
  battle_id: string;
  order: number;
  title: string;
  time_window_utc: string;
  local_time_note: string;
  summary: string;
}

export interface ExcerptRecord {
  id: string;
  battle_id: string;
  side: Side;
  source_id: string;
  event_ids: string[];
  original_text: string;
  original_lang: string;
  translation_zh: string;
  translator_note: string;
  made_on: string;
  doc_type: string;
  purpose: ClaimPurpose;
  citation_location: string;
}

export interface ClaimRecord {
  id: string;
  battle_id: string;
  event_id: string | null;
  topic: NeutralTopic;
  subject: Side;
  claimed_by: Side;
  value: NullableValueRange;
  unit: string;
  scope: ClaimScope;
  comparison_group_id: string | null;
  made_on: string;
  doc_type: string;
  purpose: ClaimPurpose;
  revision_status: RevisionStatus;
  verifiability: RatingLevel;
  author_stake: RatingLevel;
  source_id: string;
  excerpt_id: string | null;
  notes: string;
}

export interface AssessmentRecord {
  id: string;
  battle_id: string;
  comparison_group_id: string;
  topic: NeutralTopic;
  subject: Side;
  value: ValueRange;
  unit: string;
  scope: ClaimScope;
  source_ids: string[];
  reasoning: string;
  scholarly_consensus: ScholarlyConsensus;
}
