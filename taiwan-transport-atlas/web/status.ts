// 線段在某年的狀態：全站唯一的狀態來源。規則見 docs/DECISIONS.md 的 D1、D2、D3、D4、D7。

export type EventType =
  | 'planned'
  | 'approved'
  | 'construction_start'
  | 'opened'
  | 'rerouted'
  | 'replaced'
  | 'electrified'
  | 'double_tracked'
  | 'underground'
  | 'suspended'
  | 'closed'
  | 'cancelled';

export type Status =
  | 'not_yet'
  | 'planned'
  | 'under_construction'
  | 'operating'
  | 'suspended'
  | 'gone'
  | 'cancelled';

export type Precision = 'day' | 'year' | 'approx';

export interface Claim {
  date: string | null;
  precision: Precision;
  source_ids: readonly string[];
  as_stated?: string;
}

export interface SegmentEvent {
  type: EventType;
  date: string | null;
  precision: Precision;
  source_ids: readonly string[];
  seq?: number;
  by?: readonly string[];
  replaces?: readonly string[];
  claims?: readonly Claim[];
  date_basis?: string;
  related_dates?: readonly (Claim & { label: string })[];
  note?: string;
}

/** 只列出計算狀態與辨識線段需要的欄位；完整格式見 schema/segment.schema.json。 */
export interface Segment {
  id: string;
  events: readonly SegmentEvent[];
}

export interface StatusResult {
  status: Status;
  disputed: boolean;
  undated: EventType[];
}

// D2：null 表示不改變狀態
const EFFECT: Record<EventType, Status | null> = {
  planned: 'planned',
  approved: 'planned',
  construction_start: 'under_construction',
  opened: 'operating',
  rerouted: null,
  electrified: null,
  double_tracked: null,
  underground: null,
  suspended: 'suspended',
  replaced: 'gone',
  closed: 'gone',
  cancelled: 'cancelled',
};

// D3：同年、日期不足以排序時的先後
const RANK: readonly EventType[] = [
  'planned',
  'approved',
  'construction_start',
  'opened',
  'rerouted',
  'electrified',
  'double_tracked',
  'underground',
  'suspended',
  'replaced',
  'closed',
  'cancelled',
];

type DatedEvent = SegmentEvent & { date: string };

const yearOf = (date: string): number => Number(date.slice(0, 4));

function orderSameYear(group: DatedEvent[]): DatedEvent[] {
  if (group.some((e) => e.seq !== undefined)) {
    return [...group].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  }
  const distinctDays =
    group.every((e) => e.precision === 'day') && new Set(group.map((e) => e.date)).size === group.length;
  if (distinctDays) return [...group].sort((a, b) => a.date.localeCompare(b.date));
  return [...group].sort((a, b) => RANK.indexOf(a.type) - RANK.indexOf(b.type));
}

/** 依 D3 排序有日期的事件；沒有日期的事件不列入。不改動輸入。 */
export function orderedEvents(events: readonly SegmentEvent[]): SegmentEvent[] {
  const years = new Map<number, DatedEvent[]>();
  for (const e of events) {
    if (e.date === null) continue;
    const year = yearOf(e.date);
    const group = years.get(year);
    if (group) group.push(e as DatedEvent);
    else years.set(year, [e as DatedEvent]);
  }
  return [...years.keys()].sort((a, b) => a - b).flatMap((year) => orderSameYear(years.get(year)!));
}

// D4：最早說法那年起，到最晚說法的前一年為止
function isDisputed(event: SegmentEvent, year: number): boolean {
  const years = (event.claims ?? []).flatMap((c) => (c.date === null ? [] : [yearOf(c.date)]));
  return years.length > 0 && Math.min(...years) <= year && year < Math.max(...years);
}

/** 線段在該年 12 月 31 日的狀態（D1）。 */
export function status(segment: Segment, year: number): StatusResult {
  if (!Number.isInteger(year)) throw new RangeError(`year 必須是整數：${year}`);
  let current: Status = 'not_yet';
  for (const e of orderedEvents(segment.events)) {
    if (yearOf(e.date!) > year) break;
    current = EFFECT[e.type] ?? current;
  }
  return {
    status: current,
    disputed: segment.events.some((e) => isDisputed(e, year)),
    undated: [...new Set(segment.events.filter((e) => e.date === null).map((e) => e.type))],
  };
}
