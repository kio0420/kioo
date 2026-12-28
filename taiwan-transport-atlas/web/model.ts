// 不碰畫面的計算與文字。狀態一律由 status() 決定。
import type { AtlasSegment, Point } from './data';
import { orderedEvents, status, type EventType, type Precision, type SegmentEvent, type Status } from './status';

export const FIRST_YEAR = 1887;
// M0 只收錄到海線通車。之後的改線尚無資料，再往後拖會畫出錯的位置（docs/DATA_GAPS.md）。
export const LAST_YEAR = 1922;

/** 由北到南，海線最後。 */
export const LINES: readonly { id: string; name: string }[] = [
  { id: 'trunk-qing', name: '清代鐵路' },
  { id: 'trunk', name: '縱貫線' },
  { id: 'coast', name: '海線' },
  { id: 'chengzhui', name: '成追線' },
];

export const STATUS_LABEL: Record<Status, string> = {
  not_yet: '尚未興建',
  planned: '規劃中',
  under_construction: '施工中',
  operating: '營運中',
  suspended: '停駛',
  gone: '已消失',
  cancelled: '未興建',
};

export const EVENT_LABEL: Record<EventType, string> = {
  planned: '規劃',
  approved: '核准',
  construction_start: '開工',
  opened: '通車',
  rerouted: '改線',
  replaced: '被新線取代',
  electrified: '電氣化',
  double_tracked: '雙軌化',
  underground: '地下化',
  suspended: '停駛',
  closed: '廢止',
  cancelled: '取消',
};

const PLACE: Record<string, string> = {
  keelung: '基隆', badu: '八堵', shuifanjiao: '水返腳（汐止）', xizhi: '汐止', xikou: '錫口（松山）',
  dadaocheng: '大稻埕', daleikeng: '打類坑（迴龍）', taipei: '臺北', taoyuan: '桃園', zhongli: '中壢', yangmei: '楊梅',
  hsinchu: '新竹', zhonggang: '中港（竹南）', miaoli: '苗栗', sanchahe: '三叉河（三義）', huludun: '葫蘆墩（豐原）',
  changhua: '彰化', douliu: '斗六', chiayi: '嘉義', shinei: '新營', tainan: '臺南', takao: '打狗（高雄）',
  zhunan: '竹南', qingshui: '清水', zhuifen: '追分', chenggong: '成功',
};

export function segmentLabel(id: string): string {
  return id
    .split('-')
    .slice(-2)
    .map((p) => PLACE[p] ?? p)
    .join('—');
}

export function dateLabel(date: string | null, precision: Precision): string {
  if (date === null) return '日期不明';
  const [y, m, d] = date.split('-');
  if (precision === 'day') return `${y}年${Number(m)}月${Number(d)}日`;
  return precision === 'approx' ? `約${y}年` : `${y}年`;
}

/** 該年的名稱（from 含當年，to 不含）；沒有符合的就用第一個。 */
export function nameAt(segment: AtlasSegment, year: number): string {
  const hit = segment.names.find((n) => (n.from === null || Number(n.from.slice(0, 4)) <= year) && (n.to === null || year < Number(n.to.slice(0, 4))));
  return (hit ?? segment.names[0])!.name;
}

export function lengthKm(coords: readonly Point[]): number {
  let km = 0;
  for (let i = 1; i < coords.length; i++) {
    const [x1, y1] = coords[i - 1]!;
    const [x2, y2] = coords[i]!;
    const rad = Math.PI / 180;
    const h =
      Math.sin(((y2 - y1) * rad) / 2) ** 2 +
      Math.cos(y1 * rad) * Math.cos(y2 * rad) * Math.sin(((x2 - x1) * rad) / 2) ** 2;
    km += 2 * 6371 * Math.asin(Math.sqrt(h));
  }
  return km;
}

export interface YearRow {
  year: number;
  km: number;
}

/** 各年底營運中的里程（由圖上線段量得，為約數）。 */
export function yearlyKm(segments: readonly AtlasSegment[]): YearRow[] {
  const lengths = segments.map((s) => lengthKm(s.coords));
  return Array.from({ length: LAST_YEAR - FIRST_YEAR + 1 }, (_, i) => {
    const year = FIRST_YEAR + i;
    return { year, km: segments.reduce((sum, s, j) => sum + (status(s, year).status === 'operating' ? lengths[j]! : 0), 0) };
  });
}

export interface YearEvent {
  segment: AtlasSegment;
  event: SegmentEvent;
}

export function eventsIn(segments: readonly AtlasSegment[], year: number): YearEvent[] {
  return segments.flatMap((segment) =>
    orderedEvents(segment.events)
      .filter((event) => Number(event.date!.slice(0, 4)) === year)
      .map((event) => ({ segment, event })),
  );
}

export interface View {
  year: number;
  line: string | null;
  seg: string | null;
}

export function parseHash(hash: string, segments: readonly AtlasSegment[]): View {
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  const raw = Number(q.get('year') || NaN);
  const year = Number.isFinite(raw) ? Math.min(LAST_YEAR, Math.max(FIRST_YEAR, Math.round(raw))) : LAST_YEAR;
  const seg = segments.find((s) => s.id === q.get('seg'));
  if (seg) return { year, line: seg.line_id, seg: seg.id };
  const line = LINES.find((l) => l.id === q.get('line'));
  return { year, line: line?.id ?? null, seg: null };
}

export function formatHash(view: View): string {
  const q = new URLSearchParams({ year: String(view.year) });
  if (view.line) q.set('line', view.line);
  if (view.seg) q.set('seg', view.seg);
  return `#${q}`;
}
