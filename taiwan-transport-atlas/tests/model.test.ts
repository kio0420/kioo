import { describe, expect, it } from 'vitest';
import { dossiers, segments, sources, stories } from '../web/data';
import {
  dateLabel, eventLabel, eventsIn, FIRST_YEAR, formatHash, LAST_YEAR, lengthKm, LINES, nameAt, parseHash, search, segmentLabel, stepView, yearlyKm,
} from '../web/model';

const seg = (id: string) => segments.find((s) => s.id === id)!;

const plain = { map: null, alpha: 70, compare: null, story: null, step: 0 };

describe('資料載入', () => {
  it('每個線段都有幾何、所屬路線、中文名稱與政策檔案', () => {
    expect(segments).toHaveLength(400);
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
  it('糖鐵客運里程與官方統計相差 10% 以內', () => {
    // S1330 表2-1；差異來源與 1959、1960 年見 docs/DATA_GAPS.md
    const rows = new Map(yearlyKm(segments).map((r) => [r.year, r.sugar]));
    for (const [year, official] of [[1916, 413.7], [1930, 519.1], [1940, 498.5], [1954, 681.4], [1961, 573.2], [1967, 525.9]] as const) {
      expect(Math.abs(rows.get(year)! / official - 1), String(year)).toBeLessThan(0.1);
    }
    expect([rows.get(1908), rows.get(1982)]).toEqual([0, 0]);
  });
  it('分運具加總等於合計，高鐵與捷運從通車年開始', () => {
    const rows = new Map(yearlyKm(segments).map((r) => [r.year, r]));
    for (const r of rows.values()) expect(r.rail + r.sugar + r.hsr + r.metro).toBeCloseTo(r.km, 6);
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
      { year: 1902, line: null, seg: null, hide: [], ...plain },
      { year: 1922, line: 'coast', seg: null, hide: ['hsr', 'road'] as const, ...plain },
      { year: 1893, line: 'trunk-qing', seg: 'trunk-qing-yangmei-hsinchu', hide: [], ...plain },
    ]) expect(parseHash(formatHash(v), segments)).toEqual(v);
  });
  it('錯誤或超出範圍的值不會壞掉', () => {
    expect(parseHash('', segments)).toEqual({ year: LAST_YEAR, line: null, seg: null, hide: [], ...plain });
    expect(parseHash('#year=abc&line=x&seg=<b>&hide=x', segments)).toEqual({ year: LAST_YEAR, line: null, seg: null, hide: [], ...plain });
    expect(parseHash('#year=1500', segments).year).toBe(FIRST_YEAR);
    expect(parseHash('#year=2100', segments).year).toBe(LAST_YEAR);
  });
  it('老地圖、不透明度與比較年份來回不變', () => {
    for (const v of [
      { year: 1922, line: null, seg: null, hide: [], map: 'JM20K_1904', alpha: 70, compare: null, story: null, step: 0 },
      { year: 2000, line: 'coast', seg: null, hide: [], map: 'JM20K_1904', alpha: 0, compare: 1930, story: null, step: 0 },
      { year: 1930, line: null, seg: null, hide: [], map: null, alpha: 70, compare: 1908, story: null, step: 0 },
    ]) expect(parseHash(formatHash(v), segments)).toEqual(v);
  });
  it('不透明度只在有老地圖且不是 70 時寫進網址', () => {
    const v = parseHash('#year=1922', segments);
    expect(formatHash(v)).toBe('#year=1922');
    expect(formatHash({ ...v, alpha: 30 })).toBe('#year=1922');
    expect(formatHash({ ...v, map: 'JM20K_1904' })).toBe('#year=1922&map=JM20K_1904');
    expect(formatHash({ ...v, map: 'JM20K_1904', alpha: 30 })).toBe('#year=1922&map=JM20K_1904&alpha=30');
  });
  it('老地圖參數的無效值忽略或夾到範圍內', () => {
    expect(parseHash('#map=x&alpha=abc&compare=', segments)).toMatchObject(plain);
    expect(parseHash('#alpha=-5&compare=1', segments)).toMatchObject({ alpha: 0, compare: FIRST_YEAR });
    expect(parseHash('#alpha=999&compare=9999', segments)).toMatchObject({ alpha: 100, compare: LAST_YEAR });
    expect(parseHash('#compare=abc', segments).compare).toBeNull();
  });
});

describe('主題故事', () => {
  const parse = (hash: string) => parseHash(hash, segments, stories);

  it('每一段指到的路線、路段與引用來源都存在', () => {
    expect(stories).toHaveLength(6);
    for (const story of stories) for (const step of story.steps) {
      const to = stepView(step, segments);
      expect(LINES.map((l) => l.id), `${story.id} ${step.heading}`).toContain(to.line);
      expect(to.seg).toBe(step.seg ?? null);
      for (const id of step.paragraphs.flatMap((p) => p.source_ids)) expect(sources.has(id), id).toBe(true);
    }
  });
  it('短網址用該段的年份、路線與比較', () => {
    expect(parse('#story=hsr')).toEqual({ year: 1993, line: 'hsr', seg: null, hide: [], ...plain, story: 'hsr' });
    expect(parse('#story=hsr&step=4')).toMatchObject({ year: 2007, compare: 2006, step: 3 });
    expect(parse('#story=mountain-coast')).toMatchObject({ year: 1908, line: 'trunk', seg: 'trunk-south-sanchahe-huludun' });
  });
  it('每一段來回不變，包含讀者改過的年份與比較', () => {
    for (const story of stories) story.steps.forEach((s, step) => {
      const v = { ...stepView(s, segments), hide: [], ...plain, compare: s.compare ?? null, story: story.id, step };
      expect(parse(formatHash(v))).toEqual(v);
      for (const changed of [{ ...v, year: 1950 }, { ...v, compare: null }, { ...v, compare: 1930 }, { ...v, map: 'JM20K_1904', alpha: 30 }])
        expect(parse(formatHash(changed))).toEqual(changed);
    });
  });
  it('步驟從 1 起寫進網址，第 1 段省略', () => {
    expect(formatHash(parse('#story=hsr&step=1'))).not.toContain('step=');
    expect(formatHash(parse('#story=hsr&step=3'))).toContain('story=hsr&step=3');
  });
  it('網址寫了的值蓋過該段的值', () => {
    expect(parse('#story=hsr&year=1950')).toMatchObject({ year: 1950, line: 'hsr' });
    expect(parse('#story=mountain-coast&line=coast')).toMatchObject({ line: 'coast', seg: null });
  });
  it('無效的故事忽略，段落超界夾到範圍內', () => {
    expect(parse('#story=x&step=3')).toEqual(parse(''));
    expect(parse('#story=hsr&step=99').step).toBe(5);
    expect(parse('#story=hsr&step=-2').step).toBe(0);
    expect(parse('#story=hsr&step=abc').step).toBe(0);
  });
});

describe('搜尋', () => {
  const find = (q: string) => search(q, segments, stories);

  it('臺台相同、前後空白不計，找得到路線、路段、歷年名稱與故事', () => {
    expect(find(' 台東線 ')).toEqual(find('臺東線'));
    expect(find('臺東線').map((h) => h.id)).toContain('taitung');
    expect(find('三貂嶺—牡丹').map((h) => h.id)).toContain('yilan-sandiaoling-mudan-old');
    expect(find('王田支線').map((h) => h.id)).toContain('coast-qingshui-zhuifen');
    expect(find('高鐵').map((h) => [h.kind, h.id])).toEqual(expect.arrayContaining([['line', 'hsr'], ['story', 'hsr']]));
  });
  it('空字串與查無結果回空清單', () => {
    expect(find('   ')).toEqual([]);
    expect(find('不存在的地方')).toEqual([]);
  });
});
