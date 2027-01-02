// M3：可玩網頁。玩家選一個勢力，另外兩方由電腦對手下（ai/bot.ts）。
// 所有規則都在 core/；這裡只負責畫面、把玩家的選擇變成引擎的行動，以及存檔。
import { Bot, predictResponse } from '../../ai/bot.ts';
import type { Goals } from '../../ai/utility.ts';
import { debtServiceRatio, gradeOf, influence, mainCreditor, npcTerms } from '../../core/finance.ts';
import { buildCost, Game } from '../../core/game.ts';
import { segmentCap, segmentIncome, throughFlows } from '../../core/network.ts';
import { NPC_LENDS_TO } from '../../core/rules.ts';
import type { Action, Collateral, Faction, Gauge, Npc, Proposal, Response, Right, Scenario, Term, ZoneRight } from '../../core/types.ts';
import { FACTIONS } from '../../core/types.ts';
import { byId, clear, h } from './dom.ts';
import { drawMap, legend } from './map.ts';
import { COLLATERAL_NAME, FACTION_NAME, GAUGE_NAME, partyName, RIGHT_NAME, TERM_NAME, TERRAIN_NAME, turnLabel, ZONE_NAME } from './names.ts';
import { articles, type NewsFile } from './news.ts';
import { loadSave, makeSave, type SaveData } from './save.ts';
import { ledgerFor, repaymentSchedule } from './schedule.ts';

export interface Content {
  scenarios: Record<string, Scenario>;
  goals: Record<string, Goals>;
  news: NewsFile;
  encyclopedia: Encyclopedia;
  sources: Record<string, { title: string; url: string; notes?: string }>;
  tutorial: Tutorial;
}

export interface EncyclopediaEntry { id: string; title: string; aliases: string[]; kind: 'history' | 'game'; nodes: string[]; edges: string[]; body: string[]; game: string; sources: { source_id: string; claim_ids?: string[] }[] }
export interface Encyclopedia { note: string; entries: EncyclopediaEntry[] }
export interface TutorialStep { id: string; text: string; done: { kind: string; edge?: string; tab?: string; lender?: string; action?: string } }
export interface Tutorial { note: string; player: Faction; steps: TutorialStep[] }

type Tab = 'act' | 'ledger' | 'loan' | 'news' | 'wiki' | 'log';
const SAVE_KEY = 'rails-of-empire-save-v1';
const NPCS: Npc[] = ['britain', 'france', 'germany', 'usa'];
const GAUGES: Gauge[] = [1524, 1435, 1067];
const DEPTH_NAME = ['簡單', '普通', '困難'];

export class App {
  private c: Content;
  private g: Game | null = null;
  private player: Faction = 'russia';
  private depth: 0 | 1 | 2 = 1;
  private tutorial = false;
  private bots: Partial<Record<Faction, Bot>> = {};
  private tab: Tab = 'act';
  private edge: string | null = null;
  private node: string | null = null;
  private busy = false;
  private message = '';
  private lastNewsTurn = 0;
  private tabsSeen = new Set<Tab>();
  private wikiEntry: string | null = null;
  private wikiQuery = '';

  constructor(c: Content) { this.c = c; }

  // ---------- 開始、存檔 ----------

  start(): void {
    const raw = localStorage.getItem(SAVE_KEY);
    let saved: SaveData | null = null;
    try { saved = raw === null ? null : JSON.parse(raw) as SaveData; } catch { saved = null; }
    this.showStart(saved);
  }

  private showStart(saved: SaveData | null): void {
    const root = byId('app');
    clear(root);
    const faction = h('select', { id: 'pick-faction' }, ...FACTIONS.map((f) => h('option', { value: f, selected: f === 'russia' }, FACTION_NAME[f])));
    const depth = h('select', { id: 'pick-depth' }, ...[0, 1, 2].map((d) => h('option', { value: d, selected: d === 1 }, `${DEPTH_NAME[d]}（往前推演 ${d} 回合）`)));
    root.append(h('section', { class: 'start card', 'aria-labelledby': 'start-h' },
      h('h2', { id: 'start-h' }, '開始'),
      h('p', {}, '1896 至 1914 年的滿洲。你經營鐵路、借錢、爭取路權；另外兩方由電腦對手下。電腦看到的和你一樣，看不到你的國庫與祕密協議，難度只調它往前想幾回合。'),
      saved === null ? null : h('p', {}, h('button', { class: 'primary', onclick: () => this.resume(saved) }, `繼續上次的遊戲（${FACTION_NAME[saved.player]}，${saved.tutorial ? '教學' : '滿洲戰區'}）`)),
      h('div', { class: 'row' },
        h('button', { class: saved === null ? 'primary' : '', onclick: () => this.newGame('tutorial', this.c.tutorial.player, 1, true) }, '教學：俄國，6 回合'),
      ),
      h('fieldset', {}, h('legend', {}, '滿洲戰區（37 回合）'),
        h('label', {}, '你扮演 ', faction), ' ',
        h('label', {}, '電腦難度 ', depth), ' ',
        h('button', { onclick: () => this.newGame('manchuria', (byId<HTMLSelectElement>('pick-faction').value as Faction), Number(byId<HTMLSelectElement>('pick-depth').value) as 0 | 1 | 2, false) }, '開始新遊戲')),
      h('p', { class: 'note' }, '遊戲數值都是設計值，不是史實統計。百科把史實與遊戲設計分開標示，史實都附來源。'),
    ));
  }

  private newGame(scenario: string, player: Faction, depth: 0 | 1 | 2, tutorial: boolean): void {
    const seed = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000 + 1;
    this.setup(new Game(this.c.scenarios[scenario], seed), player, depth, tutorial);
    void this.run();
  }

  private resume(data: SaveData): void {
    try {
      const g = loadSave(this.c.scenarios[data.scenario], data);
      this.setup(g, data.player, data.depth, data.tutorial);
      void this.run();
    } catch (e) {
      this.message = `讀檔失敗：${e instanceof Error ? e.message : String(e)}`;
      localStorage.removeItem(SAVE_KEY);
      this.showStart(null);
    }
  }

  private setup(g: Game, player: Faction, depth: 0 | 1 | 2, tutorial: boolean): void {
    this.g = g;
    this.player = player;
    this.depth = depth;
    this.tutorial = tutorial;
    const goals = this.c.goals[g.scenario.id];
    this.bots = {};
    FACTIONS.forEach((f, i) => { if (f !== player) this.bots[f] = new Bot(f, goals, { depth, seed: g.state.seed * 7 + i }); });
    this.edge = null;
    this.node = null;
    this.tab = 'act';
    this.lastNewsTurn = g.state.turn - 1;
    this.layout();
  }

  private save(): void {
    if (this.g === null) return;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(makeSave(this.g, this.player, this.depth, this.tutorial))); } catch { /* 存不下就算了 */ }
  }

  // ---------- 流程 ----------

  /** 推進遊戲：電腦的回合自動下，輪到玩家或要玩家回應時停下來。 */
  private async run(): Promise<void> {
    const g = this.g;
    if (g === null || this.busy) return;
    this.busy = true;
    this.render();
    try {
      for (let guard = 0; guard < 500; guard++) {
        const st = g.state;
        if (st.phase === 'ended') break;
        if (st.phase === 'start') {
          g.beginTurn();
          if (st.flags.reformChoice) {
            if (this.player === 'qing') { this.save(); this.busy = false; this.render(); return; }
            g.reform((this.bots.qing as Bot).chooseReform(g));
          }
          continue;
        }
        const p = g.pendingFor();
        if (p !== null) {
          if (p === this.player) break;
          const r = (this.bots[p] as Bot).chooseResponse(g);
          try { g.respond(p, r); } catch { try { g.respond(p, { kind: 'reject' }); } catch { g.respond(p, { kind: 'backDown' }); } }
          continue;
        }
        const f = g.whoseMove();
        if (f === null) {
          const ended = st.turn;
          g.endTurn();
          this.lastNewsTurn = ended;
          if (articles(g, this.c.news, ended).length > 0 && this.tab !== 'news') this.message = `${turnLabel(ended)}的報紙出刊了，在「報紙」。`;
          continue;
        }
        if (f === this.player) break;
        this.busy = true;
        byId('thinking').textContent = `${FACTION_NAME[f]}思考中……`;
        await new Promise((r) => setTimeout(r, 0));
        const a = (this.bots[f] as Bot).chooseAction(g);
        try { g.act(f, a); } catch { g.act(f, { kind: 'pass' }); }
      }
    } finally {
      this.busy = false;
      this.save();
      this.render();
    }
  }

  /** 玩家的行動：不合法就顯示引擎的理由，什麼都不會改變。 */
  private act(a: Action): void {
    const g = this.g;
    if (g === null || this.busy) return;
    try {
      g.act(this.player, a);
      this.message = '';
    } catch (e) {
      this.message = `不能這樣做：${e instanceof Error ? e.message : String(e)}`;
      this.render();
      return;
    }
    void this.run();
  }

  private respond(r: Response): void {
    const g = this.g;
    if (g === null) return;
    try { g.respond(this.player, r); this.message = ''; } catch (e) { this.message = `不能這樣回應：${e instanceof Error ? e.message : String(e)}`; this.render(); return; }
    void this.run();
  }

  private reform(adopt: boolean): void {
    if (this.g === null) return;
    this.g.reform(adopt);
    void this.run();
  }

  // ---------- 畫面 ----------

  private layout(): void {
    const root = byId('app');
    clear(root);
    const tabs: [Tab, string][] = [['act', '行動'], ['ledger', '帳本'], ['loan', '借款'], ['news', '報紙'], ['wiki', '百科'], ['log', '紀錄']];
    root.append(
      h('div', { id: 'status', class: 'status', 'aria-live': 'polite' }),
      h('div', { id: 'tutorial-box' }),
      h('div', { class: 'board' },
        h('section', { class: 'card map-card', 'aria-labelledby': 'map-h' }, h('h2', { id: 'map-h' }, '地圖'), h('div', { id: 'map' }), h('details', {}, h('summary', {}, '圖例'), legend())),
        h('section', { class: 'card side', 'aria-label': '操作' },
          h('div', { class: 'tabs', role: 'tablist' }, ...tabs.map(([id, name]) => h('button', { role: 'tab', id: `tab-${id}`, 'aria-controls': 'panel', onclick: () => { this.tab = id; this.tabsSeen.add(id); this.render(); } }, name))),
          h('p', { id: 'thinking', class: 'thinking', 'aria-live': 'polite' }),
          h('p', { id: 'message', class: 'message', role: 'status' }),
          h('div', { id: 'panel', role: 'tabpanel' })),
      ),
      h('div', { id: 'modal' }),
    );
  }

  private render(): void {
    const g = this.g;
    if (g === null) return;
    const st = g.state;
    byId('thinking').textContent = this.busy ? '電腦思考中……' : '';
    byId('message').textContent = this.message;
    for (const t of ['act', 'ledger', 'loan', 'news', 'wiki', 'log'] as Tab[]) byId(`tab-${t}`).setAttribute('aria-selected', String(this.tab === t));
    this.renderStatus();
    this.renderTutorial();
    const map = byId('map');
    clear(map);
    map.append(drawMap(g, { selectedEdge: this.edge, selectedNode: this.node, player: this.player, onEdge: (id) => { this.edge = id; this.node = null; this.tab = 'act'; this.render(); }, onNode: (id) => { this.node = id; this.edge = null; this.tab = 'act'; this.render(); } }));
    const panel = byId('panel');
    clear(panel);
    if (this.tab === 'act') panel.append(st.phase === 'ended' ? this.endPanel() : this.actPanel());
    else if (this.tab === 'ledger') panel.append(this.ledgerPanel());
    else if (this.tab === 'loan') panel.append(this.loanPanel());
    else if (this.tab === 'news') panel.append(this.newsPanel(this.lastNewsTurn));
    else if (this.tab === 'wiki') panel.append(this.wikiPanel());
    else panel.append(this.logPanel());
    this.renderModal();
  }

  private renderStatus(): void {
    const g = this.g as Game;
    const st = g.state;
    const el = byId('status');
    clear(el);
    const who = g.whoseMove();
    el.append(h('p', { class: 'when' },
      st.phase === 'ended' ? '遊戲結束' : `第 ${st.turn} 回合　${turnLabel(st.turn)}`,
      st.phase === 'actions' && who !== null ? `　輪到${FACTION_NAME[who]}${who === this.player ? `（你，剩 ${st.actionsLeft[who]} 個行動）` : ''}` : '',
      '　', h('button', { class: 'small', onclick: () => { if (!this.busy && confirm('回到開始畫面？這局已存檔，可以從開始畫面繼續。')) { this.save(); this.g = null; this.start(); } } }, '開始畫面')));
    const row = h('div', { class: 'factions' });
    for (const f of FACTIONS) {
      const fs = st.factions[f];
      const sc = g.score(f);
      const mine = f === this.player;
      row.append(h('div', { class: `fcard ${mine ? 'mine' : ''}` },
        h('strong', {}, FACTION_NAME[f], mine ? '（你）' : `（電腦，${DEPTH_NAME[this.depth]}）`),
        h('span', { title: `主目標 ${sc.main} × 財政 ${sc.finance}% × ${f === 'qing' ? '民怨' : '穩定'} ${sc.stability}% ÷ 10,000（§11.2）` }, `分數 ${sc.total}`),
        mine ? h('span', { title: '國庫只有自己看得到（§6.7）' }, `國庫 ${fs.treasury}`) : h('span', { title: '別國的國庫看不到' }, '國庫 ？'),
        f === 'qing' ? h('span', {}, `主權 ${fs.sov}　民怨 ${fs.unrest}`) : h('span', {}, `穩定 ${fs.stab}　海軍 ${fs.navy}`),
        h('span', {}, `信譽 ${fs.cred}`),
        fs.failed ? h('span', { class: 'bad' }, '已失敗') : null));
    }
    el.append(row);
    if (st.war !== null && st.war.active) {
      const w = st.war;
      el.append(h('p', { class: 'war' }, `戰爭：${FACTION_NAME[w.attacker]}對${FACTION_NAME[w.defender]}，目標 ${g.defs.nodes[w.target].name}，第 ${w.turns + 1} 回合；占優度 ${FACTION_NAME[w.attacker]} ${w.adv[w.attacker]}、${FACTION_NAME[w.defender]} ${w.adv[w.defender]}`));
    }
  }

  private renderTutorial(): void {
    const box = byId('tutorial-box');
    clear(box);
    if (!this.tutorial || this.g === null) return;
    const steps = this.c.tutorial.steps;
    const done = steps.filter((s) => this.stepDone(s));
    const next = steps.find((s) => !this.stepDone(s));
    box.append(h('aside', { class: 'card tutorial', 'aria-label': '教學' },
      h('strong', {}, `教學 ${done.length}/${steps.length}`), ' ',
      next === undefined ? '全部完成了。' : next.text));
  }

  private stepDone(step: TutorialStep): boolean {
    const g = this.g as Game;
    const st = g.state;
    const d = step.done;
    switch (d.kind) {
      case 'selected': return this.edge === d.edge || (d.edge !== undefined && st.segments[d.edge].concession !== null);
      case 'concession': return st.concessions.some((c) => c.holder === this.player && c.edges.includes(d.edge ?? ''));
      case 'work': return st.segments[d.edge ?? '']?.built === true || st.works.some((w) => w.target === d.edge && w.who === this.player);
      case 'tab': return this.tabsSeen.has(d.tab as Tab);
      case 'loan': return st.loans.some((l) => l.debtor === this.player && l.creditors.some((c) => c.party === d.lender));
      case 'action': return st.actions.some((a) => a.faction === this.player && a.kind === d.action);
      case 'ended': return st.phase === 'ended';
      default: return false;
    }
  }

  // ---------- 行動面板 ----------

  private actPanel(): HTMLElement {
    const g = this.g as Game;
    const st = g.state;
    const box = h('div', {});
    const myTurn = !this.busy && st.phase === 'actions' && g.whoseMove() === this.player && g.pendingFor() === null;
    if (!myTurn) box.append(h('p', { class: 'note' }, this.busy ? '請稍等。' : '現在不是你的行動。'));
    if (this.edge !== null) box.append(this.edgePanel(this.edge, myTurn));
    else if (this.node !== null) box.append(this.nodePanel(this.node, myTurn));
    else box.append(h('p', { class: 'note' }, '點地圖上的路段或節點，看資料與能做的事。'));
    box.append(this.generalActions(myTurn));
    return box;
  }

  private btn(label: string, a: Action, enabled: boolean, title?: string): HTMLButtonElement {
    return h('button', { onclick: () => this.act(a), disabled: !enabled, title }, label);
  }

  private edgePanel(id: string, my: boolean): HTMLElement {
    const g = this.g as Game;
    const st = g.state;
    const def = g.defs.edges[id];
    const seg = st.segments[id];
    const name = `${g.defs.nodes[def.a].name}—${g.defs.nodes[def.b].name}`;
    const conc = seg.concession === null ? undefined : st.concessions.find((c) => c.active && c.id === seg.concession);
    const work = st.works.find((w) => w.target === id && !w.done);
    const { cost, dur } = buildCost(g.defs, id);
    const through = throughFlows(g.defs, st);
    const inc = seg.built ? segmentIncome(g.defs, st, id, through) : null;
    const rows: [string, string, string?][] = [
      ['里程', def.km === undefined || def.km === null ? '—' : `${def.km} 公里（${def.kmBasis === 'sourced' ? '有來源' : def.kmBasis === 'estimate' ? '直線估計' : '遊戲假設'}）`],
      ['長度級、地形', `${def.len}、${TERRAIN_NAME[def.terrain]}`],
      ['主權者', partyName(def.sovereign)],
      ['經營者', seg.owner === null ? '—' : FACTION_NAME[seg.owner]],
      ['狀態', seg.built ? `已通車，${seg.gauge === null ? '' : GAUGE_NAME[seg.gauge]}${seg.dual ? '＋雙軌距' : ''}，${seg.tracks === 2 ? '雙軌' : '單軌'}，狀況 ${seg.cond}` : work !== undefined ? `施工中（${FACTION_NAME[work.who]}，還要 ${work.left} 回合）` : '未建'],
      ['路權', conc === undefined ? '無' : `${FACTION_NAME[conc.holder]}，${TERM_NAME[conc.term]}，附屬地 ${conc.zone.map((z) => ZONE_NAME[z]).join('、') || '無'}，${conc.redeemFrom === null ? '不可贖回' : `第 ${conc.redeemFrom} 回合起可贖回`}`],
      ['建設成本', `${cost} 金、工期 ${dur} 回合（清朝自辦 × 1.5、工期 +1）`, '§4.1：長度級 × 地形單價'],
    ];
    if (inc !== null) {
      rows.push(['運力', String(segmentCap(seg, def)), '§3.1：12 × 軌道係數 × 狀況 × 地形係數 ÷ 1,000,000'],
        ['本回合收入', `${inc.income} 金（貨流 ${inc.flow}，其中過境 ${inc.through}；換裝扣減 ${inc.deduction}；毛運量 ${inc.gross}）`, '§3.3：毛運量 × 3 ＋ 直通加成 ＋ 附屬地收入'],
        ['維護費', `${inc.upkeep} 金`]);
    }
    const box = h('div', { class: 'detail' }, h('h3', {}, name), h('dl', {}, ...rows.flatMap(([k, v, t]) => [h('dt', {}, k), h('dd', { title: t }, v)])));
    const gaugeSel = h('select', { 'aria-label': '軌距' }, ...GAUGES.map((x) => h('option', { value: x, selected: x === (this.player === 'russia' ? 1524 : 1435) }, GAUGE_NAME[x])));
    const gauge = (): Gauge => Number(gaugeSel.value) as Gauge;
    const acts = h('div', { class: 'actions' });
    if (!seg.built && work === undefined) {
      acts.append(h('label', {}, gaugeSel), h('button', { disabled: !my, onclick: () => this.act({ kind: 'build', edge: id, gauge: gauge() }) }, '新建'));
      if (this.player === 'qing') acts.append(h('button', { disabled: !my, onclick: () => this.act({ kind: 'queue', edge: id, gauge: gauge() }), title: 'G1：前一項自辦完工後立刻開工' }, '排程'));
    }
    if (seg.built && seg.owner === this.player) {
      acts.append(this.btn('維修（狀況 +30）', { kind: 'maintain', edge: id }, my), this.btn('修復', { kind: 'restore', edge: id }, my && seg.cond < 30));
      const other = GAUGES.filter((x) => x !== seg.gauge);
      for (const x of other) acts.append(this.btn(`改軌為 ${GAUGE_NAME[x]}`, { kind: 'regauge', edge: id, gauge: x }, my));
      acts.append(this.btn('鋪雙軌距', { kind: 'dual', edge: id }, my && !seg.dual), this.btn('加鋪第二軌', { kind: 'track2', edge: id }, my && seg.tracks === 1));
    }
    box.append(acts);
    if (this.player !== 'qing' && def.sovereign === 'qing' && seg.owner !== this.player && conc === undefined) box.append(this.concessionForm(id, my));
    if (this.player === 'qing' && conc !== undefined) {
      box.append(h('div', { class: 'actions' },
        this.btn('贖回', { kind: 'redeem', concession: conc.id }, my && conc.redeemFrom !== null && st.turn >= conc.redeemFrom, '§5.6：付累計建設成本'),
        this.btn('交涉收回', { kind: 'reclaim', concession: conc.id }, my, '§5.6：經營者同意時付累計建設成本 × 1.2')));
    }
    const wl = this.wikiLinks({ edge: id });
    if (wl !== null) box.append(wl);
    return box;
  }

  private concessionForm(id: string, my: boolean): HTMLElement {
    const g = this.g as Game;
    const st = g.state;
    const candidates = g.scenario.edges.filter((e) => e.sovereign === 'qing' && e.id !== id && (e.a === g.defs.edges[id].a || e.a === g.defs.edges[id].b || e.b === g.defs.edges[id].a || e.b === g.defs.edges[id].b));
    const extra = candidates.map((e) => h('label', {}, h('input', { type: 'checkbox', value: e.id }), ` ${g.defs.nodes[e.a].name}—${g.defs.nodes[e.b].name}`));
    const zones = (['police', 'tax', 'mine'] as ZoneRight[]).map((z) => h('label', {}, h('input', { type: 'checkbox', value: z, checked: z === 'police' }), ` ${ZONE_NAME[z]}`));
    const term = h('select', { 'aria-label': '年限' }, ...(['short', 'long', 'lease'] as Term[]).map((t) => h('option', { value: t, selected: t === 'long' }, TERM_NAME[t])));
    const redeem = h('select', { 'aria-label': '贖回' }, h('option', { value: '' }, '無贖回條款'), ...[12, 24, 36, 48].map((k) => h('option', { value: st.turn + k }, `第 ${st.turn + k} 回合起可贖回`)));
    const cash = h('input', { type: 'number', min: 0, step: 10, value: 0, 'aria-label': '報酬（金）' });
    const secret = h('input', { type: 'checkbox' });
    const predict = h('p', { class: 'predict', 'aria-live': 'polite' });
    const build = (): Action => ({
      kind: 'concession', to: 'qing', edges: [id, ...extra.map((l) => l.querySelector('input') as HTMLInputElement).filter((x) => x.checked).map((x) => x.value)],
      zone: zones.map((l) => l.querySelector('input') as HTMLInputElement).filter((x) => x.checked).map((x) => x.value as ZoneRight),
      term: term.value as Term, redeemFrom: redeem.value === '' ? null : Number(redeem.value), cash: Math.max(0, Math.trunc(Number(cash.value) || 0)), secret: secret.checked,
    });
    const update = (): void => {
      const a = build() as Extract<Action, { kind: 'concession' }>;
      const r = predictResponse(g, this.player, a, this.c.goals[g.scenario.id]);
      predict.textContent = r.error !== null ? `現在不能提：${r.error}` : `清朝可能會${r.response === 'accept' ? '接受' : r.response === 'counter' ? '還價' : '拒絕'}（電腦的估計，只看公開資訊）。`;
    };
    const form = h('fieldset', { class: 'form', onchange: update, oninput: update },
      h('legend', {}, '要求路權（§5）'),
      extra.length > 0 ? h('div', {}, '一起要的相鄰路段：', ...extra) : null,
      h('div', {}, '附屬地權利：', ...zones),
      h('div', {}, h('label', {}, '年限 ', term), ' ', h('label', {}, redeem)),
      h('div', {}, h('label', {}, '報酬 ', cash, ' 金'), ' ', h('label', {}, secret, ' 祕密提出')),
      predict,
      h('button', { disabled: !my, onclick: () => this.act(build()) }, '要求路權'));
    if (my) queueMicrotask(update);
    return form;
  }

  private nodePanel(id: string, my: boolean): HTMLElement {
    const g = this.g as Game;
    const st = g.state;
    const def = g.defs.nodes[id];
    const ns = st.nodes[id];
    const fs = st.factions[this.player];
    const box = h('div', { class: 'detail' }, h('h3', {}, def.name),
      h('dl', {},
        h('dt', {}, '產值'), h('dd', {}, String(def.prod)),
        h('dt', {}, '類型'), h('dd', {}, def.kinds.map((k) => ({ city: '城市', port: '港口', border: '邊境', mine: '礦區' })[k]).join('、')),
        h('dt', {}, '主權者、行政者'), h('dd', {}, `${partyName(def.sovereign)}、${partyName(ns.admin)}`),
        h('dt', {}, '換裝站'), h('dd', {}, `${ns.station} 級`),
        def.kinds.includes('port') ? h('dt', {}, '港口能力') : null, def.kinds.includes('port') ? h('dd', {}, `${g.portCap(id)}${def.frozenH1 ? '（上半年封凍減半）' : ''}`) : null,
        h('dt', {}, '兵力'), h('dd', {}, FACTIONS.map((f) => `${FACTION_NAME[f]} ${st.factions[f].troops[id] ?? 0}`).join('、'))));
    const acts = h('div', { class: 'actions' });
    acts.append(this.btn('擴建換裝站（20 金）', { kind: 'station', node: id }, my));
    if (def.kinds.includes('port')) acts.append(this.btn('築港（60 金）', { kind: 'port', node: id }, my && ns.admin === this.player));
    if (st.flags.lease !== null && st.flags.lease.faction === this.player && st.flags.lease.nodes.includes(id)) acts.append(this.btn('租借', { kind: 'lease', node: id, cash: 0 }, my));
    box.append(acts);
    // 移防
    const dest = h('select', { 'aria-label': '目的地' }, ...g.scenario.nodes.filter((n) => n.id !== id).map((n) => h('option', { value: n.id }, n.name)));
    const n = h('select', { 'aria-label': '師數' }, ...[1, 2, 3].map((k) => h('option', { value: k }, `${k} 師`)));
    const here = fs.troops[id] ?? 0;
    if (here > 0) box.append(h('div', { class: 'actions' }, '把這裡的部隊移到 ', dest, ' ', n, ' ', h('button', { disabled: !my, onclick: () => this.act({ kind: 'move', from: id, to: dest.value, n: Number(n.value) }) }, '移防')));
    if (this.player !== 'qing' && fs.reserve > 0) {
      const n2 = h('select', { 'aria-label': '師數' }, ...[1, 2, 3].map((k) => h('option', { value: k }, `${k} 師`)));
      box.append(h('div', { class: 'actions' }, `從後備（${fs.reserve} 師）運到這裡 `, n2, ' ', h('button', { disabled: !my, onclick: () => this.act({ kind: 'move', from: 'reserve', to: id, n: Number(n2.value) }) }, '運兵'), h('span', { class: 'note' }, '俄國只能經滿洲里，日本經安東或港口（§8.2）')));
    }
    if (this.player !== 'qing' && (st.war === null || !st.war.active)) {
      const def2 = h('select', { 'aria-label': '對誰宣戰' }, ...FACTIONS.filter((f) => f !== this.player).map((f) => h('option', { value: f }, FACTION_NAME[f])));
      box.append(h('div', { class: 'actions' }, '以這裡為目標，對 ', def2, ' ', h('button', { class: 'danger', disabled: !my, onclick: () => { if (confirm(`確定要以${def.name}為目標宣戰嗎？信譽 −5，交戰期間每回合穩定下降。`)) this.act({ kind: 'declareWar', defender: def2.value as Faction, target: id }); } }, '宣戰')));
    }
    const wl = this.wikiLinks({ node: id });
    if (wl !== null) box.append(wl);
    return box;
  }

  private generalActions(my: boolean): HTMLElement {
    const g = this.g as Game;
    const st = g.state;
    const f = this.player;
    const fs = st.factions[f];
    const box = h('div', { class: 'general' }, h('h3', {}, '其他行動'));
    const row = h('div', { class: 'actions' });
    row.append(this.btn('放棄一個行動', { kind: 'pass' }, my));
    if (f !== 'qing') row.append(this.btn('擴軍（30 金）', { kind: 'expand' }, my), this.btn(`建艦（${f === 'russia' ? 90 : 60} 金）`, { kind: 'navy' }, my));
    if (f === 'russia') row.append(this.btn(`西伯利亞幹線擴充（100 金，現在 ${st.siberia}）`, { kind: 'siberia' }, my));
    if (f === 'japan') row.append(this.btn(`朝鮮鐵路（80 金，現在 ${st.korea}）`, { kind: 'korea' }, my), this.btn(`對英遊說（${fs.lobby}/4）`, { kind: 'lobby' }, my), this.btn(`造船（50 金，船腹 ${fs.ship}）`, { kind: 'ship' }, my), this.btn('門戶開放聲明', { kind: 'openDoor' }, my && !st.openDoor));
    if (f === 'qing') {
      row.append(this.btn('加稅（民怨 +5）', { kind: 'taxUp' }, my), this.btn('減稅（民怨 −5）', { kind: 'taxDown' }, my), this.btn('內債（+30 金，民怨 +3）', { kind: 'internalDebt' }, my), this.btn('擴軍（30 金）', { kind: 'expand' }, my), this.btn('門戶開放聲明', { kind: 'openDoor' }, my && !st.openDoor));
      for (const npc of ['britain', 'germany', 'usa'] as Npc[]) row.append(this.btn(`引入${partyName(npc)}`, { kind: 'inviteNpc', npc }, my));
      for (const w of st.works) if (!w.done && w.who !== 'qing' && g.defs.edges[w.target]?.sovereign === 'qing') row.append(this.btn(`地方阻撓 ${g.defs.nodes[g.defs.edges[w.target].a].name}—${g.defs.nodes[g.defs.edges[w.target].b].name}`, { kind: 'obstruct', work: w.id }, my && w.obstructed < 2));
      st.offers.forEach((o, i) => { if (o.debtor === 'qing') row.append(this.btn(`接受${partyName(o.lender)}的事件借款 ${o.P} 金（評等 ${o.grade}）`, { kind: 'acceptOffer', index: i }, my)); });
    }
    if (st.flags.rejected[f] !== undefined) row.append(h('button', { class: 'danger', disabled: !my, onclick: () => { if (confirm('發出最後通牒？清朝拒絕時你要選宣戰或退讓（退讓：信譽 −5、穩定 −3）。')) this.act({ kind: 'ultimatum' }); } }, '最後通牒'));
    for (const a of st.actions) if (a.turn >= st.turn - 1 && a.faction !== f && !a.protested && ['concession', 'ultimatum', 'lease', 'declareWar'].includes(a.kind)) row.append(this.btn(`抗議${FACTION_NAME[a.faction]}的${({ concession: '路權要求', ultimatum: '最後通牒', lease: '租借要求', declareWar: '宣戰' } as Record<string, string>)[a.kind]}`, { kind: 'protest', target: a.id }, my));
    for (const l of st.loans) if (l.debtor === f && l.bal > 0) row.append(this.btn(`提前還 ${l.id}（${l.bal} ＋ 5%）`, { kind: 'prepay', loan: l.id }, my));
    box.append(row);
    return box;
  }

  // ---------- 帳本（T17） ----------

  private ledgerPanel(): HTMLElement {
    const g = this.g as Game;
    const st = g.state;
    const f = this.player;
    const box = h('div', {});
    const now = ledgerFor(st, f, st.turn);
    box.append(h('h3', {}, `本回合收支（${turnLabel(st.turn)}）`));
    box.append(this.ledgerTable(now.lines, now.total));
    if (st.turn > g.scenario.startTurn) {
      const prev = ledgerFor(st, f, st.turn - 1);
      box.append(h('details', {}, h('summary', {}, `上回合收支（合計 ${prev.total}）`), this.ledgerTable(prev.lines, prev.total)));
    }
    box.append(h('h3', {}, '我經營的路段'));
    const through = throughFlows(g.defs, st);
    const own = Object.values(st.segments).filter((x) => x.built && x.owner === f);
    if (own.length === 0) box.append(h('p', { class: 'note' }, '還沒有。'));
    else box.append(h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, '路段'), h('th', {}, '貨流'), h('th', {}, '運力'), h('th', {}, '收入'), h('th', {}, '維護'))),
      h('tbody', {}, ...own.map((x) => { const i = segmentIncome(g.defs, st, x.id, through); const d = g.defs.edges[x.id]; return h('tr', {}, h('td', {}, `${g.defs.nodes[d.a].name}—${g.defs.nodes[d.b].name}`), h('td', { title: `本地 ${i.flow - i.through} ＋ 過境 ${i.through}` }, String(i.flow)), h('td', {}, String(i.cap)), h('td', { title: `min(貨流, 運力) − 換裝扣減 ${i.deduction} = ${i.gross}；× 3 ＋ 直通加成與附屬地收入` }, String(i.income)), h('td', {}, String(i.upkeep))); }))));
    box.append(h('h3', {}, '未來 10 回合要還的錢'));
    const sched = repaymentSchedule(st, f, 10);
    box.append(h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, '回合'), h('th', {}, '利息'), h('th', {}, '本金'), h('th', {}, '合計'))),
      h('tbody', {}, ...sched.map((r) => h('tr', { title: r.loans.map((l) => `${l.id}：利息 ${l.interest}、本金 ${l.principal}`).join('；') }, h('td', {}, `${r.turn}（${turnLabel(r.turn)}）`), h('td', {}, String(r.loans.reduce((a, l) => a + l.interest, 0))), h('td', {}, String(r.loans.reduce((a, l) => a + l.principal, 0))), h('td', {}, String(r.total)))))));
    box.append(h('p', { class: 'note' }, '利息 = 未償餘額 × 利率（無條件進位），本金 = 本金 ÷ 年限（無條件進位），假設每期都按時付（§6.1）。滑過每一列可以看是哪幾筆借款。'));
    box.append(h('h3', {}, '我的借款'));
    const mine = st.loans.filter((l) => l.debtor === f && l.bal > 0);
    box.append(mine.length === 0 ? h('p', { class: 'note' }, '沒有。') : h('ul', {}, ...mine.map((l) => h('li', {}, `${l.id}：向${l.creditors.map((c) => `${partyName(c.party)} ${c.share}%`).join('、')}借 ${l.P}，餘額 ${l.bal}，利率 ${l.r}%，${l.n} 回合，${COLLATERAL_NAME(l.collateral)}${l.rights.length > 0 ? `，附帶 ${l.rights.map((r) => RIGHT_NAME[r]).join('、')}` : ''}`))));
    const lent = st.loans.filter((l) => l.bal > 0 && l.creditors.some((c) => c.party === f));
    if (lent.length > 0) box.append(h('h3', {}, '我借出的錢'), h('ul', {}, ...lent.map((l) => h('li', {}, `${l.id}：借給${FACTION_NAME[l.debtor]}，餘額 ${l.bal}，影響力 ${influence(st, f, l.debtor)}`))));
    return box;
  }

  private ledgerTable(lines: { reason: string; amount: number; entries: { from: string; to: string; amount: number }[] }[], total: number): HTMLElement {
    return h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, '項目'), h('th', {}, '金額'))),
      h('tbody', {}, ...lines.map((l) => h('tr', { title: l.entries.map((e) => `${partyName(e.from === 'world' ? 'domestic' : e.from)} → ${partyName(e.to === 'world' ? 'domestic' : e.to)} ${e.amount}`).join('；') }, h('td', {}, humanize(this.g as Game, l.reason)), h('td', { class: l.amount < 0 ? 'neg' : 'pos' }, String(l.amount))))),
      h('tfoot', {}, h('tr', {}, h('th', {}, '合計'), h('th', {}, String(total)))));
  }

  // ---------- 借款談判桌（T17） ----------

  private loanPanel(): HTMLElement {
    const g = this.g as Game;
    const st = g.state;
    const f = this.player;
    const my = !this.busy && st.phase === 'actions' && g.whoseMove() === f && g.pendingFor() === null;
    const box = h('div', {});
    const lenders = NPCS.filter((n) => NPC_LENDS_TO[n].includes(f) && !(n === 'france' && f === 'qing'));
    box.append(h('h3', {}, '向列強借款（§6.2、§6.3）'));
    if (lenders.length === 0) box.append(h('p', { class: 'note' }, '沒有願意借你的放款人。'));
    else {
      const lender = h('select', { 'aria-label': '放款人' }, ...lenders.map((n) => h('option', { value: n }, `${partyName(n)}（本回合還能借 ${st.flags.pools[n]}）`)));
      const P = h('input', { type: 'range', min: 10, max: 300, step: 10, value: 100, 'aria-label': '本金' });
      const n = h('input', { type: 'range', min: 4, max: 40, step: 1, value: 20, 'aria-label': '年限' });
      const collateral = h('select', { 'aria-label': '擔保品' }, ...([null, 'customs', 'salt', 'mine'] as Collateral[]).map((c) => h('option', { value: c ?? '' }, COLLATERAL_NAME(c))));
      const rights = (['route', 'procurement', 'advisor', 'priority'] as Right[]).map((r) => h('label', {}, h('input', { type: 'checkbox', value: r }), ` ${RIGHT_NAME[r]}`));
      const out = h('div', { class: 'terms', 'aria-live': 'polite' });
      const read = (): Extract<Action, { kind: 'borrowNpc' }> => ({ kind: 'borrowNpc', lender: lender.value as Npc, P: Number(P.value), n: Number(n.value), collateral: (collateral.value === '' ? null : collateral.value) as Collateral, rights: rights.map((l) => l.querySelector('input') as HTMLInputElement).filter((x) => x.checked).map((x) => x.value as Right) });
      const update = (): void => {
        clear(out);
        const a = read();
        const t = npcTerms(st, f, a.lender, a.P, a.n);
        const actual = Math.floor((a.P * t.d) / 100);
        const first = Math.ceil((a.P * t.r) / 100) + Math.ceil(a.P / a.n);
        const dsr = debtServiceRatio(st, f, a.P, t.r, a.n);
        const need = t.collateral === 'none' ? '可以不附擔保' : t.collateral === 'any' ? '必須附擔保' : '要用關稅或路段收入擔保';
        out.append(
          h('p', {}, `本金 ${a.P}、年限 ${a.n} 回合`),
          h('p', { title: '§6.3：償債比（現有借款本回合應付 ＋ 新借款第一期）÷（歲入 ＋ 上回合路段淨收入）' }, `${partyName(a.lender)}給你評等 ${t.grade}：折扣 ${t.d}、利率 ${t.r}%，至少 ${t.rights} 項附帶權利，${need}。`),
          h('p', {}, `實拿 ${actual} 金（${a.P} × ${t.d} ÷ 100），第一期要付 ${first} 金；借完償債比 ${dsr}%。`));
        if (a.rights.length < t.rights) out.append(h('p', { class: 'bad' }, `還差 ${t.rights - a.rights.length} 項附帶權利，對方不會借。`));
      };
      const form = h('fieldset', { class: 'form', oninput: update, onchange: update },
        h('legend', {}, '六個條件'),
        h('div', {}, h('label', {}, '放款人 ', lender)),
        h('div', {}, h('label', {}, '本金 ', P)), h('div', {}, h('label', {}, '年限 ', n)),
        h('div', {}, h('label', {}, '擔保品 ', collateral)),
        h('div', {}, '附帶權利：', ...rights),
        h('p', { class: 'note' }, '折扣與利率由評等決定，拉動本金或年限會改變評等（新借款的第一期算進償債比）。'),
        out,
        h('button', { disabled: !my, onclick: () => this.act(read()) }, '借款'));
      box.append(form);
      queueMicrotask(update);
    }
    if (f !== 'qing') box.append(this.lendForm(my));
    return box;
  }

  private lendForm(my: boolean): HTMLElement {
    const g = this.g as Game;
    const st = g.state;
    const f = this.player;
    const P = h('input', { type: 'number', min: 10, step: 10, value: 100, 'aria-label': '本金' });
    const d = h('input', { type: 'range', min: 70, max: 100, step: 5, value: 95, 'aria-label': '折扣' });
    const r = h('input', { type: 'range', min: 1, max: 4, step: 1, value: 2, 'aria-label': '利率' });
    const n = h('input', { type: 'range', min: 4, max: 40, step: 1, value: 20, 'aria-label': '年限' });
    const rights = (['route', 'procurement', 'advisor', 'priority'] as Right[]).map((x) => h('label', {}, h('input', { type: 'checkbox', value: x, checked: x === 'route' }), ` ${RIGHT_NAME[x]}`));
    const qEdges = g.scenario.edges.filter((e) => e.sovereign === 'qing');
    const route = h('select', { multiple: true, size: 4, 'aria-label': '路線同意權指定的路段（最多 2 段）' }, ...qEdges.map((e) => h('option', { value: e.id }, `${g.defs.nodes[e.a].name}—${g.defs.nodes[e.b].name}`)));
    const partner = f === 'russia' ? 'france' : 'britain';
    const share = h('input', { type: 'range', min: 0, max: 60, step: 10, value: 40, 'aria-label': `${partyName(partner)}出資比例` });
    const out = h('div', { class: 'terms', 'aria-live': 'polite' });
    const read = (): Extract<Action, { kind: 'lend' }> => {
      const sh = Number(share.value);
      return { kind: 'lend', to: 'qing', terms: { P: Number(P.value), d: Number(d.value), r: Number(r.value), n: Number(n.value), collateral: null, rights: rights.map((l) => l.querySelector('input') as HTMLInputElement).filter((x) => x.checked).map((x) => x.value as Right), routeEdges: [...route.selectedOptions].map((o) => o.value).slice(0, 2) }, npcPartner: sh > 0 ? { npc: partner, share: sh } : undefined };
    };
    const update = (): void => {
      clear(out);
      const a = read();
      const t = a.terms;
      const res = predictResponse(g, f, a, this.c.goals[g.scenario.id]);
      const own = 100 - (a.npcPartner?.share ?? 0);
      out.append(
        h('p', {}, `清朝實拿 ${Math.floor((t.P * t.d) / 100)} 金，你出 ${Math.floor((Math.floor((t.P * t.d) / 100) * own) / 100)} 金${a.npcPartner === undefined ? '' : `，${partyName(partner)}出其餘`}。每期清朝要付利息 ${Math.ceil((t.P * t.r) / 100)} ＋ 本金 ${Math.ceil(t.P / t.n)}。`),
        h('p', { title: '§6.5：影響力 = 未償餘額 × 20 × (100 + 25 × 附帶權利數) ÷ 債務國歲入 ÷ 100' }, `現在清朝的主要債權國：${(() => { const m = mainCreditor(st, 'qing'); return m === null ? '沒有' : partyName(m); })()}。`),
        h('p', { class: res.error === null ? '' : 'bad' }, res.error !== null ? `現在不能借：${res.error}` : `清朝可能會${res.response === 'accept' ? '接受' : '拒絕'}（電腦的估計）。`));
    };
    const form = h('fieldset', { class: 'form', oninput: update, onchange: update },
      h('legend', {}, '借錢給清朝（§6.1、§6.5）'),
      h('div', {}, h('label', {}, '本金 ', P)), h('div', {}, h('label', {}, '發行折扣 ', d)), h('div', {}, h('label', {}, '利率 ', r)), h('div', {}, h('label', {}, '年限 ', n)),
      h('div', {}, '附帶權利：', ...rights), h('div', {}, h('label', {}, '路線同意權的路段 ', route)),
      h('div', {}, h('label', {}, `${partyName(partner)}共同出資 `, share)),
      out, h('button', { disabled: !my, onclick: () => this.act(read()) }, '提出借款'));
    queueMicrotask(update);
    return form;
  }

  // ---------- 報紙（T19、T20） ----------

  private newsPanel(turn: number): HTMLElement {
    const g = this.g as Game;
    const box = h('div', {});
    const turns: number[] = [];
    for (let t = Math.max(g.scenario.startTurn, turn - 5); t <= turn; t++) turns.push(t);
    if (turn < g.scenario.startTurn) { box.append(h('p', { class: 'note' }, '第一回合結束後才有報紙。')); return box; }
    box.append(h('p', { class: 'note' }, `三份報紙都是虛構的，立場各自成理，不代表史實報導，也不是本遊戲的立場。${this.c.news.papers.russia.name}（${this.c.news.papers.russia.city}）、${this.c.news.papers.japan.name}（${this.c.news.papers.japan.city}）、${this.c.news.papers.qing.name}（${this.c.news.papers.qing.city}）。`));
    for (const t of turns.reverse()) {
      const list = articles(g, this.c.news, t);
      if (list.length === 0) continue;
      box.append(h('h3', {}, turnLabel(t)));
      for (const a of list) {
        box.append(h('div', { class: 'paper-row' }, ...(['russia', 'japan', 'qing'] as Faction[]).map((p) => h('article', { class: `paper paper-${p}` },
          h('p', { class: 'masthead' }, this.c.news.papers[p].name), h('h4', {}, a.headline[p]), h('p', {}, a.body[p])))));
      }
    }
    if (box.childElementCount === 1) box.append(h('p', {}, '最近沒有大新聞。'));
    return box;
  }

  // ---------- 百科（T18） ----------

  private wikiPanel(): HTMLElement {
    const box = h('div', {});
    const entries = this.c.encyclopedia.entries;
    if (this.wikiEntry !== null) {
      const e = entries.find((x) => x.id === this.wikiEntry);
      if (e !== undefined) {
        box.append(h('div', {}, h('button', { class: 'small', onclick: () => { this.wikiEntry = null; this.render(); } }, '← 百科目錄'),
          h('h3', {}, e.title, ' ', h('span', { class: `badge ${e.kind}` }, e.kind === 'history' ? '史實' : '遊戲設計')),
          e.aliases.length > 0 ? h('p', { class: 'note' }, `其他名稱：${e.aliases.join('、')}`) : null,
          ...e.body.map((p) => h('p', {}, p)),
          h('p', { class: 'game-note' }, h('strong', {}, '在遊戲裡：'), e.game),
          e.sources.length > 0 ? h('div', {}, h('h4', {}, '來源'), h('ul', {}, ...e.sources.map((s) => { const src = this.c.sources[s.source_id]; return h('li', {}, src === undefined ? s.source_id : h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, src.title)); }))) : null));
        return box;
      }
    }
    const q = h('input', { type: 'search', placeholder: '搜尋', value: this.wikiQuery, 'aria-label': '搜尋百科', oninput: () => { this.wikiQuery = q.value; this.render(); byId<HTMLInputElement>('wiki-q').focus(); } });
    q.id = 'wiki-q';
    box.append(h('p', { class: 'note' }, `共 ${entries.length} 條。標「史實」的條目，每句都有來源；標「遊戲設計」的說明本遊戲怎麼簡化。`), q);
    const match = (e: EncyclopediaEntry): boolean => this.wikiQuery === '' || [e.title, ...e.aliases, ...e.body].some((t) => t.includes(this.wikiQuery));
    for (const kind of ['history', 'game'] as const) {
      const list = entries.filter((e) => e.kind === kind && match(e));
      if (list.length === 0) continue;
      box.append(h('h3', {}, kind === 'history' ? '史實' : '遊戲設計'), h('ul', { class: 'wiki-list' }, ...list.map((e) => h('li', {}, h('button', { class: 'link', onclick: () => { this.wikiEntry = e.id; this.render(); } }, e.title)))));
    }
    return box;
  }

  private wikiLinks(o: { edge?: string; node?: string }): HTMLElement | null {
    const list = this.c.encyclopedia.entries.filter((e) => (o.edge !== undefined && e.edges.includes(o.edge)) || (o.node !== undefined && e.nodes.includes(o.node)));
    if (list.length === 0) return null;
    return h('p', { class: 'note' }, '百科：', ...list.flatMap((e, i) => [i > 0 ? '、' : '', h('button', { class: 'link', onclick: () => { this.wikiEntry = e.id; this.tab = 'wiki'; this.render(); } }, e.title)]));
  }

  // ---------- 紀錄、結局、對話框 ----------

  private logPanel(): HTMLElement {
    const g = this.g as Game;
    const lines = g.state.log.slice(-60).reverse();
    return h('ol', { class: 'log', reversed: true }, ...lines.map((l) => h('li', {}, humanize(g, l))));
  }

  private endPanel(): HTMLElement {
    const g = this.g as Game;
    const w = g.winner();
    const rows = FACTIONS.map((f) => ({ f, ...g.score(f), failed: g.state.factions[f].failed }));
    localStorage.removeItem(SAVE_KEY);
    return h('div', {}, h('h3', {}, w === 'tie' ? '平手' : `${FACTION_NAME[w]}勝${w === this.player ? '，恭喜！' : ''}`),
      h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, '勢力'), h('th', {}, '主目標'), h('th', {}, '財政'), h('th', {}, '穩定或民怨'), h('th', {}, '分數'))),
        h('tbody', {}, ...rows.map((r) => h('tr', {}, h('td', {}, FACTION_NAME[r.f], r.f === this.player ? '（你）' : '', r.failed ? '，已失敗' : ''), h('td', {}, String(r.main)), h('td', {}, `${r.finance}%`), h('td', {}, `${r.stability}%`), h('td', {}, String(r.total)))))),
      h('p', { class: 'note' }, '分數 = 主目標分 × 財政係數 × 穩定係數 ÷ 10,000（規則書 §11.2）。'),
      h('button', { class: 'primary', onclick: () => this.showStart(null) }, '再玩一局'));
  }

  private renderModal(): void {
    const g = this.g as Game;
    const m = byId('modal');
    clear(m);
    const st = g.state;
    if (this.busy) return;
    if (st.phase === 'actions' && st.flags.reformChoice && this.player === 'qing') {
      m.append(dialog('政局變動', [h('p', {}, '推行新政：歲入 +10、民怨 +5，自辦工程可以同時做 2 項。維持：沒有效果。')],
        [h('button', { class: 'primary', onclick: () => this.reform(true) }, '推行新政'), h('button', { onclick: () => this.reform(false) }, '維持')]));
      return;
    }
    const p = st.pending;
    if (p === null || g.pendingFor() !== this.player) return;
    const opts: HTMLElement[] = [];
    const say = (label: string, r: Response, cls = ''): void => { opts.push(h('button', { class: cls, onclick: () => this.respond(r) }, label)); };
    if (p.kind === 'ultimatum' && p.stage === 'proposer') { say('宣戰', { kind: 'war' }, 'danger'); say('退讓（信譽 −5、穩定 −3）', { kind: 'backDown' }); }
    else {
      say('接受', { kind: 'accept' }, 'primary');
      say('拒絕', { kind: 'reject' });
      if (p.kind === 'concession' && p.stage === 'target' && !p.countered) {
        say(`還價：報酬 +30（${p.cash + 30} 金）`, { kind: 'counter', change: { cash: p.cash + 30 } });
        if (p.term !== 'short') say('還價：改短期', { kind: 'counter', change: { term: 'short' } });
        say(`還價：第 ${st.turn + 12} 回合起可贖回`, { kind: 'counter', change: { redeemFrom: st.turn + 12 } });
        if (p.zone.length > 0) say('還價：不給附屬地權利', { kind: 'counter', change: { zone: [] } });
      }
    }
    m.append(dialog(proposalTitle(p), describeProposal(g, p), opts));
  }
}

const WORK_NAME: Record<string, string> = { build: '新建', regauge: '改軌', dual: '雙軌距', track2: '複線', station: '車站', restore: '修復', port: '港口', korea: '朝鮮鐵路', siberia: '西伯利亞幹線擴充' };

function dialog(title: string, body: HTMLElement[], buttons: HTMLElement[]): HTMLElement {
  const el = h('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'dlg-h' },
    h('div', { class: 'dialog-box' }, h('h2', { id: 'dlg-h', tabindex: -1 }, title), ...body, h('div', { class: 'actions' }, ...buttons)));
  queueMicrotask(() => (el.querySelector('#dlg-h') as HTMLElement | null)?.focus());
  return el;
}

function proposalTitle(p: Proposal): string {
  switch (p.kind) {
    case 'concession': return p.stage === 'proposer' ? '清朝還價了' : `${FACTION_NAME[p.from]}要求路權`;
    case 'lease': return `${FACTION_NAME[p.from]}要求租借港口`;
    case 'ultimatum': return p.stage === 'proposer' ? '清朝拒絕了你的最後通牒' : `${FACTION_NAME[p.from]}發出最後通牒`;
    case 'playerLoan': return `${FACTION_NAME[p.from]}提出借款`;
    case 'reclaim': return '清朝要求交涉收回';
    case 'gaugeDeal': return `${FACTION_NAME[p.from]}提出軌距協議`;
    case 'sphere': return `${FACTION_NAME[p.from]}提議互認勢力範圍`;
    case 'consent': return `${FACTION_NAME[p.from]}請你同意`;
  }
}

function describeProposal(g: Game, p: Proposal): HTMLElement[] {
  const en = (id: string): string => { const d = g.defs.edges[id]; return `${g.defs.nodes[d.a].name}—${g.defs.nodes[d.b].name}`; };
  switch (p.kind) {
    case 'concession': return [h('p', {}, `路段：${p.edges.map(en).join('、')}`), h('p', {}, `年限：${TERM_NAME[p.term]}；附屬地權利：${p.zone.map((z) => ZONE_NAME[z]).join('、') || '無'}；${p.redeemFrom === null ? '無贖回條款' : `第 ${p.redeemFrom} 回合起可贖回`}；報酬 ${p.cash} 金`), h('p', { class: 'note' }, '主權損失 = 路段數 × (1 + 附屬地權利數) + 年限分 + 贖回分，民怨加一半（§5.2）。')];
    case 'lease': return [h('p', {}, `港口：${g.defs.nodes[p.node].name}，報酬 ${p.cash} 金。租借後行政者改為承租國，主權損失 5、民怨 +3。`)];
    case 'ultimatum': return [h('p', {}, '拒絕的話，對方可以宣戰或退讓。'), ...describeProposal(g, p.base)];
    case 'playerLoan': return [h('p', {}, `本金 ${p.terms.P}、折扣 ${p.terms.d}、利率 ${p.terms.r}%、${p.terms.n} 回合；附帶權利 ${p.terms.rights.map((r) => RIGHT_NAME[r]).join('、') || '無'}${p.terms.routeEdges.length > 0 ? `（路線同意權：${p.terms.routeEdges.map(en).join('、')}）` : ''}${p.npcPartner === null ? '' : `；${partyName(p.npcPartner.npc)}出資 ${p.npcPartner.share}%`}`)];
    case 'reclaim': return [h('p', {}, `清朝願付 ${p.price} 金（累計建設成本 × 1.2）收回這項路權。`)];
    case 'gaugeDeal': return [h('p', {}, `${en(p.edge)}：${p.work === 'dual' ? '鋪雙軌距' : '改軌'}，對方付 ${p.pay} 金。`)];
    case 'sphere': return [h('p', {}, '雙方承諾不在對方範圍提出路權。')];
    case 'consent': return [h('p', {}, `事項：${p.about}`), h('p', { class: 'note' }, p.priority ? '你有優先借款權：接受代表你用相同條件承借。' : '你是主要債權國或有路線同意權，這件事要你同意（§6.7、§7.2）。')];
  }
}

/** 紀錄裡的 id 換成名稱。 */
export function humanize(g: Game, line: string): string {
  let out = line.replace(/完工：(\w+) (\w+)/, (_, k: string, t: string) => `完工：${WORK_NAME[k] ?? k}${t === k ? '' : ` ${t}`}`).replace(/\bW(\d+)\b/g, '工程 W$1').replace(/\bL(\d+)\b/g, '借款 L$1');
  for (const f of FACTIONS) out = out.replaceAll(f, FACTION_NAME[f]);
  for (const n of ['britain', 'france', 'germany', 'usa'] as const) out = out.replaceAll(n, partyName(n));
  out = out.replace(/\b([A-Z]{3})-([A-Z]{3})\b/g, (m, a: string, b: string) => (g.defs.edges[m] === undefined ? m : `${g.defs.nodes[a]?.name ?? a}—${g.defs.nodes[b]?.name ?? b}`));
  out = out.replace(/\bE(\d\d)\b/g, (m) => { const d = g.defs.edges[m]; return d === undefined ? m : `${g.defs.nodes[d.a].name}—${g.defs.nodes[d.b].name}`; });
  out = out.replace(/\b([A-Z]{3})\b/g, (m) => g.defs.nodes[m]?.name ?? m);
  return out.replace(/^\[(\d+)\] /, (_, t: string) => `${turnLabel(Number(t))}：`);
}

void gradeOf;
