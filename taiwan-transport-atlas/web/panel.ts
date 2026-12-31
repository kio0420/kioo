import { DOSSIER_FIELDS, type AtlasSegment, type Dossier, type Mode, type Source } from './data';
import { h } from './dom';
import {
  dateLabel, EVENT_LABEL, eventsIn, LAST_YEAR, lengthKm, LINES, MODE_LABEL, nameAt, segmentLabel, STATUS_LABEL, type View, type YearRow,
} from './model';
import { orderedEvents, status, type SegmentEvent } from './status';

const FIELD_LABEL: Record<(typeof DOSSIER_FIELDS)[number], string> = {
  decision: '決策者與時間',
  official_reasons: '官方理由',
  other_motives: '其他動機（研究者的解釋）',
  opposition: '反對與爭議',
  costs: '代價',
  aftermath: '後續',
};
const GRADE = {
  A: '位置取自現代官方圖資',
  B: '位置依大比例尺老地圖描繪',
  C: '位置有一部分是推估，地圖上畫虛線',
};
const TABS = ['路段', '政策與爭議', '來源'] as const;

export interface PanelData {
  segments: readonly AtlasSegment[];
  sources: ReadonlyMap<string, Source>;
  dossiers: ReadonlyMap<string, Dossier>;
  yearly: Readonly<Record<Mode, readonly YearRow[]>>;
}

export interface Panel {
  /** 選取改變時重畫；只換年份時更新狀態文字，保留捲動位置。 */
  render(view: View): void;
}

export function createPanel(root: HTMLElement, data: PanelData, select: (line: string | null, seg: string | null) => void): Panel {
  let drawn: string | null = null;
  let tab = 0;
  let live: ((year: number) => void)[] = [];

  const chip = (s: AtlasSegment) => {
    const el = h('span', { class: 'status' });
    live.push((year) => {
      const now = status(s, year);
      el.dataset.status = now.status;
      el.textContent =
        STATUS_LABEL[now.status] +
        (now.disputed ? '・年份有爭議' : '') +
        (now.undated.length ? `・${now.undated.map((t) => EVENT_LABEL[t]).join('、')}日期不明` : '');
    });
    return el;
  };

  // 點 [S0001] 跳到「來源」分頁的那一筆
  const cite = (id: string) =>
    h('button', {
      type: 'button',
      class: 'cite',
      'aria-label': `來源 ${id}：${data.sources.get(id)?.title ?? ''}`,
      click: () => {
        showTab(2);
        const entry = root.querySelector<HTMLElement>(`[data-source="${id}"]`);
        entry?.focus();
        entry?.scrollIntoView({ block: 'center' });
      },
    }, `[${id}]`);
  const cites = (ids: readonly string[]) => ids.map(cite);
  const linked = (text: string) => text.split(/(S\d{4})/).map((part) => (data.sources.has(part) ? cite(part) : part));

  function showTab(i: number) {
    tab = i;
    root.querySelectorAll<HTMLElement>('[role=tab]').forEach((b, j) => {
      b.setAttribute('aria-selected', String(i === j));
      b.tabIndex = i === j ? 0 : -1;
    });
    root.querySelectorAll<HTMLElement>('[role=tabpanel]').forEach((p, j) => (p.hidden = i !== j));
  }

  function eventItem(e: SegmentEvent) {
    return h('li', {},
      h('p', {}, h('strong', {}, `${dateLabel(e.date, e.precision)}　${EVENT_LABEL[e.type]}`), ' ', ...cites(e.source_ids)),
      e.by && h('p', {}, '取代它的新線：', ...e.by.flatMap((id) => [segButton(id), ' '])),
      e.replaces && h('p', {}, '取代的舊線：', ...e.replaces.flatMap((id) => [segButton(id), ' '])),
      e.claims && h('div', { class: 'claims' },
        h('p', {}, '各來源說法：'),
        h('ul', {}, ...e.claims.map((c) => h('li', {}, dateLabel(c.date, c.precision), c.as_stated ? `「${c.as_stated}」` : '', ' ', ...cites(c.source_ids)))),
        e.date_basis && h('p', {}, '採用理由：', ...linked(e.date_basis))),
      ...(e.related_dates ?? []).map((r) => h('p', {}, `${dateLabel(r.date, r.precision)}　${r.label} `, ...cites(r.source_ids))),
      e.note && h('p', { class: 'note' }, ...linked(e.note)));
  }

  const segButton = (id: string) => {
    const s = data.segments.find((x) => x.id === id)!;
    return h('button', { type: 'button', class: 'link', click: () => select(s.line_id, id) }, segmentLabel(id));
  };

  const isGone = (s: AtlasSegment) => status(s, LAST_YEAR).status === 'gone'; // 已消失的排在後面
  const segRow = (s: AtlasSegment) =>
    h('li', {}, h('button', { type: 'button', class: 'row', click: () => select(s.line_id, s.id) }, h('span', {}, segmentLabel(s.id)), chip(s), !s.coords.length && h('span', { class: 'note' }, '地圖上未畫出')));

  function overview(modes: readonly Mode[]) {
    const segments = data.segments.filter((s) => modes.includes(s.mode));
    const heading = h('h2', {});
    const list = h('ul', { class: 'happened' });
    live.push((year) => {
      heading.textContent = `${year}年發生的事`;
      const found = eventsIn(segments, year);
      // 同一條線同類事件併成一列
      const groups = new Map<string, AtlasSegment[]>();
      for (const { segment, event } of found) {
        const key = `${segment.line_id}|${event.type}`;
        groups.set(key, [...(groups.get(key) ?? []), segment]);
      }
      list.replaceChildren(
        ...[...groups].map(([key, segs]) => {
          const [line, type] = key.split('|') as [string, SegmentEvent['type']];
          return h('li', {}, h('strong', {}, `${LINES.find((l) => l.id === line)!.name}${EVENT_LABEL[type]}`), '：',
            ...segs.flatMap((s, i) => [i ? '、' : '', segButton(s.id)]));
        }),
        ...(found.length ? [] : [h('li', {}, '這一年沒有收錄的事件。')]),
      );
    });
    return [
      heading, list,
      ...modes.flatMap((mode) => [h('h2', {}, MODE_LABEL[mode]),
      h('ul', { class: 'rows' }, ...LINES.filter((l) => l.mode === mode).map((l) => {
        const own = segments.filter((s) => s.line_id === l.id);
        const info = h('span', { class: 'status' });
        live.push((year) => {
          const km = own.reduce((sum, s) => sum + (status(s, year).status === 'operating' ? lengthKm(s.coords) : 0), 0);
          const running = own.some((s) => status(s, year).status === 'operating');
          info.textContent = km ? `營運約 ${km < 10 ? km.toFixed(1) : Math.round(km)} 公里` : running ? '營運中（里程無圖資）' : '沒有營運路段';
        });
        return h('li', {}, h('button', { type: 'button', class: 'row', click: () => select(l.id, null) }, h('span', {}, l.name), info));
      }))]),
      h('details', {}, h('summary', {}, '各年底營運里程（公里）'),
        h('table', {}, h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, '年'), ...modes.map((m) => h('th', { scope: 'col' }, `${MODE_LABEL[m]}（約）`)))),
          h('tbody', {}, ...data.yearly.rail.map((r, i) => h('tr', {}, h('td', {}, String(r.year)), ...modes.map((m) => h('td', {}, String(Math.round(data.yearly[m][i]!.km))))))))),
      h('details', {}, h('summary', {}, '收錄範圍與資料來源'),
        h('p', {}, `收錄臺鐵與前身的路線、高鐵、捷運與輕軌，到 ${LAST_YEAR} 年底。不含糖業、林業與工廠專用鐵路，公路還沒有資料。`),
        h('p', {}, '狀態以每年 12 月 31 日為準。里程由圖上線段量得，是約數；高雄輕軌與部分興建中的路線沒有可用的位置圖資，沒有畫出，也沒有計入里程。'),
        h('p', {}, '海岸線與地名是現代的，只供對照位置。海岸線、車站、現代鐵路、高鐵與捷運路線：內政部國土測繪中心（政府資料開放授權條款第 1 版），海岸線經 taiwan-atlas（MIT）整理。'),
        h('p', {}, '早期路線依中央研究院人社中心 GIS 專題中心的老地圖描繪（CC BY-NC，姓名標示、非商業）。地圖程式：MapLibre GL JS（BSD-3-Clause）。')),
    ];
  }

  function segmentTab(s: AtlasSegment) {
    return [
      h('p', {}, chip(s), s.coords.length ? `　約 ${lengthKm(s.coords).toFixed(1)} 公里` : ''),
      h('h3', {}, '經過'),
      h('ol', { class: 'events' }, ...orderedEvents(s.events).concat(s.events.filter((e) => e.date === null)).map(eventItem)),
      h('h3', {}, '位置可信度'),
      ...(s.geometry_grade
        ? [h('p', {}, `${s.geometry_grade} 級：${GRADE[s.geometry_grade]}。`), h('p', { class: 'note' }, ...linked(s.geometry_basis!))]
        : [h('p', {}, '沒有可用的位置圖資，地圖上未畫出。')]),
      h('p', {}, h('button', { type: 'button', class: 'link', click: () => select(s.line_id, null) }, '看這條線的所有路段')),
    ];
  }

  // 一條線可能有多份檔案（例如臺東線的窄軌興建與後來拓寬）
  function dossierTab(ds: readonly Dossier[]) {
    return ds.flatMap((d) => [
      h('h3', {}, d.title),
      ...DOSSIER_FIELDS.flatMap((f) => [
        h('h4', {}, FIELD_LABEL[f]),
        d[f].length
          ? h('ul', { class: 'statements' }, ...d[f].map((x) =>
              h('li', {}, x.text, x.attributed_to ? `（${x.attributed_to}）` : '', ' ', ...cites(x.source_ids))))
          : h('p', {}, '查無資料。'),
      ]),
    ]);
  }

  function sourceTab(own: readonly AtlasSegment[], ds: readonly Dossier[]) {
    // 收集這個面板引用到的所有來源（含附註文字裡提到的）
    const used = new Set(JSON.stringify([own.map(({ coords: _, ...rest }) => rest), ds]).match(/S\d{4}/g));
    return [h('ul', { class: 'sources' }, ...[...used].sort().flatMap((id) => {
      const s = data.sources.get(id);
      if (!s) return [];
      return [h('li', { 'data-source': id, tabindex: '-1' },
        h('p', {}, `[${id}] `, s.url ? h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer' }, s.title) : s.title),
        h('p', { class: 'note' }, [s.publisher, s.published, `查閱 ${s.accessed}`].filter(Boolean).join('，')),
        s.locator && h('p', { class: 'note' }, `原文位置：${s.locator}`))];
    }))];
  }

  function detail(view: View) {
    const line = LINES.find((l) => l.id === view.line)!;
    const own = data.segments.filter((s) => (view.seg ? s.id === view.seg : s.line_id === view.line));
    const dossiers = [...new Set(own.map((s) => s.dossier_id))].sort().map((id) => data.dossiers.get(id)!);
    const sub = h('p', { class: 'note' });
    if (view.seg) live.push((year) => (sub.textContent = line.name + (status(own[0]!, year).status === 'not_yet' ? '' : `　當年名稱：${nameAt(own[0]!, year)}`)));
    const bodies = [
      view.seg ? segmentTab(own[0]!) : [h('ul', { class: 'rows' }, ...[...own].sort((a, b) => Number(isGone(a)) - Number(isGone(b))).map(segRow))],
      dossierTab(dossiers),
      sourceTab(own, dossiers),
    ];
    const tabs = h('div', { role: 'tablist', 'aria-label': '路線檔案', class: 'tabs' }, ...TABS.map((t, i) =>
      h('button', { type: 'button', role: 'tab', id: `tab-${i}`, 'aria-controls': `tabpanel-${i}`, click: () => showTab(i) }, t)));
    tabs.addEventListener('keydown', (e) => {
      const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!step) return;
      showTab((tab + step + TABS.length) % TABS.length);
      (tabs.children[tab] as HTMLElement).focus();
    });
    return [
      h('button', { type: 'button', class: 'link', click: () => select(null, null) }, '← 全部路線'),
      h('h2', { class: 'title' }, view.seg ? segmentLabel(view.seg) : line.name),
      ...(view.seg ? [sub] : []),
      tabs,
      ...bodies.map((b, i) => h('div', { role: 'tabpanel', id: `tabpanel-${i}`, 'aria-labelledby': `tab-${i}` }, ...b)),
    ]
  }

  return {
    render(view) {
      const key = view.line ? `${view.line}/${view.seg}` : `null/${view.modes}`;
      if (key !== drawn) {
        if (view.line !== drawn?.split('/')[0]) tab = 0;
        drawn = key;
        live = [];
        root.replaceChildren(...(view.line ? detail(view) : overview(view.modes)));
        if (view.line) showTab(tab);
        root.scrollTop = 0;
      }
      live.forEach((fn) => fn(view.year));
    },
  };
}
