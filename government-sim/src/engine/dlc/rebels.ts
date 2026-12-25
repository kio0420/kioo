import { CONFIG } from '../config';
import { nationOf } from '../nation';
import { apply } from '../politics';
import { changeMood } from '../regions';
import { hostile, POWERS, shiftRelation } from '../world';
import type { DlcEvent, GameState, News, PeaceProcess, Policy, PowerId, RebelAction, RebelFlag, RebelFront, RebelState } from '../types';
import type { DlcChoice, DlcModule, DlcMonth } from './core';
import { dlcRandom, pushDlcEvent, signal } from './core';

/**
 * DLC 內戰與和平進程：一個武裝團體占據幾個選區的一部分，在那裡收稅、招兵。選區還在國內，只是有爭議：
 * 民心、市長與選戰都打折，稅收不進來。貧窮、鎮壓與平民傷亡讓叛軍更容易招到人。
 * 可以軍事清剿、打民心之戰、談判、請外國調停，或特赦願意回來的人。談判分成停火、協議、解除武裝、重返社會四個階段，
 * 每個階段都可能有人搞破壞；協議可能要交付公投，公投可能被否決。叛軍占據三個以上的選區時，國家開始崩解，軍方也坐不住。
 */

export const REBEL_NAME = '山區解放陣線';
/** 每月最多做幾件事；每件事每月一次。 */
export const REBEL_MOVES = 2;
export const REBEL_ACTIONS = {
  /** 軍事清剿：快，但怨氣上升、可能傷及平民 */
  clear: { capital: 2, treasury: 2 },
  /** 民心之戰：花錢、慢，半年內招募變少、控制慢慢退 */
  hearts: { capital: 1, treasury: 3, months: 6 },
  /** 談判：沒有和談時試著停火，停火夠久以後進入協議 */
  talks: { capital: 2, gap: 3 },
  /** 外國調停：要有國際聲望，或和某個強權關係夠好；一年內和談比較容易、破壞比較少 */
  mediate: { capital: 1, prestige: 55, months: 12 },
  /** 特赦與重返社會：願意放下武器的人回來，受害者不滿 */
  amnesty: { capital: 2, treasury: 1 },
} as const;
export const REBEL_ACTION_IDS = Object.keys(REBEL_ACTIONS) as RebelAction[];
const TALKS_GAP = REBEL_ACTIONS.talks.gap;
/** 每個階段最少要幾個月：停火三個月才能談協議，協議談三個月，重返社會一年（有基金時八個月）。 */
export const STAGE_MONTHS = { ceasefire: 3, agreement: 3, reintegrate: 12, fund: 8 };
/** 控制到這裡以上，這一區就算被叛軍完全占據。 */
export const FULL = 85;
/** 完全占據幾個選區，國家開始崩解。 */
export const COLLAPSE = 3;

const clamp = (v: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));
const round = (n: number) => Math.round(n * 100) / 100;
const roll = (state: GameState) => dlcRandom(state, 'rebels');
export const rebelsOf = (state: GameState): RebelState => state.ext!.rebels!;
const note = (news: News[], id: string, name?: string) => news.push({ type: 'dlc', dlc: 'rebels', id, ...(name === undefined ? {} : { name }) });
const source = (id: string) => `dlc-rebels-${id}`;
const on = (state: GameState, id: 'diplomacy' | 'arms' | 'intel' | 'culture' | 'local' | 'court' | 'war') => Boolean(state.dlc?.includes(id) && state.ext?.[id]);
const active = (r: RebelState, key: string, month: number) => (r.until[key] ?? -99) >= month;
const isOn = (state: GameState) => Boolean(state.ext?.rebels && state.dlc?.includes('rebels'));

// ---- 國土 ----

/** 叛軍控制的國土，換算成全國選票比例的 %：每一區的選票比例乘上控制程度。 */
export function heldShare(state: GameState): number {
  const r = state.ext?.rebels;
  if (!r || r.fronts.length === 0) return 0;
  const nation = nationOf(state);
  return r.fronts.reduce((sum, f) => sum + ((nation.find((d) => d.id === f.id)?.weight ?? 0) * f.control) / 100, 0);
}
/** 完全被占據的選區數。 */
export const fullFronts = (r: RebelState) => r.fronts.filter((f) => f.control >= FULL).length;
const biggest = (r: RebelState): RebelFront | undefined => [...r.fronts].sort((a, b) => b.control - a.control)[0];

/** 貧窮：景氣差、貧富差距大，叛軍越容易招到人。 */
export const poverty = (state: GameState) => clamp((55 - state.stats.economy) * 1.5 + ((state.politics?.market.gap ?? 35) - 35) * 1.2);
/** 鎮壓：自由越低、平民傷亡越多，越多人覺得只剩拿槍一條路。 */
export const repression = (state: GameState) => clamp((60 - state.stats.liberty) * 1.2 + rebelsOf(state).harm * 0.6);
/** 怨氣往哪裡走：貧窮與鎮壓，加上分離運動武裝化的風險；土地改革、偏鄉自治、民心之戰與發展預算壓得住。 */
export function grievanceTarget(state: GameState): number {
  const r = rebelsOf(state);
  const f = r.flags;
  const secession = on(state, 'local') ? Math.max(0, signal(state, 'secession') - 30) * 0.3 : 0;
  return clamp(34 + poverty(state) * 0.4 + repression(state) * 0.4 + secession + (f.terror ? 5 : 0) + (f.militia ? 3 : 0)
    - (f.land ? 8 : 0) - (f.autonomy ? 12 : 0) - (f.develop ? 6 : 0) - (active(r, 'hearts', state.month) ? 8 : 0) - (f.truth ? 5 : 0));
}

/** 清剿的力道：總戰力（軍備擴張開著時再加整備），反恐條例、聯合指揮、總動員加成；人權觀察員在場、對外戰爭打著時打折。 */
export function clearPower(state: GameState): number {
  const r = rebelsOf(state);
  const f = r.flags;
  const readiness = on(state, 'arms') ? state.ext!.arms!.readiness / 20 : 0;
  const busy = signal(state, 'war') >= 3 ? 4 : 0;
  return Math.max(3, 8 + signal(state, 'force') / 6 + readiness + (f.terror ? 4 : 0) + (f.joint ? 3 : 0) + (f.total ? 6 : 0) - (f.monitors ? 2 : 0) - busy);
}
/** 清剿傷及平民的機會：傷亡紀錄越多越容易再出事；整備好、有人權觀察員與聯合指揮時比較少。 */
export function harmRisk(state: GameState): number {
  const r = rebelsOf(state);
  const readiness = on(state, 'arms') ? state.ext!.arms!.readiness : 50;
  return clamp(0.16 + r.harm / 200 - (readiness - 50) / 400 - (r.flags.monitors ? 0.08 : 0) - (r.flags.joint ? 0.04 : 0) + (r.flags.militia ? 0.06 : 0) + (r.flags.total ? 0.05 : 0), 0.03, 0.6);
}
/** 叛軍願不願意停火：僵持時最願意；首領被捕、有外國調停、給了自治或參政保障時更願意；占上風、外國撐腰、平民傷亡多時不願意。 */
export function peaceOdds(state: GameState): number {
  const r = rebelsOf(state);
  const s = r.strength;
  const mediator = active(r, 'mediator', state.month);
  return clamp(0.2 + (s >= 15 && s <= 70 ? 0.12 : 0) + (s < 15 ? 0.25 : 0) - (s > 75 ? 0.2 : 0) + (mediator ? 0.2 : 0) + (r.leader !== 'free' ? 0.12 : 0)
    + (r.flags.autonomy ? 0.1 : 0) + (r.flags.party ? 0.08 : 0) + (r.flags.amnesty ? 0.05 : 0) - r.harm / 250 - r.foreign / 300, 0.05, 0.85);
}
/** 和平協議公投的贊成票（%），還沒算開票當天的變數。信任高、有真相委員會與賠償時比較容易過；平民傷亡多、剛被攻擊、全面特赦時比較難。 */
export function peaceVoteYes(state: GameState): number {
  const r = rebelsOf(state);
  const mediator = active(r, 'mediator', state.month);
  return clamp(49 + (state.stats.trust - 50) * 0.3 - r.harm * 0.08 - r.splinter * 0.1 - (active(r, 'attacked', state.month) ? 4 : 0) - (active(r, 'blanket', state.month) ? 3 : 0)
    + (mediator ? 2 : 0) + (active(r, 'truth', state.month) ? 4 : 0) + (r.flags.reparation ? 3 : 0) + (r.flags.party ? 2 : 0) + (r.flags.truth ? 3 : 0));
}
/** 外國調停找誰：關係最好的強權，關係夠好或國際聲望夠高才行。 */
export const mediatorPower = (state: GameState): PowerId => [...POWERS].sort((a, b) => state.politics!.world.powers[b].relation - state.politics!.world.powers[a].relation)[0];
export const canMediate = (state: GameState) => signal(state, 'prestige') >= REBEL_ACTIONS.mediate.prestige || state.politics!.world.powers[mediatorPower(state)].relation >= CONFIG.world.dealAt;
/** 誰在武裝叛軍：對外戰爭打著時是敵方，否則是敵視我們的強權。 */
const sponsor = (state: GameState): string | null => (signal(state, 'war') >= 1 ? 'war' : on(state, 'diplomacy') && hostile(state).length > 0 ? hostile(state)[0] : null);

/** 新的戰線：首都以外、還沒被占的選區，農業區最常見。 */
function newFront(state: GameState, control: number, prefer?: string): RebelFront | null {
  const r = rebelsOf(state);
  const taken = new Set(r.fronts.map((f) => f.id));
  const options = nationOf(state).filter((d) => d.kind !== 'capital' && !taken.has(d.id));
  if (options.length === 0) return null;
  const pick = options.find((d) => d.id === prefer)
    ?? [...options].map((d) => ({ d, k: roll(state) * (d.kind === 'farm' ? 3 : d.kind === 'industry' ? 1.5 : 1) })).sort((a, b) => b.k - a.k)[0].d;
  const f = { id: pick.id, control, since: state.month };
  r.fronts.push(f);
  return f;
}

function create(state: GameState): void {
  const r: RebelState = {
    name: REBEL_NAME, strength: 0, fronts: [], grievance: 0, harm: 0, foreign: 0, splinter: 0, leader: 'free', peace: null, casualties: 0, ended: null, last: null, until: {}, used: [], flags: {},
  };
  state.ext!.rebels = r;
  // 開局：山區裡一支小規模的武裝團體，占據一個選區的一小部分。
  r.strength = Math.round(18 + roll(state) * 8);
  newFront(state, Math.round(15 + roll(state) * 10));
  r.grievance = Math.round(grievanceTarget(state));
}

// ---- 和平進程 ----

function startPeace(state: GameState): void {
  const r = rebelsOf(state);
  r.peace = { stage: 1, since: state.month, due: state.month + STAGE_MONTHS.ceasefire, vote: null, route: null, rejected: 0 };
}
/** 和談破裂：回到戰場，叛軍更不信任政府。 */
function breakPeace(state: GameState, news: News[]): void {
  const r = rebelsOf(state);
  if (!r.peace) return;
  const disarmed = r.peace.stage >= 3;
  r.peace = null;
  r.strength = clamp(r.strength + (disarmed ? 4 : 6) + r.splinter);
  r.splinter = 0;
  r.grievance = clamp(r.grievance + 6);
  r.until.talks = state.month + 12;
  if (r.fronts.length === 0) newFront(state, 10);
  note(news, 'broken');
}
/** 協議通過，開始解除武裝。不接受協議的人另組分裂派系，國會硬過的比公投過的多。 */
function startDisarm(state: GameState, route: 'referendum' | 'congress', news: News[]): void {
  const r = rebelsOf(state);
  const p = r.peace;
  if (!p) return;
  Object.assign(p, { stage: 3, since: state.month, due: state.month, vote: null, route });
  const share = 0.15 + r.grievance / 400 + (route === 'congress' ? 0.08 : 0) - (r.flags.party ? 0.08 : 0) - (r.flags.amnesty ? 0.04 : 0) - (r.flags.entrench ? 0.05 : 0);
  r.splinter = clamp(Math.round(r.strength * Math.max(0.03, share)));
  r.strength = clamp(r.strength - r.splinter);
  note(news, 'disarm', String(r.splinter));
}
/** 和平完成：叛亂結束；分裂派系還在的話，它變成小規模的叛亂。 */
function finishPeace(state: GameState, news: News[]): void {
  const r = rebelsOf(state);
  r.peace = null;
  r.until.done = state.month;
  apply(state, { effects: { trust: 4, stability: 3, economy: 1 } }, source('peace'));
  if (r.splinter >= 3) {
    r.strength = r.splinter;
    r.splinter = 0;
    r.fronts = [];
    newFront(state, 6);
    note(news, 'peace-splinter');
  } else {
    end(state);
    note(news, 'peace-done');
  }
}
function end(state: GameState): void {
  const r = rebelsOf(state);
  Object.assign(r, { strength: 0, splinter: 0, fronts: [], peace: null, ended: state.month });
}

function countVote(state: GameState, news: News[]): void {
  const r = rebelsOf(state);
  const yes = round(clamp(peaceVoteYes(state) + (roll(state) * 2 - 1) * 5));
  r.peace!.vote = null;
  if (yes > 50) {
    apply(state, { effects: { trust: 2, checks: 1 } }, source('referendum'));
    note(news, 'passed', String(Math.round(yes * 10) / 10));
    startDisarm(state, 'referendum', news);
  } else {
    r.peace!.rejected += 1;
    r.peace!.route = null;
    r.until.rejectedAt = state.month;
    note(news, 'rejected', String(Math.round(yes * 10) / 10));
    pushDlcEvent(state, { kind: 'dlc', dlc: 'rebels', id: 'rejected', place: String(Math.round(yes * 10) / 10) });
  }
}

// ---- 卡片 ----

function eligible(state: GameState, policy: Policy): boolean {
  const r = rebelsOf(state);
  const act = policy.act ?? {};
  if (act.rebelFlag && r.flags[act.rebelFlag]) return false;
  if (r.ended !== null) return false;
  const p = r.peace;
  switch (act.rebelNeed) {
    case 'front': return r.fronts.length > 0;
    case 'fighting': return p === null && r.strength >= 10;
    case 'bigFront': return p === null && r.fronts.some((f) => f.control >= 45);
    case 'leader': return p === null && r.leader === 'free';
    case 'ceasefire': return p?.stage === 1;
    case 'peace': return p !== null;
    case 'agreement': return p !== null && p.stage <= 2;
    case 'disarm': return p !== null && p.stage >= 3;
    case 'harm': return r.harm >= 15;
    case 'foreign': return r.foreign >= 15;
    default: return true;
  }
}

function enact(state: GameState, policy: Policy): void {
  const r = rebelsOf(state);
  const act = policy.act ?? {};
  r.strength = clamp(r.strength + (act.rebelStrength ?? 0));
  r.grievance = clamp(r.grievance + (act.rebelGrievance ?? 0));
  r.harm = clamp(r.harm + (act.civilianHarm ?? 0));
  r.foreign = clamp(r.foreign + (act.rebelForeign ?? 0));
  r.splinter = clamp(r.splinter + (act.splinter ?? 0));
  const big = biggest(r);
  if (act.frontControl && big) big.control = clamp(big.control + act.frontControl);
  if (act.loyalty && on(state, 'arms')) state.ext!.arms!.loyalty = clamp(state.ext!.arms!.loyalty + act.loyalty);
  if (act.rebelFlag) r.flags[act.rebelFlag] = policy.id;
  if (act.rebelFlag === 'truth' && on(state, 'culture')) state.ext!.culture!.legacy = clamp(state.ext!.culture!.legacy + 4, -20, 25);
  if (act.rebelFlag === 'entrench') r.splinter = Math.round(r.splinter / 2);
  // 特赦的法律也可能被聲請釋憲（司法與憲政開著時）。
  if (act.rebelFlag === 'amnesty') scheduleChallenge(state);
}

/** 司法與憲政開著、法院有公信力時，特赦兩個月後可能被判違憲。只讀法院的公信力。 */
function scheduleChallenge(state: GameState): void {
  if (!on(state, 'court')) return;
  const r = rebelsOf(state);
  if (signal(state, 'courtLegit') >= 40 && !active(r, 'amnestyStruck', state.month)) r.until.amnestyCase = state.month + 2;
}

// ---- 每月 ----

function monthly(state: GameState, { news }: DlcMonth): void {
  const r = rebelsOf(state);
  const politics = state.politics!;
  const { month } = state;
  for (const [flag, id] of Object.entries(r.flags) as [RebelFlag, string][]) if (!politics.laws[id]) delete r.flags[flag];
  r.used = [];
  if (r.last && r.last.month < month) r.last = null;

  // 戰線跟著國界變：割讓或獨立出去的選區不再算。
  const ids = new Set(nationOf(state).map((d) => d.id));
  r.fronts = r.fronts.filter((f) => ids.has(f.id));

  // 外國支援：對外戰爭打著時，敵方武裝叛軍；外交強化開著時，敵視我們的強權也會。
  const war = signal(state, 'war') >= 1;
  const hostileArms = on(state, 'diplomacy') && hostile(state).length > 0;
  const foreignTarget = clamp((war ? 35 : 0) + (hostileArms ? 22 : 0) - (r.flags.border ? 15 : 0));
  r.foreign = round(clamp(r.foreign + (foreignTarget - r.foreign) * 0.08));
  r.grievance = round(clamp(r.grievance + (grievanceTarget(state) - r.grievance) * 0.05));
  r.harm = round(clamp(r.harm * (r.flags.monitors ? 0.9 : 0.95) + (r.flags.martial ? 0.3 : 0) + (r.flags.militia ? 0.4 : 0) + (r.flags.total ? 0.3 : 0)));

  // 叛亂已經結束：怨氣太高太久，可能在山裡重新點燃。
  if (r.ended !== null) {
    if (r.grievance >= 62 && month - r.ended >= 24 && roll(state) < 0.012) {
      r.ended = null;
      r.strength = 12;
      r.leader = 'free';
      newFront(state, 8);
      note(news, 'reborn', r.fronts[0] ? districtLabel(state, r.fronts[0].id) : '');
    }
    return;
  }

  const p = r.peace;
  const hearts = active(r, 'hearts', month);
  const quiet = p !== null;
  // 招募：怨氣、占據的地方能收稅、外國支援；民心之戰、新村計畫、首領被捕、停火時都少。
  const held = heldShare(state);
  const recruit = (Math.max(0, (r.grievance - 22) / 20) * (hearts ? 0.6 : 1) * (r.flags.villages ? 0.5 : 1) + held * 0.03 + r.foreign / 40)
    * (quiet ? 0.4 : 1) * (r.leader === 'free' ? 1 : 0.75);
  // 平常的軍警壓力：總戰力越高，叛軍的耗損越大；停火時不打。
  const pressure = quiet ? 0 : clamp((signal(state, 'force') - 30) / 40, 0, 1.5) + (r.flags.militia ? 0.5 : 0);
  r.strength = round(clamp(r.strength + recruit - r.strength * 0.025 - pressure));

  if (!p) {
    // 戰線：兵力強過十八就往外推，民心之戰、發展、戒嚴、新村與民兵讓它慢慢退。
    const push = (r.strength - 18) / 30 - (hearts ? 0.4 : 0) - (r.flags.develop ? 0.3 : 0) - (r.flags.martial ? 0.5 : 0) - (r.flags.villages ? 0.6 : 0) - (r.flags.militia ? 0.4 : 0);
    // 過半以後越來越難推：剩下的是城鎮與駐軍。
    for (const f of r.fronts) f.control = round(clamp(f.control + (push > 0 && f.control >= 50 ? push / 2 : push) + (roll(state) * 2 - 1)));
    const gone = r.fronts.filter((f) => f.control <= 0.5);
    for (const f of gone) note(news, 'cleared', districtLabel(state, f.id));
    r.fronts = r.fronts.filter((f) => f.control > 0.5);
    // 擴散：兵力夠、最大的據點占穩了，就往下一個選區走；沒有據點時，兵力夠了也會再找一個。
    const top = biggest(r);
    if ((top && r.strength >= 40 && top.control >= 45 && roll(state) < 0.03 + (r.strength - 40) / 500) || (!top && r.strength >= 20 && roll(state) < 0.1)) {
      const f = newFront(state, 8);
      if (f) note(news, 'spread', districtLabel(state, f.id));
    }
    // 地方分權開著時：被壓得很兇的地方，分離運動可能轉成武裝，開出新戰線。
    const secession = on(state, 'local') ? signal(state, 'secession') : 0;
    if (secession >= 40 && roll(state) < (secession - 40) / 500) {
      const place = repressedRegion(state);
      if (place && !r.fronts.some((f) => f.id === place)) {
        const f = newFront(state, 10, place);
        if (f) {
          r.strength = clamp(r.strength + 6);
          r.until.newfront = month;
          note(news, 'newfront', districtLabel(state, f.id));
        }
      }
    }
    // 叛軍沒有地盤、兵力也散了：叛亂結束。
    if (r.fronts.length === 0 && r.strength < 3 && r.splinter < 3) {
      end(state);
      apply(state, { effects: { trust: 3, stability: 2 } }, source('defeated'));
      note(news, 'defeated');
      return;
    }
  } else if (p.stage === 1) {
    // 停火：戰線不動，叛軍招募減少。
  } else if (p.stage === 2) {
    if (p.vote !== null && p.vote <= month) countVote(state, news);
  } else if (p.stage === 3) {
    // 解除武裝：每月繳一批武器，據點交出來。
    r.strength = round(clamp(r.strength - Math.max(3, r.strength * 0.2)));
    for (const f of r.fronts) f.control = round(clamp(f.control - 8));
    r.fronts = r.fronts.filter((f) => f.control > 0.5);
    if (r.strength <= 1 && r.fronts.length === 0) {
      Object.assign(p, { stage: 4, since: month, due: month + (r.flags.reintegrate ? STAGE_MONTHS.fund : STAGE_MONTHS.reintegrate) });
      r.strength = 0;
      note(news, 'reintegrate');
    }
  } else if (p.stage === 4) {
    apply(state, { effects: { treasury: -0.5 } }, source('reintegrate'));
    r.grievance = clamp(r.grievance - 0.4);
    if (month >= p.due) { finishPeace(state, news); if (r.ended !== null) return; }
  }

  // 分裂派系：不接受協議的人，靠怨氣招人，被平常的軍警壓力慢慢消耗。
  if (r.splinter > 0) {
    r.splinter = round(clamp(r.splinter + (r.grievance - 40) / 60 - 0.4 - clamp((signal(state, 'force') - 30) / 40, 0, 1.5) * 0.3));
    apply(state, { effects: { stability: -r.splinter / 300 } }, source('splinter'));
  }

  // 占據的地方：稅收不進來，經濟與穩定受影響；民心變差，叛軍占過半的選區，市長也做不了事。
  // 山裡一小塊地盤（全國 1.5% 以內）幾乎不影響國家；占得越多，流失越多。
  const excess = Math.max(0, heldShare(state) - 1.5);
  // 還在打的時候，駐軍與偶爾的伏擊每月花一點國庫與穩定，兵力越強越多。
  const fighting = p ? 0 : Math.max(0, r.strength - 12);
  if (excess > 0 || fighting > 0) {
    apply(state, { effects: { treasury: -round(excess * 0.05 + fighting / 300), economy: -round(excess * 0.012), stability: -round(excess * 0.02 + fighting / 400) } }, source('held'));
  }
  for (const f of r.fronts) {
    changeMood(state, f.id, -f.control / 100);
    if (f.control >= 50 && f.id in politics.regions.mayors) politics.regions.mayors[f.id] = 'rival';
  }
  // 失敗的方式：叛軍完全占據三個以上的選區，國家開始崩解。
  const full = fullFronts(r);
  if (full >= COLLAPSE) {
    apply(state, { effects: { trust: -0.4, stability: -0.6, economy: -0.3 } }, source('collapse'));
    if (!active(r, 'collapse', month - 1)) note(news, 'collapse', String(full));
    r.until.collapse = month;
  }

  // 事件：清剿傷及平民最優先，其次是和平進程的關卡，再來是戰場與聯動。
  const event = (id: string, place?: string) => pushDlcEvent(state, { kind: 'dlc', dlc: 'rebels', id, ...(place ? { place } : {}) });
  const ready = (key: string) => !active(r, key, month);
  const mediator = active(r, 'mediator', month);
  const peace = r.peace;
  if (r.until.atrocity === month) event('massacre');
  else if (r.until.newfront === month) event('newfront', r.fronts[r.fronts.length - 1]?.id);
  else if (peace?.stage === 2 && peace.route === null && peace.vote === null && month >= peace.due && !politics.events.some((e) => e.kind === 'dlc' && e.dlc === 'rebels')) event('deal');
  else if (peace?.stage === 1 && month > peace.since && roll(state) < (0.05 + r.foreign / 600) * (mediator ? 0.5 : 1)) event('violation');
  else if (peace && peace.stage >= 2 && r.splinter >= 3 && ready('splinter') && roll(state) < 0.06 * (mediator ? 0.6 : 1)) { if (event('splinter')) r.until.splinter = month + 3; }
  else if (on(state, 'culture') && peace?.stage === 2 && r.until.truthAsked === undefined && roll(state) < 0.4) { if (event('truth')) r.until.truthAsked = month; }
  else if (on(state, 'court') && r.until.amnestyCase === month) {
    if (roll(state) < 0.3 + (signal(state, 'courtLegit') - 50) / 150 && event('amnestycourt')) r.until.amnestyStruck = month + 12;
  } else if (!peace && on(state, 'intel') && r.leader === 'free' && r.strength >= 15 && roll(state) < 0.012 + state.ext!.intel!.capacity / 3000) event('capture');
  else if (!peace && r.foreign >= 20 && ready('foreignarms') && roll(state) < 0.04) { const who = sponsor(state); if (who && event('foreignarms', who)) r.until.foreignarms = month + 12; }
  else if (!peace && r.strength >= 40 && ready('offensive') && roll(state) < 0.05) { if (event('offensive')) r.until.offensive = month + 4; }
  else if (!peace && r.strength >= 25 && ready('kidnap') && roll(state) < 0.02) { if (event('kidnap')) r.until.kidnap = month + 12; }
}

/** 地方分權開著時，被壓得最兇、還沒有戰線的地方：怨氣最高的那一區。只讀地方分權的狀態。 */
function repressedRegion(state: GameState): string | undefined {
  const l = state.ext?.local;
  if (!l) return undefined;
  const taken = new Set(rebelsOf(state).fronts.map((f) => f.id));
  return [...l.regions].filter((x) => x.identity >= 35 && !taken.has(x.id)).sort((a, b) => b.grievance - a.grievance)[0]?.id;
}

/** 選區的名字。 */
export const districtLabel = (state: GameState, id: string | undefined) => nationOf(state).find((d) => d.id === id)?.name ?? '';

// ---- 事件 ----

const withNews = (fn: (s: GameState, news: News[]) => void) => (s: GameState) => { const news: News[] = []; fn(s, news); s.politics!.bulletins.push(...news); };
const change = (s: GameState, fn: (r: RebelState) => void) => fn(rebelsOf(s));
const front = (s: GameState, id: string | undefined) => rebelsOf(s).fronts.find((f) => f.id === id);
const hitBiggest = (s: GameState, n: number) => { const f = biggest(rebelsOf(s)); if (f) f.control = clamp(f.control + n); };
const prestige = (s: GameState, n: number) => { const d = s.ext?.diplomacy; if (d && s.dlc?.includes('diplomacy')) d.prestige = clamp(d.prestige + n); };
const loyalty = (s: GameState, n: number) => { const a = s.ext?.arms; if (a && s.dlc?.includes('arms')) a.loyalty = clamp(a.loyalty + n); };

function choices(_state: GameState, event: DlcEvent): DlcChoice[] {
  switch (event.id) {
    case 'offensive':
      return [
        { id: 'counter', outcome: { effects: { treasury: -3, stability: -1 } }, run: (s) => change(s, (r) => { hitBiggest(s, -12); r.strength = clamp(r.strength - 5); r.harm = clamp(r.harm + 4); r.casualties += 120; }) },
        { id: 'hold', outcome: { effects: { trust: -1 } }, run: (s) => hitBiggest(s, 6) },
        { id: 'talks', capital: 1, outcome: {}, run: withNews((s, n) => {
          if (roll(s) < peaceOdds(s) + 0.1) { startPeace(s); note(n, 'ceasefire'); } else { apply(s, { effects: { trust: -1 } }, source('talks-failed')); rebelsOf(s).until.talks = s.month + TALKS_GAP; }
        }) },
      ];
    case 'massacre':
      return [
        { id: 'prosecute', outcome: { effects: { checks: 2, trust: 1 } }, run: (s) => { change(s, (r) => { r.harm = clamp(r.harm - 8); }); loyalty(s, -4); } },
        { id: 'cover', outcome: { effects: { liberty: -2, checks: -1 } }, run: (s) => change(s, (r) => { r.harm = clamp(r.harm + 4); r.grievance = clamp(r.grievance + 4); }) },
        { id: 'blame', outcome: { effects: { trust: -1 } }, run: (s) => { change(s, (r) => { r.grievance = clamp(r.grievance + 6); }); prestige(s, -3); } },
      ];
    case 'kidnap':
      return [
        { id: 'ransom', outcome: { effects: { treasury: -2 } }, run: (s) => change(s, (r) => { r.strength = clamp(r.strength + 4); }) },
        { id: 'rescue', outcome: {}, run: (s) => {
          const ok = roll(s) < 0.45 + clearPower(s) / 100;
          apply(s, { effects: ok ? { trust: 2 } : { trust: -3, stability: -1 } }, source(ok ? 'rescued' : 'rescue-failed'));
          if (ok) change(s, (r) => { r.strength = clamp(r.strength - 3); });
        } },
        { id: 'refuse', outcome: { effects: { trust: -1 } }, run: (s) => shiftRelation(s, mediatorPower(s), -3) },
      ];
    case 'violation':
      return [
        { id: 'restrain', outcome: { effects: { trust: -1 } } },
        { id: 'retaliate', outcome: { effects: { stability: 1 } }, run: withNews((s, n) => { breakPeace(s, n); change(s, (r) => { r.strength = clamp(r.strength - 4); r.harm = clamp(r.harm + 3); }); }) },
        { id: 'monitors', capital: 2, outcome: {}, run: (s) => change(s, (r) => { r.until.mediator = Math.max(r.until.mediator ?? 0, s.month + 6); }) },
      ];
    case 'splinter':
      return [
        { id: 'continue', outcome: { effects: { trust: -1, stability: -1 } }, run: (s) => change(s, (r) => { r.until.attacked = s.month + 3; }) },
        { id: 'pause', outcome: { effects: { stability: 0.5 } }, run: (s) => change(s, (r) => { if (r.peace) r.peace.due = Math.max(r.peace.due, s.month) + 3; r.grievance = clamp(r.grievance + 2); }) },
        { id: 'joint', capital: 1, outcome: {}, run: (s) => change(s, (r) => { r.splinter = Math.round(r.splinter / 2); r.harm = clamp(r.harm + 2); }) },
      ];
    case 'deal':
      return [
        { id: 'referendum', outcome: { effects: { checks: 1 } }, run: (s) => change(s, (r) => { if (r.peace) Object.assign(r.peace, { vote: s.month + 2, route: 'referendum' }); }) },
        { id: 'congress', capital: 3, outcome: { effects: { trust: -2, checks: -1 } }, run: withNews((s, n) => startDisarm(s, 'congress', n)) },
        { id: 'more', outcome: { effects: { stability: -0.5 } }, run: (s) => change(s, (r) => { if (r.peace) r.peace.due = s.month + 3; }) },
      ];
    case 'rejected':
      return [
        { id: 'revise', capital: 3, outcome: { effects: { trust: -2 } }, run: withNews((s, n) => startDisarm(s, 'congress', n)) },
        { id: 'renegotiate', outcome: { effects: { stability: -1 } }, run: (s) => change(s, (r) => { if (r.peace) Object.assign(r.peace, { stage: 2, since: s.month, due: s.month + 4, vote: null, route: null }); }) },
        { id: 'abandon', outcome: { effects: { trust: -2 } }, run: withNews((s, n) => breakPeace(s, n)) },
      ];
    case 'newfront': {
      const id = event.place;
      return [
        { id: 'crackdown', outcome: { effects: { liberty: -2, checks: -1 } }, run: (s) => {
          const f = front(s, id);
          if (f) f.control = clamp(f.control - 6);
          change(s, (r) => { r.grievance = clamp(r.grievance + 5); });
          const region = s.ext?.local?.regions.find((x) => x.id === id);
          if (region) region.grievance = clamp(region.grievance + 8);
        } },
        { id: 'autonomy', capital: 2, outcome: { reactions: { public: -1 } }, run: (s) => {
          const f = front(s, id);
          if (f) f.control = clamp(f.control / 2);
          change(s, (r) => { r.grievance = clamp(r.grievance - 4); });
          const region = s.ext?.local?.regions.find((x) => x.id === id);
          if (region) { region.autonomy = Math.min(3, region.autonomy + 1); region.demand = clamp(region.demand - 15); region.grievance = clamp(region.grievance - 10); }
        } },
        { id: 'ignore', outcome: { effects: { stability: -1 } } },
      ];
    }
    case 'capture':
      return [
        { id: 'trial', outcome: { effects: { checks: 1, trust: 2 } }, run: (s) => change(s, (r) => { r.leader = 'jailed'; r.strength = clamp(r.strength - 8); }) },
        { id: 'kill', outcome: { effects: { liberty: -3, checks: -2 } }, run: (s) => {
          change(s, (r) => { r.leader = 'dead'; r.strength = clamp(r.strength - 12); r.grievance = clamp(r.grievance + 8); r.harm = clamp(r.harm + 5); });
          const i = s.ext?.intel;
          if (i) i.exposure = clamp(i.exposure + 12);
        } },
        { id: 'trade', capital: 1, outcome: {}, run: withNews((s, n) => {
          change(s, (r) => { r.leader = 'jailed'; });
          if (!rebelsOf(s).peace && roll(s) < peaceOdds(s) + 0.25) { startPeace(s); note(n, 'ceasefire'); }
        }) },
      ];
    case 'foreignarms': {
      const who = event.place as PowerId | 'war' | undefined;
      const power = who && who !== 'war' && POWERS.includes(who) ? who : null;
      return [
        { id: 'protest', outcome: { reactions: { public: 1 } }, run: (s) => { if (power) shiftRelation(s, power, -5); change(s, (r) => { r.foreign = clamp(r.foreign - 8); }); } },
        { id: 'expose', outcome: { effects: { treasury: -1 } }, run: (s) => { change(s, (r) => { r.foreign = clamp(r.foreign - signal(s, 'prestige') / 5); }); prestige(s, 1); } },
        { id: 'absorb', outcome: { effects: { stability: -1 } }, run: (s) => change(s, (r) => { r.foreign = clamp(r.foreign + 5); }) },
      ];
    }
    case 'truth':
      return [
        { id: 'commission', outcome: { effects: { treasury: -2, trust: 1 } }, run: (s) => {
          change(s, (r) => { r.grievance = clamp(r.grievance - 8); r.harm = clamp(r.harm - 10); r.until.truth = s.month + 24; });
          const c = s.ext?.culture;
          if (c) c.legacy = clamp(c.legacy + 5, -20, 25);
          loyalty(s, -3);
        } },
        { id: 'blanket', outcome: { effects: { trust: -1 }, reactions: { public: -1 } }, run: (s) => change(s, (r) => { r.strength = clamp(r.strength - 3); r.grievance = clamp(r.grievance - 3); r.until.blanket = s.month + 24; }) },
        { id: 'refuse', outcome: {}, run: (s) => change(s, (r) => { r.grievance = clamp(r.grievance + 3); }) },
      ];
    case 'amnestycourt':
      return [
        { id: 'comply', outcome: { effects: { checks: 2 } }, run: (s) => change(s, (r) => { r.strength = clamp(r.strength + 5); r.grievance = clamp(r.grievance + 4); r.until.amnestyStruck = s.month + 12; }) },
        { id: 'amend', capital: 2, outcome: { effects: { checks: 1 } } },
        { id: 'ignore', outcome: { effects: { checks: -3, trust: -1 } } },
      ];
    default:
      return [];
  }
}
// ---- 面板 ----

export type RebelBlock = 'unavailable' | 'done' | 'capital' | 'peace' | 'wait' | 'mediator' | 'over' | 'court';

/** 每件事不能做的原因；可以做就是 null。 */
export function rebelBlock(state: GameState, action: RebelAction): RebelBlock | null {
  const r = state.ext?.rebels;
  if (!r || !isOn(state) || state.outcome || !state.politics) return 'unavailable';
  if (r.ended !== null) return 'over';
  if (r.used.includes(action) || r.used.length >= REBEL_MOVES) return 'done';
  const { month } = state;
  const p = r.peace;
  const capital = state.politics.capital;
  switch (action) {
    case 'clear':
      if (p && r.splinter < 1) return 'peace';
      break;
    case 'hearts':
      break;
    case 'talks':
      if (!p && active(r, 'talks', month)) return 'wait';
      if (p && (p.stage !== 1 || month < p.due)) return p.stage === 1 ? 'wait' : 'peace';
      break;
    case 'mediate':
      if (active(r, 'mediator', month)) return 'mediator';
      if (!canMediate(state)) return 'unavailable';
      break;
    case 'amnesty':
      if (active(r, 'amnestyStruck', month)) return 'court';
      break;
  }
  return capital < REBEL_ACTIONS[action].capital ? 'capital' : null;
}

/** 玩家在內戰面板上做一件事，立刻生效，回傳新的狀態。 */
export function rebelAct(previous: GameState, action: RebelAction): GameState {
  if (rebelBlock(previous, action)) throw new Error('現在不能這樣做');
  const state = structuredClone(previous);
  const r = rebelsOf(state);
  const politics = state.politics!;
  const { month } = state;
  const news: News[] = [];
  r.used.push(action);
  politics.capital -= REBEL_ACTIONS[action].capital;
  const done = (id: string) => { r.last = { id, month }; };
  switch (action) {
    case 'clear': {
      const power = clearPower(state);
      apply(state, { effects: { treasury: -REBEL_ACTIONS.clear.treasury, stability: -0.5 } }, source('clear'));
      r.casualties += Math.round(power * 12);
      if (r.peace) {
        // 和平進程中只打分裂派系。
        r.splinter = round(clamp(r.splinter - power * 0.6));
        done('splinter-hit');
      } else {
        r.strength = round(clamp(r.strength - power * 0.5));
        hitBiggest(state, -power * 1.2);
        r.fronts = r.fronts.filter((f) => f.control > 0.5);
        r.grievance = round(clamp(r.grievance + 4));
        done('cleared');
      }
      r.harm = round(clamp(r.harm + 2 + roll(state) * 5));
      if (roll(state) < harmRisk(state)) { r.until.atrocity = month; done('atrocity'); }
      break;
    }
    case 'hearts':
      apply(state, { effects: { treasury: -REBEL_ACTIONS.hearts.treasury }, reactions: { rural: 0.5 } }, source('hearts'));
      r.until.hearts = Math.max(r.until.hearts ?? month, month) + REBEL_ACTIONS.hearts.months;
      r.grievance = round(clamp(r.grievance - 2));
      done('hearts');
      break;
    case 'talks':
      if (!r.peace) {
        if (roll(state) < peaceOdds(state)) {
          startPeace(state);
          apply(state, { effects: { trust: 1 } }, source('ceasefire'));
          done('ceasefire');
        } else {
          r.until.talks = month + TALKS_GAP - 1;
          done('refused');
        }
      } else {
        Object.assign(r.peace, { stage: 2, since: month, due: month + STAGE_MONTHS.agreement });
        done('agreement');
      }
      break;
    case 'mediate': {
      const power = mediatorPower(state);
      r.until.mediator = month + REBEL_ACTIONS.mediate.months;
      shiftRelation(state, power, 2);
      prestige(state, 1);
      done(`mediator-${power}`);
      break;
    }
    case 'amnesty':
      apply(state, { effects: { treasury: -REBEL_ACTIONS.amnesty.treasury, trust: -0.5 }, reactions: { public: -1 } }, source('amnesty'));
      if (r.peace && r.peace.stage >= 3) { r.strength = round(clamp(r.strength - 6)); r.splinter = round(clamp(r.splinter - 3)); }
      else r.strength = round(clamp(r.strength - (r.flags.amnesty ? 6 : 4) - r.grievance / 25));
      r.grievance = round(clamp(r.grievance - 3));
      scheduleChallenge(state);
      done('amnesty');
      break;
  }
  politics.bulletins.push(...news);
  return state;
}

// ---- 給本體用的係數 ----

/** 叛軍占據的國土太大，軍方覺得政府守不住國家：政變的機率變高。軍方忠誠低時更危險。沒開時是 1。 */
export function rebelCoupFactor(state: GameState): number {
  const r = state.ext?.rebels;
  if (!r || !isOn(state) || r.ended !== null) return 1;
  const full = fullFronts(r);
  return 1 + heldShare(state) / 30 + (full >= COLLAPSE ? 0.8 + (signal(state, 'loyalty') < 45 ? 1.2 : 0) : 0);
}
/** 選戰在一個選區的效果：叛軍控制越多，候選人越難進去。沒開時是 1。 */
export function rebelReach(state: GameState, district: string): number {
  const r = state.ext?.rebels;
  if (!r || !isOn(state)) return 1;
  const f = r.fronts.find((x) => x.id === district);
  return f ? 1 - (f.control / 100) * 0.8 : 1;
}

export const REBELS_DLC: DlcModule = {
  create, enact, monthly, eligible, choices,
  signals: (state) => ({ rebelControl: round(heldShare(state)) }),
};

/** 和平進程的階段，給面板用。 */
export const stageOf = (p: PeaceProcess | null) => p?.stage ?? 0;
