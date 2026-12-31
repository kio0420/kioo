import { DOSSIER_FIELDS, type AtlasSegment, type Dossier, type Source, type Story } from './data';
import { h } from './dom';
import {
  dateLabel, EVENT_LABEL, eventLabel, eventsIn, LAST_YEAR, layerOf, lengthKm, LINE_GROUPS, LINES, nameAt, search, segmentLabel, statusLabel, stepView, type SearchHit, type View, type YearRow,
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
  B: '位置依大比例尺老地圖描繪，或取自今天的官方圖資但局部改線未查證',
  C: '位置有一部分是推估，地圖上畫虛線',
};
const TABS = ['路段', '政策與爭議', '來源'] as const;

export interface PanelData {
  segments: readonly AtlasSegment[];
  sources: ReadonlyMap<string, Source>;
  dossiers: ReadonlyMap<string, Dossier>;
  yearly: readonly YearRow[];
  stories: readonly Story[];
}

export interface PanelActions {
  select(line: string | null, seg: string | null): void;
  openStory(id: string, step: number): void;
  /** 目前畫面的完整網址（同時寫進網址列） */
  link(): string;
}

export interface Panel {
  /** 選取改變時重畫；只換年份時更新狀態文字，保留捲動位置。 */
  render(view: View): void;
  /** 換故事段落後，捲回頂端並聚焦段落標題。 */
  focusStep(): void;
}

export function createPanel(root: HTMLElement, data: PanelData, actions: PanelActions): Panel {
  const { select } = actions;
  let drawn: string | null = null;
  let tab = 0;
  let live: ((year: number) => void)[] = [];

  const chip = (s: AtlasSegment) => {
    const el = h('span', { class: 'status' });
    live.push((year) => {
      const now = status(s, year);
      el.dataset.status = now.status;
      el.textContent =
        statusLabel(s, now.status) +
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

  function eventItem(s: AtlasSegment, e: SegmentEvent) {
    return h('li', {},
      h('p', {}, h('strong', {}, `${dateLabel(e.date, e.precision)}　${eventLabel(s, e)}`), ' ', ...cites(e.source_ids)),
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

  const segRow = (s: AtlasSegment) =>
    h('li', {}, h('button', { type: 'button', class: 'row', click: () => select(s.line_id, s.id) }, h('span', {}, segmentLabel(s.id)), chip(s)));

  // 搜尋框只建立一次，離開總覽再回來也保留輸入
  const input = h('input', { type: 'search', autocomplete: 'off' });
  const found = h('p', { class: 'note', role: 'status' });
  const hits = h('ul', { class: 'rows' });
  const searchBox = h('div', { class: 'search' }, h('label', {}, '搜尋路線、路段、故事', input), found, hits);
  const browse = h('div', {});

  function hitRow(hit: SearchHit) {
    const seg = hit.kind === 'seg' ? data.segments.find((s) => s.id === hit.id)! : null;
    const note = seg ? `${LINES.find((l) => l.id === seg.line_id)!.name}路段` : hit.kind === 'line' ? '路線' : '主題故事';
    const click = () => (hit.kind === 'story' ? actions.openStory(hit.id, 0) : select(seg ? seg.line_id : hit.id, seg?.id ?? null));
    return h('li', {}, h('button', { type: 'button', class: 'row', click }, h('span', {}, hit.label), h('span', { class: 'status' }, note)));
  }
  function runSearch() {
    const all = search(input.value, data.segments, data.stories);
    const on = !!input.value.trim();
    browse.hidden = on;
    found.textContent = !on ? '' : !all.length ? '找不到符合的項目。' : all.length > 20 ? `找到 ${all.length} 筆，列出前 20 筆。` : `找到 ${all.length} 筆。`;
    hits.replaceChildren(...all.slice(0, 20).map(hitRow));
  }
  input.addEventListener('input', runSearch);

  function overview() {
    const heading = h('h2', {});
    const list = h('ul', { class: 'happened' });
    live.push((year) => {
      heading.textContent = `${year}年發生的事`;
      const found = eventsIn(data.segments, year);
      // 同一條線同類事件併成一列
      const groups = new Map<string, AtlasSegment[]>();
      for (const { segment, event } of found) {
        const key = `${segment.line_id}|${eventLabel(segment, event)}`;
        groups.set(key, [...(groups.get(key) ?? []), segment]);
      }
      list.replaceChildren(
        ...[...groups].map(([key, segs]) => {
          const [line, label] = key.split('|');
          return h('li', {}, h('strong', {}, `${LINES.find((l) => l.id === line)!.name}${label}`), '：',
            ...segs.flatMap((s, i) => [i ? '、' : '', segButton(s.id)]));
        }),
        ...(found.length ? [] : [h('li', {}, '這一年沒有收錄的事件。')]),
      );
    });
    browse.replaceChildren(
      h('h2', {}, '主題故事'),
      h('ul', { class: 'rows' }, ...data.stories.map((s) =>
        h('li', {}, h('button', { type: 'button', class: 'row story', click: () => actions.openStory(s.id, 0) },
          h('span', {}, s.title), h('span', { class: 'status' }, s.lead))))),
      heading, list,
      h('h2', {}, '路線'),
      ...LINE_GROUPS.flatMap((g) => [h('h3', {}, g.name), h('ul', { class: 'rows' }, ...g.lines.map((l) => {
        const own = data.segments.filter((s) => s.line_id === l.id);
        const info = h('span', { class: 'status' });
        live.push((year) => {
          const km = own.reduce((sum, s) => sum + (status(s, year).status === 'operating' ? lengthKm(s.coords) : 0), 0);
          const road = own[0] && layerOf(own[0]) === 'road';
          info.textContent = km ? `${road ? '通車' : '營運'}約 ${Math.round(km)} 公里` : `沒有${road ? '通車' : '營運'}路段`;
        });
        return h('li', {}, h('button', { type: 'button', class: 'row', click: () => select(l.id, null) }, h('span', {}, l.name), info));
      }))]),
      h('details', {}, h('summary', {}, '各年底里程'),
        h('table', {}, h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, '年'), h('th', { scope: 'col' }, '臺鐵與民營鐵路'), h('th', { scope: 'col' }, '糖鐵客運'), h('th', { scope: 'col' }, '高鐵'), h('th', { scope: 'col' }, '捷運與輕軌'), h('th', { scope: 'col' }, '軌道合計（約）'), h('th', { scope: 'col' }, '公路'))),
          h('tbody', {}, ...data.yearly.map((r) => h('tr', {}, h('td', {}, String(r.year)), ...[r.rail, r.sugar, r.hsr, r.metro, r.km, r.road].map((v) => h('td', {}, String(Math.round(v))))))))),
      h('details', {}, h('summary', {}, '收錄範圍與資料來源'),
        h('p', {}, `收錄 ${LAST_YEAR} 年以前通車的臺鐵、高鐵、捷運與輕軌，以及新店線。林業、鹽業鐵路還沒有資料；施工中的新路線不收。`),
        h('p', {}, '糖鐵只收載客的營業線，不收運甘蔗的專用線；試辦不久就停駛、或查不到線位的路線也沒有收。線位依1953年前後的老地圖描繪，誤差約數百公尺。停辦客運後，鐵軌可能仍運甘蔗。'),
        h('p', {}, '公路只收國道、快速公路、縱貫公路（台1線）、北橫、中橫、南橫、蘇花與南迴。編號以今天為準，舊編號寫在各路段的名稱裡。公路與軌道的里程分開計算。'),
        h('p', {}, '狀態以每年 12 月 31 日為準。里程由圖上線段量得，是約數；同一段路有兩條線經過時會各算一次。'),
        h('p', {}, '海岸線與地名是現代的，只供對照位置。海岸線、車站與現代路線：內政部國土測繪中心（政府資料開放授權條款第 1 版），現代輕軌與多數已拆除路線：© OpenStreetMap 貢獻者（ODbL），海岸線經 taiwan-atlas（MIT）整理。'),
        h('p', {}, '早期路線與部分已拆除路線依中央研究院人社中心 GIS 專題中心的老地圖描繪（CC BY-NC，姓名標示、非商業）。地圖程式：MapLibre GL JS（BSD-3-Clause）。')),
    );
    return [searchBox, browse];
  }

  function segmentTab(s: AtlasSegment) {
    return [
      h('p', {}, chip(s), `　約 ${lengthKm(s.coords).toFixed(1)} 公里`),
      h('h3', {}, '經過'),
      h('ol', { class: 'events' }, ...orderedEvents(s.events).concat(s.events.filter((e) => e.date === null)).map((e) => eventItem(s, e))),
      h('h3', {}, '位置可信度'),
      h('p', {}, `${s.geometry_grade} 級：${GRADE[s.geometry_grade]}。`),
      h('p', { class: 'note' }, ...linked(s.geometry_basis)),
      h('p', {}, h('button', { type: 'button', class: 'link', click: () => select(s.line_id, null) }, '看這條線的所有路段')),
    ];
  }

  function dossierTab(d: Dossier | undefined) {
    if (!d) return [h('p', {}, '這條線還沒有政策檔案。')];
    return [
      h('h3', {}, d.title),
      ...DOSSIER_FIELDS.flatMap((f) => [
        h('h4', {}, FIELD_LABEL[f]),
        d[f].length
          ? h('ul', { class: 'statements' }, ...d[f].map((x) =>
              h('li', {}, x.text, x.attributed_to ? `（${x.attributed_to}）` : '', ' ', ...cites(x.source_ids))))
          : h('p', {}, '查無資料。'),
      ]),
    ];
  }

  function sourceTab(own: readonly AtlasSegment[], d: Dossier | undefined) {
    // 收集這個面板引用到的所有來源（含附註文字裡提到的）
    const used = new Set(JSON.stringify([own.map(({ coords: _, ...rest }) => rest), d]).match(/S\d{4}/g));
    return [sourceList(used as Set<string>)];
  }

  function sourceList(ids: Iterable<string>) {
    return h('ul', { class: 'sources' }, ...[...ids].sort().flatMap((id) => {
      const s = data.sources.get(id);
      if (!s) return [];
      return [h('li', { 'data-source': id, tabindex: '-1' },
        h('p', {}, `[${id}] `, s.url ? h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer' }, s.title) : s.title),
        h('p', { class: 'note' }, [s.publisher, s.published, `查閱 ${s.accessed}`].filter(Boolean).join('，')),
        s.locator && h('p', { class: 'note' }, `原文位置：${s.locator}`))];
    }));
  }

  function storyView(story: Story, index: number) {
    const step = story.steps[index]!;
    const total = story.steps.length;
    const move = (text: string, to: number) =>
      h('button', { type: 'button', class: 'action', disabled: to < 0 || to >= total, click: () => actions.openStory(story.id, to) }, text);
    const copied = h('p', { role: 'status' });
    const copy = async () => {
      const url = actions.link();
      copied.textContent = '';
      try {
        await navigator.clipboard.writeText(url);
        copied.textContent = '已複製連結。';
      } catch {
        copied.textContent = '無法自動複製，請從瀏覽器的網址列複製連結。';
      }
    };
    return [
      h('button', { type: 'button', class: 'link back', click: () => select(null, null) }, '← 全部路線'),
      h('h2', { class: 'title' }, story.title),
      h('p', {}, story.lead),
      h('p', { class: 'note' }, `第 ${index + 1} 段，共 ${total} 段`),
      h('h3', { class: 'step', tabindex: '-1' }, `${step.year}年　${step.heading}`),
      ...step.paragraphs.map((p) => h('p', { class: 'para' }, p.text, ' ', ...cites(p.source_ids))),
      h('p', {}, h('button', {
        type: 'button',
        class: 'link back',
        click: () => {
          const to = stepView(step, data.segments);
          select(to.line, to.seg);
        },
      }, '看這條路線的檔案')),
      h('div', { class: 'pager' }, move('上一段', index - 1), move('下一段', index + 1)),
      h('h3', {}, '所有段落'),
      h('ol', { class: 'rows' }, ...story.steps.map((s, i) =>
        h('li', {}, h('button', { type: 'button', class: 'row', ...(i === index ? { 'aria-current': 'step' } : {}), click: () => actions.openStory(story.id, i) },
          h('span', {}, `${i + 1}. ${s.heading}`), h('span', { class: 'status' }, `${s.year}年`))))),
      h('h3', {}, '本故事的來源'),
      sourceList(new Set(story.steps.flatMap((s) => s.paragraphs.flatMap((p) => p.source_ids)))),
      h('p', {}, h('button', { type: 'button', class: 'action', click: copy }, '複製這一段的連結')),
      copied,
    ];
  }

  function detail(view: View) {
    const line = LINES.find((l) => l.id === view.line)!;
    const own = data.segments.filter((s) => (view.seg ? s.id === view.seg : s.line_id === view.line));
    const dossier = data.dossiers.get(own[0]!.dossier_id ?? '');
    const sub = h('p', { class: 'note' });
    if (view.seg) live.push((year) => (sub.textContent = line.name + (status(own[0]!, year).status === 'not_yet' ? '' : `　當年名稱：${nameAt(own[0]!, year)}`)));
    const bodies = [
      view.seg ? segmentTab(own[0]!) : [h('ul', { class: 'rows' }, ...own.map(segRow))],
      dossierTab(dossier),
      sourceTab(own, dossier),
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
      const story = data.stories.find((s) => s.id === view.story);
      const key = story ? `story:${story.id}/${view.step}` : `${view.line}/${view.seg}`;
      if (key !== drawn) {
        if (view.line !== drawn?.split('/')[0]) tab = 0;
        drawn = key;
        live = [];
        root.replaceChildren(...(story ? storyView(story, view.step) : view.line ? detail(view) : overview()));
        if (!story && view.line) showTab(tab);
        root.scrollTop = 0;
      }
      live.forEach((fn) => fn(view.year));
    },
    focusStep() {
      root.querySelector<HTMLElement>('.step')?.focus({ preventScroll: true });
      root.scrollTop = 0;
    },
  };
}
