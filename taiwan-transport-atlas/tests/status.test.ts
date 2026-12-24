import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  orderedEvents,
  status,
  type EventType,
  type Precision,
  type Segment,
  type SegmentEvent,
  type Status,
  type StatusResult,
} from '../web/status';

const root = resolve(import.meta.dirname, '..');
const readJson = <T>(path: string): T => JSON.parse(readFileSync(resolve(root, path), 'utf8')) as T;

// 以下自編的線段（id 以 example- 開頭）與年份全部虛構，只用來測試規則，不可當史實引用。
function ev(type: EventType, date: string | null, extra: Partial<SegmentEvent> = {}): SegmentEvent {
  const precision: Precision = date === null ? 'approx' : date.length === 4 ? 'year' : 'day';
  return { type, date, precision, source_ids: date === null ? [] : ['S9001'], ...extra };
}
const seg = (...events: SegmentEvent[]): Segment => ({ id: 'example-test', events });
const result = (s: Status, disputed = false, undated: EventType[] = []): StatusResult => ({
  status: s,
  disputed,
  undated,
});

function permutations<T>(items: T[]): T[][] {
  if (items.length <= 1) return [items];
  return items.flatMap((item, i) =>
    permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]),
  );
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

describe('status_cases.json', () => {
  const fixture = readJson<{
    cases: {
      name: string;
      segments: Segment[];
      expected: (StatusResult & { segment: string; year: number })[];
    }[];
  }>('tests/fixtures/status_cases.json');

  it('有四種情況', () => {
    expect(fixture.cases).toHaveLength(4);
  });

  for (const c of fixture.cases) {
    it.each(c.expected)(`${c.name}：$segment $year`, ({ segment, year, ...expected }) => {
      const found = c.segments.find((s) => s.id === segment);
      expect(found).toBeDefined();
      expect(status(found!, year)).toStrictEqual(expected);
    });
  }
});

describe('年份邊界', () => {
  const s = seg(ev('planned', '1900'), ev('construction_start', '1902'), ev('opened', '1905-12-31'), ev('closed', '1950-01-01'));

  it.each<[number, Status]>([
    [1800, 'not_yet'],
    [1899, 'not_yet'],
    [1900, 'planned'],
    [1901, 'planned'],
    [1902, 'under_construction'],
    [1904, 'under_construction'],
    [1905, 'operating'],
    [1949, 'operating'],
    [1950, 'gone'],
    [3000, 'gone'],
  ])('%i → %s', (year, expected) => {
    expect(status(s, year)).toStrictEqual(result(expected));
  });

  it('approx 視同該年', () => {
    const a = seg(ev('opened', '1905', { precision: 'approx' }));
    expect(status(a, 1904).status).toBe('not_yet');
    expect(status(a, 1905).status).toBe('operating');
  });

  it.each([1905.5, Number.NaN, Number.POSITIVE_INFINITY])('year 為 %s 時丟出 RangeError', (year) => {
    expect(() => status(s, year)).toThrow(RangeError);
  });
});

describe('同年多事件（D3）', () => {
  const opening = ev('opened', '1900');

  function expectOrder(sameYear: SegmentEvent[], expected: Status, before: SegmentEvent[] = [opening]) {
    for (const shuffled of permutations(sameYear)) {
      const events = [...shuffled, ...before];
      expect(orderedEvents(events)).toStrictEqual([...before, ...sameYear]);
      expect(status(seg(...events), 1910).status).toBe(expected);
    }
  }

  it('全部是 day 且日期不同時照日期，不照類型', () => {
    expectOrder([ev('suspended', '1910-04-01'), ev('opened', '1910-10-01')], 'operating');
    expectOrder([ev('opened', '1910-02-01'), ev('suspended', '1910-03-01'), ev('opened', '1910-04-01')], 'operating', []);
  });

  it('seq 優先於類型先後', () => {
    expectOrder(
      [ev('suspended', '1910', { seq: 1 }), ev('opened', '1910', { seq: 2 })],
      'operating',
    );
    expectOrder(
      [ev('suspended', '1910', { seq: 1 }), ev('opened', '1910', { seq: 2 }), ev('closed', '1910', { seq: 3 })],
      'gone',
    );
  });

  it('只有年份時照類型先後', () => {
    expectOrder(
      [ev('planned', '1910'), ev('approved', '1910'), ev('construction_start', '1910'), ev('opened', '1910')],
      'operating',
      [],
    );
    expectOrder([ev('planned', '1910'), ev('cancelled', '1910')], 'cancelled', []);
  });

  it('混有 year 與 day 時照類型先後', () => {
    expectOrder([ev('approved', '1910-12-01'), ev('construction_start', '1910')], 'under_construction', []);
  });

  it('日期相同時照類型先後', () => {
    expectOrder([ev('approved', '1910-05-05'), ev('construction_start', '1910-05-05')], 'under_construction', []);
  });

  it('不同年份依年份排序，與輸入順序無關', () => {
    const events = [ev('closed', '1930'), ev('opened', '1920'), ev('suspended', '1910')];
    expect(orderedEvents(events).map((e) => e.date)).toStrictEqual(['1910', '1920', '1930']);
  });

  it('沒有日期的事件不列入排序結果', () => {
    expect(orderedEvents([ev('closed', null), opening])).toStrictEqual([opening]);
  });
});

describe('缺日期', () => {
  it('缺 opened：停在前一個狀態並附標記', () => {
    const s = seg(ev('construction_start', '1900'), ev('opened', null), ev('electrified', '1920'));
    expect(status(s, 1899)).toStrictEqual(result('not_yet', false, ['opened']));
    expect(status(s, 1930)).toStrictEqual(result('under_construction', false, ['opened']));
  });

  it('缺結束事件：維持營運並附標記', () => {
    const s = seg(ev('opened', '1900'), ev('closed', null));
    expect(status(s, 1899)).toStrictEqual(result('not_yet', false, ['closed']));
    expect(status(s, 3000)).toStrictEqual(result('operating', false, ['closed']));
  });

  it('全部缺日期：依原順序、不重複', () => {
    const s = seg(ev('suspended', null), ev('opened', null), ev('suspended', null), ev('closed', null));
    for (const year of [1800, 1900, 3000]) {
      expect(status(s, year)).toStrictEqual(result('not_yet', false, ['suspended', 'opened', 'closed']));
    }
  });
});

describe('有爭議（D4）', () => {
  const claims = (a: string, b: string) => [
    { date: a, precision: 'year' as const, source_ids: ['S9001'] },
    { date: b, precision: 'year' as const, source_ids: ['S9002'] },
  ];

  it('採用最晚的說法', () => {
    const s = seg(ev('construction_start', '1890'), ev('opened', '1900', { claims: claims('1897', '1900') }));
    expect(status(s, 1896)).toStrictEqual(result('under_construction'));
    expect(status(s, 1897)).toStrictEqual(result('under_construction', true));
    expect(status(s, 1899)).toStrictEqual(result('under_construction', true));
    expect(status(s, 1900)).toStrictEqual(result('operating'));
  });

  it('採用較早的說法時，仍標示到最晚說法的前一年', () => {
    const s = seg(
      ev('construction_start', '1890'),
      ev('opened', '1897', { claims: claims('1897', '1900'), date_basis: '（虛構）' }),
    );
    expect(status(s, 1896)).toStrictEqual(result('under_construction'));
    expect(status(s, 1897)).toStrictEqual(result('operating', true));
    expect(status(s, 1899)).toStrictEqual(result('operating', true));
    expect(status(s, 1900)).toStrictEqual(result('operating'));
  });

  it('說法都在同一年時沒有爭議', () => {
    const s = seg(ev('opened', '1900', { claims: claims('1900', '1900') }));
    expect(status(s, 1900).disputed).toBe(false);
  });
});

describe('不改變狀態的事件（D2）', () => {
  const works: EventType[] = ['electrified', 'double_tracked', 'underground', 'rerouted'];

  it.each(works)('%s：營運中維持營運中', (type) => {
    const s = seg(ev('opened', '1900'), ev(type, '1910'));
    expect(status(s, 1910)).toStrictEqual(result('operating'));
    expect(status(s, 1930)).toStrictEqual(result('operating'));
  });

  it.each(works)('%s：停駛中維持停駛', (type) => {
    const s = seg(ev('opened', '1900'), ev('suspended', '1905'), ev(type, '1910'));
    expect(status(s, 1910)).toStrictEqual(result('suspended'));
    expect(status(s, 1930)).toStrictEqual(result('suspended'));
  });
});

describe('純函式', () => {
  it('不改動深層凍結的輸入', () => {
    const s = deepFreeze(
      seg(
        ev('closed', '1930'),
        ev('suspended', '1910-04-01'),
        ev('opened', '1910-10-01'),
        ev('opened', '1900', {
          claims: [
            { date: '1899', precision: 'year', source_ids: ['S9001'] },
            { date: '1900', precision: 'year', source_ids: ['S9002'] },
          ],
        }),
        ev('electrified', null),
      ),
    );
    const before = JSON.stringify(s);
    expect(status(s, 1920)).toStrictEqual(result('operating', false, ['electrified']));
    expect(orderedEvents(s.events)).not.toBe(s.events);
    expect(JSON.stringify(s)).toBe(before);
  });
});

describe('正式資料 data/events', () => {
  const segments = readdirSync(resolve(root, 'data/events'))
    .filter((f) => f.endsWith('.json'))
    .flatMap((f) => readJson<Segment[]>(`data/events/${f}`));
  const byId = new Map(segments.map((s) => [s.id, s]));

  it('每個線段 1886–1923 每年都能計算', () => {
    expect(segments.length).toBeGreaterThan(0);
    for (const s of segments) {
      for (let year = 1886; year <= 1923; year++) {
        expect(() => status(s, year), `${s.id} ${year}`).not.toThrow();
      }
    }
  });

  it('被取代的那一年，舊線已消失、新線都在營運', () => {
    const replaced = segments.flatMap((s) =>
      s.events.flatMap((e) => (e.type === 'replaced' && e.date !== null ? [{ s, e, year: Number(e.date.slice(0, 4)) }] : [])),
    );
    expect(replaced.length).toBeGreaterThan(0);
    for (const { s, e, year } of replaced) {
      expect(status(s, year).status, `${s.id} ${year}`).toBe('gone');
      expect(e.by?.length, s.id).toBeGreaterThan(0);
      for (const id of e.by!) {
        const next = byId.get(id);
        expect(next, id).toBeDefined();
        expect(status(next!, year).status, `${id} ${year}`).toBe('operating');
      }
    }
  });
});
