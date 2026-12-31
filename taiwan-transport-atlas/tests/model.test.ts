import { describe, expect, it } from 'vitest';
import { dossiers, MODES, segments, sources } from '../web/data';
import {
  dateLabel, eventsIn, FIRST_YEAR, formatHash, LAST_YEAR, lengthKm, LINES, MODE_LABEL, nameAt, parseHash, segmentLabel, yearlyKm,
} from '../web/model';

const seg = (id: string) => segments.find((s) => s.id === id)!;

describe('資料載入', () => {
  it('每個線段都有所屬路線與中文名稱；沒有幾何的不會有等級', () => {
    expect(new Set(segments.map((s) => s.id)).size).toBe(segments.length);
    for (const s of segments) {
      if (s.geometry_grade) expect(s.coords.length, s.id).toBeGreaterThan(1);
      else expect(s.coords, s.id).toEqual([]);
      expect(LINES.find((l) => l.id === s.line_id)?.mode, s.id).toBe(s.mode);
      expect(segmentLabel(s.id), s.id).not.toMatch(/[a-z]/);
      if (s.dossier_id) expect(dossiers.has(s.dossier_id), s.id).toBe(true);
    }
    for (const l of LINES) expect(segments.some((s) => s.line_id === l.id), l.id).toBe(true);
    expect(Object.keys(MODE_LABEL)).toEqual([...MODES]);
  });
  it('同一條線裡的路段名稱不重複，拼音相同的站名分得開', () => {
    const labels = segments.map((s) => `${s.line_id} ${segmentLabel(s.id)}`);
    expect(labels.filter((l, i) => labels.indexOf(l) !== i)).toEqual([]);
    expect(segmentLabel('trunk-xiangshan-zhunan')).toBe('香山—竹南');
    expect(segmentLabel('metro-chiangkaishekmemorialhall-xiangshan')).toBe('中正紀念堂—象山');
  });
  it('畫面引用的來源都查得到', () => {
    const text = JSON.stringify([segments.map(({ coords: _, ...rest }) => rest), [...dossiers.values()]]);
    for (const id of text.match(/S\d{4}/g)!) expect(sources.has(id), id).toBe(true);
  });
  it('所有事件都在時間軸範圍內', () => {
    for (const s of segments) for (const e of s.events.filter((x) => x.date)) {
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
    expect(km.size).toBe(LAST_YEAR - FIRST_YEAR + 1);
    expect(km.get(1887)).toBe(0);
    expect(Math.abs(km.get(1893)! - 96)).toBeLessThan(3); // S0001：全長 96 公里
    expect(km.get(1908)! - km.get(1907)!).toBeCloseTo(lengthKm(seg('trunk-south-sanchahe-huludun').coords), 5);
    expect(km.get(1922)!).toBeGreaterThan(km.get(1908)!);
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
  it('列出當年事件', () => {
    expect(eventsIn(segments, 1908).filter((e) => e.segment.line_id === 'trunk').map((e) => [e.segment.id, e.event.type])).toEqual([['trunk-south-sanchahe-huludun', 'opened']]);
  });
});

describe('網址', () => {
  it('來回轉換不變', () => {
    for (const v of [
      { year: 1902, modes: MODES, line: null, seg: null },
      { year: 2020, modes: ['hsr', 'metro'] as const, line: null, seg: null },
      { year: 1922, modes: ['rail'] as const, line: 'coast', seg: null },
      { year: 1893, modes: MODES, line: 'trunk-qing', seg: 'trunk-qing-yangmei-hsinchu' },
    ]) expect(parseHash(formatHash(v), segments)).toEqual(v);
  });
  it('錯誤或超出範圍的值不會壞掉', () => {
    expect(parseHash('', segments)).toEqual({ year: LAST_YEAR, modes: MODES, line: null, seg: null });
    expect(parseHash('#year=abc&line=x&seg=<b>&modes=x', segments)).toEqual({ year: LAST_YEAR, modes: MODES, line: null, seg: null });
    expect(parseHash('#year=1500', segments).year).toBe(FIRST_YEAR);
    expect(parseHash('#year=2999', segments).year).toBe(LAST_YEAR);
    expect(parseHash('#line=hsr&modes=rail', segments).modes).toEqual(['rail', 'hsr']);
  });
});
