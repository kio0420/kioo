import { describe, expect, it } from 'vitest';
import { dossiers, segments, sources } from '../web/data';
import {
  dateLabel, eventLabel, eventsIn, FIRST_YEAR, formatHash, LAST_YEAR, lengthKm, LINES, nameAt, parseHash, segmentLabel, yearlyKm,
} from '../web/model';

const seg = (id: string) => segments.find((s) => s.id === id)!;

describe('資料載入', () => {
  it('每個線段都有幾何、所屬路線、中文名稱與政策檔案', () => {
    expect(segments).toHaveLength(314);
    for (const s of segments) {
      expect(s.coords.length, s.id).toBeGreaterThan(1);
      expect(LINES.map((l) => l.id)).toContain(s.line_id);
      expect(segmentLabel(s.id), s.id).not.toMatch(/[a-z]/);
      expect(dossiers.has(s.dossier_id!), s.id).toBe(true);
    }
  });
  it('畫面引用的來源都查得到', () => {
    const text = JSON.stringify([segments.map(({ coords: _, ...rest }) => rest), [...dossiers.values()]]);
    for (const id of text.match(/S\d{4}/g)!) expect(sources.has(id), id).toBe(true);
  });
  it('所有事件都在時間軸範圍內', () => {
    for (const s of segments) for (const e of s.events.filter((e) => e.date !== null)) {
      expect(Number(e.date!.slice(0, 4))).toBeGreaterThanOrEqual(FIRST_YEAR);
      expect(Number(e.date!.slice(0, 4))).toBeLessThanOrEqual(LAST_YEAR);
    }
  });
});

describe('里程', () => {
  it('緯度一度約 111 公里', () => {
    expect(lengthKm([[121, 24], [121, 25]])).toBeCloseTo(111.2, 0);
  });
  it('各年里程與文獻的通車範圍相符', () => {
    const km = new Map(yearlyKm(segments).map((r) => [r.year, r.km]));
    expect(km.size).toBe(140);
    expect(km.get(1887)).toBe(0);
    expect(Math.abs(km.get(1893)! - 96)).toBeLessThan(3); // S0001：全長 96 公里
    expect(km.get(1908)! - km.get(1907)!).toBeCloseTo(lengthKm(seg('trunk-south-sanchahe-huludun').coords), 5);
    expect(km.get(1922)!).toBeGreaterThan(km.get(1908)!);
  });
  it('臺鐵里程與官方統計相差 3% 以內', () => {
    // data.gov.tw/dataset/33387，三類里程加總；1951 年以前沒有資料，1991 年的差異見 docs/DATA_GAPS.md
    const rows = new Map(yearlyKm(segments).map((r) => [r.year, r.rail]));
    for (const [year, official] of [[1951, 939.8], [1971, 1000.4], [1981, 1091.2], [1996, 1107.7], [2016, 1065]] as const) {
      expect(Math.abs(rows.get(year)! / official - 1), String(year)).toBeLessThan(0.03);
    }
  });
  it('分運具加總等於合計，高鐵與捷運從通車年開始', () => {
    const rows = new Map(yearlyKm(segments).map((r) => [r.year, r]));
    for (const r of rows.values()) expect(r.rail + r.hsr + r.metro).toBeCloseTo(r.km, 6);
    expect([rows.get(1995)!.metro, rows.get(2006)!.hsr]).toEqual([0, 0]);
    expect(rows.get(2016)!.hsr).toBeGreaterThan(rows.get(2007)!.hsr);
  });
});

describe('名稱與日期', () => {
  it('依年份換名', () => {
    const s = seg('coast-qingshui-zhuifen');
    expect([nameAt(s, 1921), nameAt(s, 1922)]).toEqual(['王田支線', '海岸線']);
  });
  it('標示日期精度', () => {
    expect(dateLabel('1908-04-20', 'day')).toBe('1908年4月20日');
    expect(dateLabel('1908', 'year')).toBe('1908年');
    expect(dateLabel('1908', 'approx')).toBe('約1908年');
    expect(dateLabel(null, 'approx')).toBe('日期不明');
  });
  it('同起訖的新舊線位分得出來', () => {
    expect(segmentLabel('yilan-sandiaoling-mudan-old')).toBe('三貂嶺—牡丹（舊線）');
    const labels = segments.map((s) => `${s.line_id} ${segmentLabel(s.id)}`);
    expect(labels.filter((l, i) => labels.indexOf(l) !== i)).toEqual([]);
  });
  it('停駛後再通車寫成恢復行駛', () => {
    const s = seg('jiji-jiji-checheng');
    const opened = s.events.filter((e) => e.type === 'opened');
    expect([eventLabel(s, opened[0]!), eventLabel(s, opened.at(-1)!)]).toEqual(['通車', '恢復行駛']);
  });
  it('列出當年事件', () => {
    expect(eventsIn(segments, 1908).map((e) => [e.segment.id, e.event.type])).toEqual([['trunk-south-sanchahe-huludun', 'opened']]);
  });
});

describe('網址', () => {
  it('來回轉換不變', () => {
    for (const v of [
      { year: 1902, line: null, seg: null, hide: [] },
      { year: 1922, line: 'coast', seg: null, hide: ['hsr', 'road'] as const },
      { year: 1893, line: 'trunk-qing', seg: 'trunk-qing-yangmei-hsinchu', hide: [] },
    ]) expect(parseHash(formatHash(v), segments)).toEqual(v);
  });
  it('錯誤或超出範圍的值不會壞掉', () => {
    expect(parseHash('', segments)).toEqual({ year: LAST_YEAR, line: null, seg: null, hide: [] });
    expect(parseHash('#year=abc&line=x&seg=<b>&hide=x', segments)).toEqual({ year: LAST_YEAR, line: null, seg: null, hide: [] });
    expect(parseHash('#year=1500', segments).year).toBe(FIRST_YEAR);
    expect(parseHash('#year=2100', segments).year).toBe(LAST_YEAR);
  });
});
