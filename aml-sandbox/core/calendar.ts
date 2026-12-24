// 時間與台灣營業日曆。內部時間一律是 epoch 毫秒；時區固定 Asia/Taipei（+08:00，沒有日光節約）。

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
const TZ = 8 * HOUR;

/** 'YYYY-MM-DD'（台北時間 00:00）→ epoch 毫秒。 */
export function parseDate(date: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) throw new Error(`日期格式應為 YYYY-MM-DD：${date}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - TZ;
}

/** epoch 毫秒 → 台北日期 'YYYY-MM-DD'。 */
export function twDate(ms: number): string {
  return new Date(ms + TZ).toISOString().slice(0, 10);
}

/** epoch 毫秒 → '2026-03-02T09:14:00+08:00'。 */
export function twIso(ms: number): string {
  return new Date(ms + TZ).toISOString().slice(0, 19) + '+08:00';
}

/** '2026-03-02T09:14:00+08:00' → epoch 毫秒。 */
export function parseIso(iso: string): number {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) throw new Error(`時間格式錯誤：${iso}`);
  return ms;
}

/** 台北時間的 0（週日）–6（週六）。 */
export function weekday(ms: number): number {
  return new Date(ms + TZ).getUTCDay();
}

/** 台北時間的月份 1–12。 */
export function month(ms: number): number {
  return new Date(ms + TZ).getUTCMonth() + 1;
}

/** 台北時間的日 1–31。 */
export function dayOfMonth(ms: number): number {
  return new Date(ms + TZ).getUTCDate();
}

export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + months, d));
  return t.toISOString().slice(0, 10);
}

// 國定假日。固定日期每年相同；農曆節日（春節、端午、中秋）逐年列出，只涵蓋 2025–2028。
// 2025 年起依《紀念日及節日實施條例》增加 9/28 教師節、10/25 臺灣光復節、12/25 行憲紀念日。
// 補班補假等細節不模擬；春節以除夕到初四共 6 天計。
const FIXED = ['01-01', '02-28', '04-04', '05-01', '09-28', '10-10', '10-25', '12-25'];
const LUNAR: Record<number, { cny: string; dragon: string; moon: string; tomb: string }> = {
  2025: { cny: '2025-01-29', dragon: '2025-05-31', moon: '2025-10-06', tomb: '2025-04-04' },
  2026: { cny: '2026-02-17', dragon: '2026-06-19', moon: '2026-09-25', tomb: '2026-04-05' },
  2027: { cny: '2027-02-06', dragon: '2027-06-09', moon: '2027-09-15', tomb: '2027-04-05' },
  2028: { cny: '2028-01-26', dragon: '2028-05-28', moon: '2028-10-03', tomb: '2028-04-04' },
};

export const CALENDAR_YEARS = Object.keys(LUNAR).map(Number);

const holidayCache = new Map<number, Set<string>>();

function holidaysOf(year: number): Set<string> {
  let set = holidayCache.get(year);
  if (set) return set;
  set = new Set(FIXED.map((d) => `${year}-${d}`));
  const lunar = LUNAR[year];
  if (lunar) {
    const cny = parseDate(lunar.cny);
    for (let i = -1; i <= 4; i++) set.add(twDate(cny + i * DAY));
    set.add(lunar.dragon);
    set.add(lunar.moon);
    set.add(lunar.tomb);
  }
  holidayCache.set(year, set);
  return set;
}

export function isHoliday(ms: number): boolean {
  const d = twDate(ms);
  return holidaysOf(Number(d.slice(0, 4))).has(d);
}

/** 臨櫃營業日：週一到週五且不是國定假日。 */
export function isBusinessDay(ms: number): boolean {
  const w = weekday(ms);
  return w !== 0 && w !== 6 && !isHoliday(ms);
}

/** 春節（初一）的 00:00；該年不在日曆範圍內時回傳 null。 */
export function lunarNewYear(year: number): number | null {
  const lunar = LUNAR[year];
  return lunar ? parseDate(lunar.cny) : null;
}

/** 把某一天的時間推到下一個臨櫃營業日（同一天若已是營業日就不動）。 */
export function nextBusinessDay(dayStart: number): number {
  let t = dayStart;
  for (let i = 0; i < 15 && !isBusinessDay(t); i++) t += DAY;
  return t;
}

/** 某個時間所在台北日期的 00:00。 */
export function startOfDay(ms: number): number {
  return parseDate(twDate(ms));
}
