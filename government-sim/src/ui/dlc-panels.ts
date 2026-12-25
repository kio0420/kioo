import { h } from '../../../src/ui/dom';
import {
  armsAct, armsBlock, attackStrength, BRANCHES, cohesion, distance, leanOf, salienceBlock, SALIENCE, tuneSalience, WORKS, DECLARE, RIVALRY_ACTIONS, rivalryAct, rivalryBlock, INTEL_OPS, intelAct, intelBlock, intelMoves, OVERSIGHT, oversightBlock, REPLACE_CHIEF, replaceBlock, replaceChief, rewriteBlock, rewriteBrief, setOversight, transparency, deterrence, foeEstimate, GOAL_LINE, GOALS, GUARD_CAPITAL, OFFICE_ACTIONS, officeAct, officeBlock, officeMoves, ourForce, PROJECTS, RESIZE,
  resizeOffice, setModern, TALKS, talksOdds, totalForce, warAct, warBlock, districtName, LOCAL_ACTION_IDS, LOCAL_MOVES, localAct, localBlock, partyBloc, partySeats, referendumLine, referendumYes, strongRegions,
  anchorInflation, BANK_MOVES, bankAct, bankBlock, imfTerms, rateWish, REGIMES, regimeWait, STANCES, TERM,
  CENSUS_ACTIONS, CENSUS_MOVES, censusAct, censusBlock, foreignShare, MAX_QUOTA, NATIVIST_PARTY, nativistExists, pensionNet, QUOTAS, retireCapital, retireWait, shiftingGroups, totalInflow, workforce, yearsLeft,
  clearPower, COLLAPSE, districtLabel, FULL, fullFronts, harmRisk, heldShare, peaceOdds, peaceVoteYes, poverty, REBEL_ACTIONS, REBEL_MOVES, rebelAct, rebelBlock, repression, STAGE_MONTHS,
  benchLean, confirmOdds, COURT_ACTIONS, COURT_MOVES, courtAct, courtBlock, expectedVotes, overrideLine, packOdds, quorum, sitting, strikeLine, vacancies,
  brokerDistricts, CAPTURE, CAPTURE_LINE, CRIME_MOVES, crimeAct, crimeBlock, crimeTarget, crimeWait, effectivePolice, exceptionCapital, inException, sweepPower, worstDistricts,
  avgDebt, bestPartner, breakupCapital, CHAEBOL, CHAMPION_SECTORS, chaebolIndex, DEVELOP_MOVES, developAct, developBlock, developWait, fragility, isChaebol, MAX_CHAMPIONS, MAX_PLANS, PLAN_SPECS as DEV_PLAN_SPECS, PLAN_TYPES,
  buildCapital, carbonOf, demandNow, effective, ENERGY_MOVES, energyAct, energyBlock, fuelImport, importCost, MAX_BUILDS, nuclearOk, PLANT_SPECS, PLANTS, powerCost, RETIRABLE, reserveMargin, saveWait, shareOf, subsidyCost,
} from '../engine';
import type { CrimeAction, CrimeBlock, CrimeFlag, DevelopAction, DevelopBlock, DevelopFlag, PlanType, SectorId, PowerId, RebelAction, RebelBlock, RebelFlag, CourtAction, CourtBlock, CourtFlag, CensusAction, CensusBlock, CensusFlag, ArmsAction, ArmsFlag, BankAction, BankBlock, BankFlag, EnergyAction, EnergyBlock, EnergyFlag, PlantType, CultureFlag, GameState, GroupId, IntelFlag, LocalFlag, OfficeFlag, RivalryFlag, WarAction, WarFlag } from '../engine';
import { isBlind } from './blind';
import { POLICY_BY_ID } from './content';
import { meter } from './desk';
import { CRIME_ACTION_TEXT, CRIME_FLAG_NAMES, DEVELOP_ACTION_TEXT, DEVELOP_FLAG_NAMES, PLAN_NAMES, PLAN_NOTES, SECTOR_WORDS, REBEL_ACTION_TEXT, REBEL_FLAG_NAMES, STAGE_NAMES, chineseNumber, COURT_ACTION_TEXT, COURT_FLAG_NAMES, LEAN_WORDS, BONUS_NAMES, CENSUS_ACTION_TEXT, CENSUS_FLAG_NAMES, QUOTA_LEVELS, QUOTA_NAMES, ENERGY_ACTION_TEXT, ENERGY_FLAG_NAMES, PLANT_NAMES, SUBSIDY_NAMES, BANK_ACTION_TEXT, BANK_FLAG_NAMES, REGIME_NAMES, REGIME_NOTES, STANCE_NAMES, AUTONOMY_NAMES, LOCAL_ACTION_TEXT, LOCAL_FLAG_NAMES, ARMS_FLAG_NAMES, ATTACK_NAMES, CULTURE_FLAG_NAMES, WORK_NAMES, BRANCH_NAMES, enemyName, ISSUE_NAMES, RIVALRY_ACTION_TEXT, RIVALRY_FLAG_NAMES, INTEL_FLAG_NAMES, INTEL_OP_TEXT, OVERSIGHT_NAMES, GUARD_NAMES, OFFICE_ACTION_TEXT, OFFICE_FLAG_NAMES, PROJECT_NAMES, RUNG_NAMES, WAR_FLAG_NAMES, WAR_GOAL_NAMES } from './dlc-text';
import { GROUP_NAMES, POWER_NAMES } from './labels';

const num = (n: number) => (isBlind() ? '' : ` ${Math.round(n)}`);
const level = (n: number) => (n >= 70 ? '很高' : n >= 50 ? '中等' : n >= 30 ? '偏低' : '很低');
const tone = (n: number, bad = 35, warn = 50) => (n < bad ? 'bad' : n < warn ? 'warn' : 'good');
const line = (name: string, value: string, cls = '') => h('div', { class: 'now-line' }, h('strong', null, name), h('span', { class: cls }, value));

/** 軍備擴張：預算、兵種、整備、軍購專案、軍方忠誠與政變防範。放在外交分頁。 */
export function armsPanel(state: GameState, update: (next: GameState) => void): HTMLElement {
  const a = state.ext!.arms!;
  const force = totalForce(a);
  const flags = (Object.keys(a.flags) as ArmsFlag[]).map((f) => ARMS_FLAG_NAMES[f]);
  const draft = a.flags.volunteer ? '募兵制' : a.flags.selective ? '選擇性徵兵' : '徵兵制';
  const button = (action: ArmsAction, label: string, note: string) => {
    const block = armsBlock(state, action);
    return h('button', { type: 'button', class: 'chip', id: `arms-${action}`, disabled: block !== null, onclick: () => update(armsAct(state, action)) },
      label, h('small', null, block === 'done' ? '這個月調過了' : block === 'limit' ? '已到上下限' : block === 'capital' ? '政治資本不足' : note));
  };
  const active = a.projects.filter((p) => !p.done);
  return h('section', { class: 'sheet dlc-panel', id: 'arms-panel' }, h('h2', null, '軍備擴張'),
    h('ul', { class: 'media' },
      h('li', null, line('總戰力', `${level(force)}${num(force)}`), meter(force, tone(force)),
        h('p', { class: 'hint' }, `鄰國戰力${level(a.rival)}${num(a.rival)}。你加多少，它也跟著加。`)),
      h('li', null, line('嚇阻', `${level(deterrence(a))}${num(deterrence(a))}`), meter(deterrence(a), tone(deterrence(a), 30, 50)),
        h('p', { class: 'hint' }, '嚇阻高，敵視的強權比較不會製造軍事威脅，威脅來了也比較快化解。卡在中間最危險。')),
      h('li', null, line('整備度', `${level(a.readiness)}${num(a.readiness)}`), meter(a.readiness, tone(a.readiness)),
        h('p', { class: 'hint' }, '只買不練，帳面戰力很高，實戰打很大的折。')),
      h('li', null, line('軍方忠誠', `${level(a.loyalty)}${num(a.loyalty)}`, a.loyalty < 40 ? 'no' : ''), meter(a.loyalty, tone(a.loyalty, 40, 55)),
        h('p', { class: 'hint' }, `政變防範：${GUARD_NAMES[a.guard]}。防範越嚴越不會政變，但戰力打折。`)),
      h('li', null, line('軍工複合體', `${level(a.industry)}${num(a.industry)}`), h('p', { class: 'hint' }, '越大，砍軍費時企業主與勞工越不滿。')),
      h('li', null, line('兵役', draft), flags.length > 0 && h('p', { class: 'hint' }, `施行中：${flags.join('、')}`))),

    h('h3', null, '兵種'),
    h('ul', { class: 'media' }, BRANCHES.map((b) => h('li', null, line(BRANCH_NAMES[b], `${level(a.branches[b])}${num(a.branches[b])}`), meter(a.branches[b], tone(a.branches[b]))))),

    h('h3', null, `國防預算第 ${a.budget} 級`),
    h('p', { class: 'hint' }, `每級每月花一點國庫，3 級和現在差不多。預算的 ${a.modern}% 拿去買新裝備，其餘拿去訓練與維修。`),
    h('div', { class: 'seg' }, button('budget-up', '加國防預算', '每月調一次'), button('budget-down', '減國防預算', '每月調一次'),
      ...[[30, '整備優先'], [50, '各半'], [70, '現代化優先']].map(([n, name]) => h('button', {
        type: 'button', class: 'chip', id: `arms-modern-${n}`, 'aria-pressed': String(a.modern === n), onclick: () => update(setModern(state, n as number)),
      }, name, h('small', null, `新裝備 ${n}%`)))),
    h('div', { class: 'seg' }, button('guard-up', '加強政變防範', `資本 −${GUARD_CAPITAL.up}`), button('guard-down', '放寬政變防範', `資本 −${GUARD_CAPITAL.down}`)),

    h('h3', null, '軍購專案'),
    active.length === 0 ? h('p', { class: 'hint' }, '沒有進行中的專案。軍購卡會出現在提案裡。')
      : h('ul', { class: 'media' }, active.map((p) => h('li', null, line(PROJECT_NAMES[p.id], `第 ${p.due} 個月完成${p.delays ? `，延宕 ${p.delays} 次` : ''}`, p.delays ? 'no' : ''),
        h('p', { class: 'hint' }, `${PROJECTS[p.id].domestic ? '國造' : `向${POWER_NAMES[p.supplier!]}外購`}，每月國庫 −${PROJECTS[p.id].monthly}。`)))));
}

/** 總統／總理府秘書室：規模、繞道、怨氣、揣摩、曝險、幕僚與每月行動。放在內閣分頁。 */
export function officePanel(state: GameState, update: (next: GameState) => void): HTMLElement {
  const o = state.ext!.office!;
  const moves = officeMoves(o);
  const left = Math.max(0, moves - o.used.length);
  const flags = (Object.keys(o.flags) as OfficeFlag[]).map((f) => OFFICE_FLAG_NAMES[f]);
  const bills = state.proposals.map((id) => POLICY_BY_ID.get(id)).filter((p) => p && p.tier !== 'measure');
  const action = (id: (typeof OFFICE_ACTIONS)[number], target?: string, label?: string) => {
    const block = officeBlock(state, id, target);
    return h('button', { type: 'button', class: 'chip', id: `office-${id}${target ? `-${target}` : ''}`, disabled: block !== null, onclick: () => update(officeAct(state, id, target)) },
      label ?? OFFICE_ACTION_TEXT[id].name, h('small', null, block === 'used' ? '這個月用過了' : block === 'moves' ? '行動用完了' : block === 'target' ? '現在用不到' : '用掉一次行動'));
  };
  return h('section', { class: 'sheet dlc-panel', id: 'office-panel' }, h('h2', null, '總統／總理府秘書室'),
    h('p', { class: 'hint' }, `規模第 ${o.size} 級（上限 ${o.cap}），本月還有 ${left} 次行動。繞過內閣和國會很有效率，但怨氣、醜聞與幕僚的野心都會累積；醜聞走到底，國會可能彈劾你。`),
    h('ul', { class: 'media' },
      h('li', null, line('繞道程度', `${level(o.bypass)}${num(o.bypass)}`, o.bypass > 50 ? 'no' : ''), meter(o.bypass, o.bypass > 50 ? 'bad' : o.bypass > 30 ? 'warn' : 'good')),
      h('li', null, line('官僚怨氣', `${level(o.resentment)}${num(o.resentment)}`, o.resentment > 70 ? 'no' : ''), meter(o.resentment, o.resentment > 70 ? 'bad' : o.resentment > 45 ? 'warn' : 'good'),
        h('p', { class: 'hint' }, '怨氣讓部長的效果打折，太高時部會會洩密。')),
      h('li', null, line('揣摩度', `${level(o.flattery)}${num(o.flattery)}`), meter(o.flattery, o.flattery > 70 ? 'bad' : o.flattery > 45 ? 'warn' : 'good'),
        h('p', { class: 'hint' }, '官僚主動迎合，法案比較好過；太高時會有人改寫公文。')),
      h('li', null, line('醜聞曝險', `${level(o.exposure)}${num(o.exposure)}`, o.exposure > 60 ? 'no' : ''), meter(o.exposure, o.exposure > 60 ? 'bad' : o.exposure > 35 ? 'warn' : 'good'),
        h('p', { class: 'hint' }, '自由越高、國會越強，越容易被揭露。')),
      flags.length > 0 && h('li', null, line('施行中', flags.join('、')))),

    h('h3', null, '核心幕僚'),
    h('ul', { class: 'media' }, o.aides.map((aide) => h('li', null,
      line(`${{ chief: '幕僚長', secretary: '秘書長', adviser: '國安顧問' }[aide.role]}${aide.name}`, isBlind() ? '' : `忠誠 ${aide.loyalty}、野心 ${aide.ambition}`, aide.ambition > aide.loyalty ? 'no' : '')))),

    h('h3', null, '本月行動'),
    h('ul', { class: 'media' }, OFFICE_ACTIONS.filter((id) => id !== 'direct').map((id) => h('li', null, h('p', { class: 'hint' }, OFFICE_ACTION_TEXT[id].note), action(id)))),
    h('h3', null, OFFICE_ACTION_TEXT.direct.name),
    h('p', { class: 'hint' }, OFFICE_ACTION_TEXT.direct.note),
    bills.length === 0 ? h('p', { class: 'hint' }, '這個月沒有可以直達的法案。') : h('div', { class: 'seg' }, bills.map((p) => action('direct', p!.id, p!.title))),
    h('div', { class: 'seg' },
      h('button', { type: 'button', class: 'chip', id: 'office-grow', disabled: o.size >= o.cap || state.politics!.capital < RESIZE.capital, onclick: () => update(resizeOffice(state, 1)) }, '擴編秘書室', h('small', null, `資本 −${RESIZE.capital}，每級每月國庫 −0.5`)),
      h('button', { type: 'button', class: 'chip', id: 'office-shrink', disabled: o.size <= 1 || state.politics!.capital < RESIZE.capital, onclick: () => update(resizeOffice(state, -1)) }, '縮編秘書室', h('small', null, `資本 −${RESIZE.capital}`))));
}

/** 對外戰爭：邊境緊張、開戰、升降級、戰爭目標、和談，以及戰爭得失的領土。放在外交分頁。 */
export function warPanel(state: GameState, update: (next: GameState) => void): HTMLElement {
  const w = state.ext!.war!;
  const war = w.war;
  const flags = (Object.keys(w.flags) as WarFlag[]).map((f) => WAR_FLAG_NAMES[f]);
  const NOTES: Record<string, string> = { done: '這個月調過了', limit: '已到上下限', capital: '政治資本不足', tension: '邊境還沒那麼緊張', wait: `每 ${TALKS.gap} 個月一次`, unavailable: '現在不行' };
  const button = (action: WarAction, label: string, note: string) => {
    const block = warBlock(state, action);
    return h('button', { type: 'button', class: 'chip', id: `war-${action}`, disabled: block !== null, onclick: () => update(warAct(state, action)) }, label, h('small', null, block ? NOTES[block] : note));
  };
  const land = [
    ...w.gained.map((t) => h('li', null, line(t.name, `新領土，反抗${level(t.resistance)}${num(t.resistance)}`, t.resistance > 60 ? 'no' : ''), meter(t.resistance, t.resistance > 60 ? 'bad' : t.resistance > 35 ? 'warn' : 'good'),
      h('p', { class: 'hint' }, '居民大多傾向在野。反抗每月花國庫和穩定。'))),
    ...(w.lost.length > 0 ? [h('li', null, line('失去的選區', `${w.lost.length} 個`, 'no'), h('p', { class: 'hint' }, `收復失土的運動${level(w.revanch)}${num(w.revanch)}，軍公教每月不滿。`))] : []),
  ];
  const head = war
    ? [
      h('p', { class: 'hint' }, `正在和${enemyName(war.enemy)}作戰，目標是「${WAR_GOAL_NAMES[war.goal]}」：戰線推到 ${GOAL_LINE[war.goal]} 並守住三個月就算贏。被壓到 −55 以下三個月，對方會開條件；全面戰爭被打到 −85，只能投降。`),
      h('ul', { class: 'media' },
        h('li', null, line('階段', RUNG_NAMES[war.rung], war.rung >= 3 ? 'no' : ''), h('p', { class: 'hint' }, '外交施壓、封鎖、有限衝突、全面戰爭。升得越高，推得越快，戰費與傷亡也越重。')),
        h('li', null, line('戰線', `${war.front >= 0 ? '我方推進' : '我方後退'}${isBlind() ? '' : ` ${Math.round(Math.abs(war.front))}`}`, war.front < 0 ? 'no' : 'ok'), meter((war.front + 100) / 2, war.front < -30 ? 'bad' : war.front < 10 ? 'warn' : 'good'),
          h('p', { class: 'hint' }, '推得越深，補給線越長，戰力打折越多。')),
        h('li', null, line('雙方戰力', isBlind() ? `我方${level(ourForce(state))}` : `我方 ${Math.round(ourForce(state))}，敵方估計 ${foeEstimate(state).join(' 到 ')}`),
          h('p', { class: 'hint' }, '敵方的真實戰力看不到，只有估計區間。雙方都容易高估自己。')),
        h('li', null, line('傷亡', `${war.casualties.toLocaleString()} 人`), line('厭戰', `${level(w.weariness)}${num(w.weariness)}`, w.weariness > 40 ? 'no' : ''), meter(w.weariness, w.weariness > 50 ? 'bad' : w.weariness > 30 ? 'warn' : 'good'),
          h('p', { class: 'hint' }, '厭戰跟著傷亡上升，前期升最快，會拖垮信任與穩定。'))),
      h('div', { class: 'seg' }, button('escalate', '升級', '對方可能跟著升'), button('deescalate', '降級', '每月調一次')),
      h('div', { class: 'seg' }, button('goal-up', '放大目標', '敵人更拚命'), button('goal-down', '縮小目標', '信任 −3，被罵辜負犧牲者'),
        button('talks', '提議和談', isBlind() ? `資本 −${TALKS.capital}` : `成功約 ${Math.round(talksOdds(state) * 100)}%，資本 −${TALKS.capital}`)),
    ]
    : [
      h('ul', { class: 'media' },
        h('li', null, line('邊境緊張', `${level(w.tension)}${num(w.tension)}`, w.tension > 60 ? 'no' : ''), meter(w.tension, w.tension > 60 ? 'bad' : w.tension > 40 ? 'warn' : 'good'),
          h('p', { class: 'hint' }, `敵視的強權、停戰不簽約和收復失土的運動會讓邊境越來越緊張；嚇阻壓得住。太緊張時，邊境會出事。${w.truces ? `目前有 ${w.truces} 次停戰沒有簽約。` : ''}`)),
        h('li', null, line('厭戰', `${level(w.weariness)}${num(w.weariness)}`), h('p', { class: 'hint' }, `歷來傷亡 ${w.casualties.toLocaleString()} 人。`))),
      h('h3', null, '開戰'),
      h('p', { class: 'hint' }, `邊境緊張到 ${DECLARE.tension} 以上，或有軍事威脅的危機時才能開戰，從外交施壓開始。目標越大，需要的戰力越多。`),
      h('div', { class: 'seg' }, GOALS.map((goal) => button(`declare-${goal}`, WAR_GOAL_NAMES[goal], `目標線 ${GOAL_LINE[goal]}，資本 −${DECLARE.capital}`))),
    ];
  return h('section', { class: 'sheet dlc-panel', id: 'war-panel' }, h('h2', null, '對外戰爭'), ...head,
    flags.length > 0 && h('p', { class: 'hint' }, `施行中：${flags.join('、')}`),
    land.length > 0 && [h('h3', null, '領土'), h('ul', { class: 'media' }, land)]);
}

/** 情報及調查局：能力、準確度、曝光、自主、首長、監督、每月簡報與行動。放在內閣分頁。 */
export function intelPanel(state: GameState, update: (next: GameState) => void): HTMLElement {
  const i = state.ext!.intel!;
  const left = Math.max(0, intelMoves(i) - i.used.length);
  const flags = (Object.keys(i.flags) as IntelFlag[]).map((f) => INTEL_FLAG_NAMES[f]);
  const NOTES: Record<string, string> = { used: '這個月做過了', moves: '行動用完了', oversight: '監督太嚴，做不了', unavailable: '現在不行' };
  const brief = i.brief;
  const tenure = state.month - i.chief.since;
  const tune = (delta: 1 | -1, label: string) => {
    const block = oversightBlock(state, delta);
    return h('button', { type: 'button', class: 'chip', id: `intel-oversight-${delta > 0 ? 'up' : 'down'}`, disabled: block !== null, onclick: () => update(setOversight(state, delta)) },
      label, h('small', null, block === 'limit' ? '已到上下限' : block === 'wait' ? `每 ${OVERSIGHT.gap} 個月調一次` : block === 'capital' ? '政治資本不足' : `資本 −${OVERSIGHT.capital}`));
  };
  const rewrite = rewriteBlock(state);
  const replace = replaceBlock(state);
  return h('section', { class: 'sheet dlc-panel', id: 'intel-panel' }, h('h2', null, '情報及調查局'),
    h('p', { class: 'hint' }, `監督：${OVERSIGHT_NAMES[i.oversight]}。本月還能做 ${left} 項行動。看得越清楚，越要小心它變成你控制不了的權力。`),
    h('ul', { class: 'media' },
      h('li', null, line('情報能力', `${level(i.capacity)}${num(i.capacity)}`), meter(i.capacity, tone(i.capacity))),
      h('li', null, line('報告準確度', `${level(i.accuracy)}${num(i.accuracy)}`, i.accuracy < 45 ? 'no' : ''), meter(i.accuracy, tone(i.accuracy, 45, 60)),
        h('p', { class: 'hint' }, '改寫或退回不喜歡的報告，之後的報告會越來越不準。')),
      h('li', null, line('看得多清楚', `${level(transparency(state))}${num(transparency(state))}`), h('p', { class: 'hint' }, '戰爭的敵情估計與和談都會用到。')),
      h('li', null, line('曝光風險', `${level(i.exposure)}${num(i.exposure)}`, i.exposure > 50 ? 'no' : ''), meter(i.exposure, i.exposure > 50 ? 'bad' : i.exposure > 30 ? 'warn' : 'good'),
        h('p', { class: 'hint' }, '每次行動都會加，每月消退；太高會有吹哨者。')),
      h('li', null, line('自主程度', `${level(i.autonomy)}${num(i.autonomy)}`, i.autonomy > 70 ? 'no' : ''), meter(i.autonomy, i.autonomy > 70 ? 'bad' : i.autonomy > 50 ? 'warn' : 'good'),
        h('p', { class: 'hint' }, '超過 70，情報局會自己出手，包括對付你。')),
      h('li', null, line(`首長${i.chief.name}`, `任期 ${tenure} 個月`),
        h('p', { class: 'hint' }, isBlind() ? `能力${level(i.chief.ability)}，忠誠${level(i.chief.loyalty)}，野心${level(i.chief.ambition)}。` : `能力 ${i.chief.ability}，忠誠 ${Math.round(i.chief.loyalty)}，野心 ${Math.round(i.chief.ambition)}。任期越長，檔案越多。`))),
    brief && [h('h3', null, '本月簡報'),
      h('p', { class: 'finding' }, isBlind()
        ? `情報局說：民意${brief.support >= 50 ? '還撐得住' : '偏弱'}，政變${brief.coup > 0.02 ? '有跡象' : '沒有跡象'}，外部威脅${level(brief.threat)}。`
        : `情報局估計支持度 ${brief.support.toFixed(1)}%，政變機率約 ${(brief.coup * 100).toFixed(1)}%，外部威脅${level(brief.threat)}。準確度越低，離真相越遠。`),
      h('button', { type: 'button', class: 'plain', id: 'intel-rewrite', disabled: rewrite !== null, onclick: () => update(rewriteBrief(state)) },
        rewrite === 'done' ? '這份報告已經改過了' : '退回報告，要他們改寫（信任 +1，之後的報告更不準）')],
    h('h3', null, '行動'),
    h('div', { class: 'seg two' }, INTEL_OPS.map((op) => {
      const block = intelBlock(state, op);
      return h('button', { type: 'button', class: 'chip', id: `intel-${op}`, disabled: block !== null, onclick: () => update(intelAct(state, op)) },
        INTEL_OP_TEXT[op].name, h('small', null, block ? NOTES[block] : INTEL_OP_TEXT[op].note));
    })),
    h('h3', null, '監督與人事'),
    h('div', { class: 'seg' }, tune(1, '加強監督'), tune(-1, '放寬監督'),
      h('button', { type: 'button', class: 'chip', id: 'intel-replace', disabled: replace !== null, onclick: () => update(replaceChief(state)) },
        '撤換首長', h('small', null, replace === 'capital' ? '政治資本不足' : `資本 −${REPLACE_CHIEF.capital}，檔案多時他可能不肯交`))),
    flags.length > 0 && h('p', { class: 'hint' }, `施行中：${flags.join('、')}`));
}

/** 政黨對決：黨庫、組織力、議題所有權、在野黨的攻勢與黨主席、友黨的心情，以及每月一項黨務。放在國會分頁。 */
export function rivalryPanel(state: GameState, update: (next: GameState) => void): HTMLElement {
  const r = state.ext!.rivalry!;
  const flags = (Object.keys(r.flags) as RivalryFlag[]).map((f) => RIVALRY_FLAG_NAMES[f]);
  const NOTES: Record<string, string> = { used: '這個月已經做過黨務', capital: '政治資本不足', funds: '黨庫不夠', ally: '現在沒有友黨', dirt: '情報局沒有黑資料', unavailable: '現在不行' };
  const owned = Object.entries(r.own).filter(([, n]) => Math.abs(n) >= 5).sort((a, b) => b[1] - a[1]);
  const pair = (name: string, a: number, b: number) => h('li', null, line(name, isBlind() ? (a >= b ? '我方領先' : '在野黨領先') : `我方 ${Math.round(a)}，在野黨 ${Math.round(b)}`, a < b ? 'no' : 'ok'),
    meter(a, a < b ? 'warn' : 'good'));
  const target = r.attack === 'target' || r.attack === 'issue' ? r.lastWin.map((g) => GROUP_NAMES[g]).join('、') : '';
  return h('section', { class: 'sheet dlc-panel', id: 'rivalry-panel' }, h('h2', null, '政黨對決'),
    r.underground
      ? h('p', { class: 'warning' }, '在野黨已經轉入地下。它不能公開出招，但民怨會走上街頭，革命的風險大幅上升。')
      : h('p', { class: 'hint' }, `在野黨主席${r.chair.name}的聲望${level(r.chair.fame)}${num(r.chair.fame)}。這個月的攻勢：${ATTACK_NAMES[r.attack]}${target ? `（${target}）` : ''}，強度${level(attackStrength(state) * 50)}。它記得你上次靠誰贏。`),
    h('ul', { class: 'media' },
      pair('黨庫', r.funds.ruling, r.funds.opposition),
      pair('組織力', r.org.ruling, r.org.opposition),
      h('li', null, line('企業捐款集中度', `${level(r.donors)}${num(r.donors)}`, r.donors > 60 ? 'no' : ''), h('p', { class: 'hint' }, '越集中，推企業不喜歡的政策時黨庫掉得越多，也越容易爆獻金醜聞。')),
      h('li', null, line('對手的黑資料', `${level(r.dossier)}${num(r.dossier)}`, r.dossier > 40 ? 'no' : ''), h('p', { class: 'hint' }, '在野黨會留到選前才丟出來。')),
      state.parties.ally.seats > 0 && h('li', null, line('友黨的心情', `${level(r.ally.mood)}${num(r.ally.mood)}`, r.ally.mood < 30 ? 'no' : ''), meter(r.ally.mood, tone(r.ally.mood, 25, 45)),
        h('p', { class: 'hint' }, `${r.ally.demand ? `友黨要你推${ISSUE_NAMES[r.ally.demand] ?? ''}政策。` : ''}心情太低，友黨會倒戈；執政陣營掉到過半以下就要提前改選。`))),
    owned.length > 0 && [h('h3', null, '議題所有權'), h('p', { class: 'hint' }, `${owned.map(([k, n]) => `${ISSUE_NAMES[k] ?? k}${n > 0 ? '是你的強項' : '是在野黨的強項'}`).join('，')}。議題被炒熱時，擁有它的政黨占上風。${r.hot ? `這個月最熱的是${ISSUE_NAMES[r.hot] ?? r.hot}。` : ''}`)],
    h('h3', null, '黨務（每月一項）'),
    h('div', { class: 'seg two' }, RIVALRY_ACTIONS.map((action) => {
      const block = rivalryBlock(state, action);
      return h('button', { type: 'button', class: 'chip', id: `rivalry-${action}`, disabled: block !== null, onclick: () => update(rivalryAct(state, action)) },
        RIVALRY_ACTION_TEXT[action].name, h('small', null, block ? NOTES[block] : RIVALRY_ACTION_TEXT[action].note));
    })),
    flags.length > 0 && h('p', { class: 'hint' }, `施行中：${flags.join('、')}`));
}

const cultureWord = (n: number) => (n <= -50 ? '很傳統' : n <= -15 ? '偏傳統' : n < 15 ? '中間' : n < 50 ? '偏多元' : '很多元');
/** 國內文化設計工程：政府文化立場、各群體兩個世代的文化傾向、議題熱度、反彈、凝聚度、軟實力與文化工程。放在社會分頁。 */
export function culturePanel(state: GameState, update: (next: GameState) => void): HTMLElement {
  const c = state.ext!.culture!;
  const flags = (Object.keys(c.flags) as CultureFlag[]).map((f) => CULTURE_FLAG_NAMES[f]);
  const unity = cohesion(state);
  const block = salienceBlock(state);
  const tune = (up: boolean, label: string) => h('button', { type: 'button', class: 'chip', id: `culture-${up ? 'heat' : 'cool'}`, disabled: block !== null, onclick: () => update(tuneSalience(state, up)) },
    label, h('small', null, block === 'done' ? '這個月調過了' : block === 'capital' ? '政治資本不足' : `資本 −${SALIENCE.capital}`));
  const rows = (Object.entries(c.groups) as [GroupId, { old: number; young: number }][]).filter(([g]) => state.groups[g]);
  const active = c.works.filter((w) => !w.done);
  return h('section', { class: 'sheet dlc-panel', id: 'culture-panel' }, h('h2', null, '國內文化設計工程'),
    h('p', { class: 'hint' }, `政府的文化立場：${cultureWord(c.stance)}${num(c.stance)}。文化政策主要改變年輕世代，年長者慢慢被取代，效果要兩三屆才看得清楚；推得太快，反對的一方反而更團結。`),
    h('ul', { class: 'media' },
      h('li', null, line('凝聚度', `${level(unity)}${num(unity)}`, unity < 40 ? 'no' : ''), meter(unity, tone(unity, 40, 55)), h('p', { class: 'hint' }, '高時抗議少、戰時厭戰升得慢；低時在野黨會打文化戰。')),
      h('li', null, line('議題熱度', `${level(c.salience)}${num(c.salience)}`, c.salience > 50 ? 'no' : ''), meter(c.salience, c.salience > 50 ? 'bad' : c.salience > 30 ? 'warn' : 'good'),
        h('p', { class: 'hint' }, '熱度高時，群體改用文化軸投票：離政府立場越遠的群體，支持掉得越多。')),
      h('li', null, line('反彈', `${level(c.backlash)}${num(c.backlash)}`, c.backlash > 40 ? 'no' : ''), meter(c.backlash, c.backlash > 50 ? 'bad' : c.backlash > 25 ? 'warn' : 'good'),
        h('p', { class: 'hint' }, '一年內同方向推得越多、手段越強制，越高。')),
      h('li', null, line('軟實力', `${level(c.softPower)}${num(c.softPower)}`), h('p', { class: 'hint' }, '開著外交強化時，每月加國際聲望。'))),
    h('h3', null, '各群體的文化傾向'),
    h('ul', { class: 'media' }, rows.map(([g, x]) => h('li', null, line(GROUP_NAMES[g], `${cultureWord(leanOf(g, x))}${isBlind() ? '' : `，離政府 ${Math.round(distance(state, g))}`}`, distance(state, g) > 60 ? 'no' : ''),
      h('p', { class: 'hint' }, `年長世代${cultureWord(x.old)}，年輕世代${cultureWord(x.young)}。`)))),
    active.length > 0 && [h('h3', null, '進行中的文化工程'), h('ul', { class: 'media' }, active.map((w) => h('li', null, line(WORK_NAMES[w.id], `第 ${w.due} 個月完成`), h('p', { class: 'hint' }, `每月國庫 −${WORKS[w.id].monthly}。`))))],
    h('h3', null, '議題熱度'),
    h('div', { class: 'seg' }, tune(true, '炒熱文化議題'), tune(false, '替文化議題降溫')),
    flags.length > 0 && h('p', { class: 'hint' }, `施行中：${flags.join('、')}`));
}

const BLOC_WORDS = { ruling: '執政黨', ally: '執政聯盟', opposition: '最大在野黨', minor: '在野' } as const;
/** 地方分權與分離運動：各地的認同、自治、要求與怨氣，公投與中央接管。放在地方分頁。 */
export function localPanel(state: GameState, update: (next: GameState) => void): HTMLElement {
  const l = state.ext!.local!;
  const strong = [...strongRegions(state)].sort((a, b) => b.identity - a.identity);
  const others = l.regions.length - strong.length;
  const flags = (Object.keys(l.flags) as LocalFlag[]).map((f) => LOCAL_FLAG_NAMES[f]);
  const bloc = partyBloc(state);
  const seats = partySeats(state);
  const NOTES = { done: '這個月處理過了', capital: '政治資本不足', unavailable: '不能做', limit: '' } as const;
  const button = (id: string, action: (typeof LOCAL_ACTION_IDS)[number]) => {
    const block = localBlock(state, id, action);
    return block !== 'limit' && h('button', { type: 'button', class: 'chip', id: `local-${action}-${id}`, disabled: block !== null, onclick: () => update(localAct(state, id, action)) },
      LOCAL_ACTION_TEXT[action].name, h('small', null, block ? NOTES[block] : LOCAL_ACTION_TEXT[action].note));
  };
  const lost = l.left.map((id) => districtName(state, id)).filter(Boolean);
  return h('section', { class: 'sheet dlc-panel', id: 'local-panel' }, h('h2', null, '地方分權'),
    h('p', { class: 'hint' }, `讓步給一個地方，其他有認同的地方也會跟著要；拒絕和接管能拖時間，但怨氣會累積。准許公投就可能失去一個選區，失去兩個，國家分裂。每月最多處理 ${LOCAL_MOVES} 個地方。`),
    h('ul', { class: 'media' },
      h('li', null, line('武裝化的風險', `${level(l.unrest)}${num(l.unrest)}`, l.unrest > 40 ? 'no' : ''), meter(l.unrest, l.unrest > 50 ? 'bad' : l.unrest > 25 ? 'warn' : 'good'),
        h('p', { class: 'hint' }, '怨氣太深、被拒絕太多次，分離運動會轉入地下。超過一半時每月拖累穩定。')),
      h('li', null, line('地方自治聯盟', bloc ? `${seats} 席，${BLOC_WORDS[bloc]}` : '沒有席次'), h('p', { class: 'hint' }, '各地的認同越強，下次大選拿到的席次越多。')),
      lost.length > 0 && h('li', null, line('已經獨立', lost.join('、'), 'no'))),
    h('h3', null, '有地方認同的選區'),
    strong.length === 0 ? h('p', { class: 'hint' }, '目前沒有地方認同特別強的選區。')
      : h('ul', { class: 'media' }, strong.map((r) => {
        const yes = referendumYes(state, r);
        const vote = r.vote === null ? null : r.vote - state.month;
        return h('li', null,
          line(districtName(state, r.id), `認同${level(r.identity)}${num(r.identity)}`, r.identity >= 60 ? 'no' : ''), meter(r.identity, r.identity >= 60 ? 'bad' : r.identity >= 45 ? 'warn' : 'good'),
          h('p', { class: 'hint' }, `${AUTONOMY_NAMES[r.autonomy]}${r.share ? `，財政分成 ${r.share} 級` : ''}。要求${level(r.demand)}${num(r.demand)}，怨氣${level(r.grievance)}${num(r.grievance)}。`
            + (r.takeover > 0 ? `中央接管中，還有 ${r.takeover} 個月。` : '')
            + (vote !== null ? `${vote <= 0 ? '這個月底' : `${vote} 個月後`}舉行獨立公投，${isBlind() ? '結果很難說' : `目前贊成獨立約 ${Math.round(yes)}%，過 ${referendumLine(state)}% 就獨立`}。` : '')
            + (r.settled > state.month ? '公投剛辦過，這一代不會再要求。' : '')),
          h('div', { class: 'seg two' }, LOCAL_ACTION_IDS.map((action) => button(r.id, action))));
      })),
    others > 0 && h('p', { class: 'hint' }, `其他 ${others} 個選區的地方認同很低，暫時不會提要求。`),
    flags.length > 0 && h('p', { class: 'hint' }, `施行中：${flags.join('、')}`));
}

const RATE_WORDS = { cut: '降息', hold: '利率不動', raise: '升息' } as const;
const STANCE_WORDS = { hawk: '任命鷹派', center: '任命中間派', dove: '任命鴿派' } as const;
/** 中央銀行與貨幣：總裁、獨立性、匯率制度、外匯存底、投機壓力與印鈔。放在財經分頁。 */
export function bankPanel(state: GameState, update: (next: GameState) => void): HTMLElement {
  const b = state.ext!.bank!;
  const { inflation } = state.politics!.market;
  const flags = (Object.keys(b.flags) as BankFlag[]).map((f) => BANK_FLAG_NAMES[f]);
  const pegged = b.regime !== 'float';
  const NOTES: Record<BankBlock, string> = {
    done: '這個月做過了', capital: '政治資本不足', unavailable: '不能做', limit: '現在不能用', terms: '紓困條件或法律不准',
    cooldown: `還要等 ${regimeWait(state)} 個月`, reserves: '外匯存底不夠', relation: '和強權的關係不夠好',
  };
  const note = (block: BankBlock | null, fallback: string) => (block ? NOTES[block] : fallback);
  const button = (action: BankAction, label: string, fallback: string, option?: string) => {
    const block = bankBlock(state, action, option);
    return h('button', { type: 'button', class: 'chip', id: `bank-${action}${option ? `-${option}` : ''}`, disabled: block !== null, onclick: () => update(bankAct(state, action, option)) },
      label, h('small', null, block === 'limit' && action === 'appoint' ? '現任就是這一派' : block === 'limit' && action === 'regime' && b.regime === option ? '目前的制度' : note(block, fallback)));
  };
  const governor = b.governor ? `${STANCE_NAMES[String(b.governor.stance)]}，任期還有 ${Math.max(0, b.governor.until - state.month)} 個月` : '從缺，副總裁代理';
  const wish = rateWish(state);
  const hyperNear = inflation >= b.hyperLine * 0.6;
  return h('section', { class: 'sheet dlc-panel', id: 'bank-panel' }, h('h2', null, '中央銀行與貨幣'),
    h('p', { class: 'hint' }, `利率由央行決定，看總裁的立場、物價與景氣；獨立性越低，越照政府的意思。印鈔能馬上補國庫，但物價會在之後幾個月上漲，漲過 ${isBlind() ? '某個門檻' : `${b.hyperLine}%`} 就是惡性通膨。每月最多做 ${BANK_MOVES} 件事。`),
    h('ul', { class: 'media' },
      h('li', null, line('央行總裁', governor), h('p', { class: 'hint' }, `本月央行決定：${RATE_WORDS[wish]}。${b.pressed > 0 ? `政府施壓中，還有 ${b.pressed} 個月。` : ''}${b.hike > 0 ? `為了守住匯率連續升息，還有 ${b.hike} 個月。` : ''}`)),
      h('li', null, line('央行獨立性', `${level(b.independence)}${num(b.independence)}`, b.independence < 35 ? 'no' : ''), meter(b.independence, tone(b.independence, 35, 55)),
        h('p', { class: 'hint' }, imfTerms(state) ? '國際貨幣基金的紓困條件還在，不能印鈔，也不能施壓降息。' : '獨立性高，物價比較穩；太低時市場不相信央行，物價慢慢往上飄。')),
      h('li', null, line('匯率制度', `${REGIME_NAMES[b.regime]}${pegged && b.anchor ? `（${POWER_NAMES[b.anchor]}）` : ''}`),
        h('p', { class: 'hint' }, `${REGIME_NOTES[b.regime]}${pegged && !isBlind() ? `對方的物價約 ${anchorInflation(state)}%。` : ''}`)),
      b.regime !== 'union' && h('li', null, line('外匯存底', `${level(b.reserves)}${num(b.reserves)}`, b.reserves < 30 ? 'no' : ''), meter(b.reserves, tone(b.reserves, 30, 45))),
      b.regime !== 'union' && h('li', null, line('投機壓力', `${level(b.pressure)}${num(b.pressure)}`, b.pressure > 50 ? 'no' : ''), meter(b.pressure, b.pressure > 55 ? 'bad' : b.pressure > 30 ? 'warn' : 'good'),
        h('p', { class: 'hint' }, pegged ? '壓力高、存底又低，炒家就會攻擊匯率。' : '浮動匯率不會被攻擊，但壓力高時貨幣貶值，進口物價上漲。')),
      h('li', null, line('印鈔', b.printed > 0 ? `本屆印了${num(b.printed) || '一些'}` : '本屆還沒印', hyperNear ? 'no' : ''),
        h('p', { class: 'hint' }, b.pipeline >= 0.5 ? (isBlind() ? '還有一些物價上漲在路上。' : `還有約 ${b.pipeline.toFixed(1)} 個百分點的物價上漲在路上。`) : '沒有還沒反映的印鈔。')),
      h('li', null, line('資本管制', b.controls ? '實施中' : '沒有', b.controls ? 'no' : ''))),
    h('h3', null, '任命總裁'),
    h('p', { class: 'hint' }, `任期 ${TERM / 12} 年。${BANK_ACTION_TEXT.appoint.note}`),
    h('div', { class: 'seg' }, (Object.keys(STANCES) as (keyof typeof STANCES)[]).map((id) => button('appoint', STANCE_WORDS[id], b.governor ? '開除現任，換人' : '補上空缺', id))),
    h('h3', null, '央行與匯率'),
    h('div', { class: 'seg two' },
      button('press', BANK_ACTION_TEXT.press.name, BANK_ACTION_TEXT.press.note),
      button('print', BANK_ACTION_TEXT.print.name, BANK_ACTION_TEXT.print.note),
      button('controls', b.controls ? '解除資本管制' : '實施資本管制', BANK_ACTION_TEXT.controls.note),
      button('defend', BANK_ACTION_TEXT.defend.name, BANK_ACTION_TEXT.defend.note)),
    h('h3', null, BANK_ACTION_TEXT.regime.name),
    h('p', { class: 'hint' }, `${BANK_ACTION_TEXT.regime.note}放棄釘住或貨幣局會讓物價跳升；釘住要存底 30 以上，貨幣局要 45 以上，貨幣同盟要和一個強權的關係 55 以上。`),
    h('div', { class: 'seg two' }, REGIMES.map((r) => button('regime', REGIME_NAMES[r], REGIME_NOTES[r], r))),
    flags.length > 0 && h('p', { class: 'hint' }, `施行中：${flags.join('、')}`));
}

/** 能源轉型：備轉容量率、發電組合、燃料進口、碳排放、電價補貼與興建中的電廠。放在財經分頁，央行面板下面。 */
export function energyPanel(state: GameState, update: (next: GameState) => void): HTMLElement {
  const e = state.ext!.energy!;
  const margin = reserveMargin(state);
  const carbon = carbonOf(state);
  const flags = (Object.keys(e.flags) as EnergyFlag[]).map((f) => ENERGY_FLAG_NAMES[f]);
  const NOTES: Record<EnergyBlock, string> = {
    done: '這個月做過了', capital: '政治資本不足', unavailable: '不能做', limit: '現在不能用', vote: '公投或法律不准蓋',
    busy: `已經有 ${MAX_BUILDS} 座在蓋`, cooldown: `還要等 ${saveWait(state)} 個月`, blockade: '封鎖中，買不進來',
  };
  const button = (action: EnergyAction, label: string, fallback: string, option?: string) => {
    const block = energyBlock(state, action, option);
    return h('button', { type: 'button', class: 'chip', id: `energy-${action}${option ? `-${option}` : ''}`, disabled: block !== null, onclick: () => update(energyAct(state, action, option)) },
      label, h('small', null, block ? NOTES[block] : fallback));
  };
  const buildNote = (p: PlantType) => {
    const spec = PLANT_SPECS[p];
    const years = p === 'renew' ? '一到兩年' : `${spec.months / 12} 年`;
    return `${years}，資本 −${buildCapital(e, p)}${isBlind() ? '' : `，+${spec.size} 點`}`;
  };
  const marginText = isBlind() ? (margin < 0 ? '不夠' : margin < 8 ? '吃緊' : '足夠') : `${margin.toFixed(1)}%`;
  const pledge = e.pledge;
  return h('section', { class: 'sheet dlc-panel', id: 'energy-panel' }, h('h2', null, '能源轉型'),
    h('p', { class: 'hint' }, `電廠要蓋好幾年才派得上用場。備轉容量率掉到負的就可能大停電，連續缺電三個月，經濟與信任每月流失。備轉容量率預計低於 8% 時，國營電力公司會自己追加燃氣機組，造價也由國庫出。每月最多做 ${ENERGY_MOVES} 件事。`),
    h('ul', { class: 'media' },
      h('li', null, line('備轉容量率', marginText, margin < 0 ? 'no' : ''), meter(Math.max(0, margin) * 4, margin < 0 ? 'bad' : margin < 8 ? 'warn' : 'good'),
        h('p', { class: 'hint' }, isBlind() ? '用電跟著經濟成長，電廠卻要好幾年才蓋得好。'
          : `用電需求約 ${Math.round(demandNow(state))} 點，真正用得上的發電容量約 ${Math.round(effective(state))} 點。太陽能與風力只算三成多。${e.short > 0 ? `已經連續缺電 ${e.short} 個月。` : ''}`)),
      h('li', null, line('發電組合', `${PLANTS.filter((p) => e.capacity[p] > 0).length} 種電廠`),
        h('p', { class: 'hint' }, `${PLANTS.filter((p) => e.capacity[p] > 0).map((p) => `${PLANT_NAMES[p]}${isBlind() ? '' : ` ${Math.round(shareOf(e, p))}%`}`).join('、')}。`)),
      h('li', null, line('進口燃料', `${level(fuelImport(state))}${num(fuelImport(state))}`, fuelImport(state) > 70 ? 'no' : ''),
        h('p', { class: 'hint' }, `燃煤和燃氣都要進口，天然氣主要向${POWER_NAMES[e.supplier]}買。${e.fuel >= 120 ? '國際燃料價格正在高點。' : ''}`)),
      h('li', null, line('碳排放', `${level(carbon)}${num(carbon)}`, pledge && carbon > pledge.target ? 'no' : ''), meter(carbon, carbon > 50 ? 'bad' : carbon > 35 ? 'warn' : 'good'),
        h('p', { class: 'hint' }, pledge ? `減碳承諾：${isBlind() ? '降到一定程度以下' : `降到 ${pledge.target} 以下`}，還有 ${Math.max(0, pledge.by - state.month)} 個月。` : '目前沒有減碳承諾。')),
      h('li', null, line('電價', SUBSIDY_NAMES[e.subsidy]),
        h('p', { class: 'hint' }, e.subsidy > 0 ? (isBlind() ? '國庫每月補貼電價。' : `國庫每月補貼約 ${subsidyCost(state).toFixed(2)}。發電成本 ${powerCost(state).toFixed(2)}，1 是平常。`) : '電價反映成本，燃料一貴民眾就痛。')),
      e.vote !== null && h('li', null, line('核能公投', e.vote === 'yes' ? '通過，可以蓋核電' : '沒通過，不能蓋核電', e.vote === 'no' ? 'no' : ''))),
    e.builds.length > 0 && [h('h3', null, '興建中的電廠'), h('ul', { class: 'media' }, e.builds.map((b) => h('li', null,
      line(PLANT_NAMES[b.type], b.held ? '抗爭中，停工' : `第 ${b.due} 個月完工`, b.held ? 'no' : ''),
      h('p', { class: 'hint' }, `蓋在${districtName(state, b.place) || '某地'}${isBlind() ? '' : `，每月國庫 −${b.monthly.toFixed(2)}`}${b.by === 'utility' ? '，電力公司追加' : ''}。`))))],
    h('h3', null, ENERGY_ACTION_TEXT.build.name),
    h('p', { class: 'hint' }, `${ENERGY_ACTION_TEXT.build.note}${nuclearOk(e) ? '' : '核電目前不能蓋。'}`),
    h('div', { class: 'seg two' }, PLANTS.map((p) => button('build', PLANT_NAMES[p], buildNote(p), p))),
    h('h3', null, ENERGY_ACTION_TEXT.retire.name),
    h('p', { class: 'hint' }, ENERGY_ACTION_TEXT.retire.note),
    h('div', { class: 'seg' }, RETIRABLE.map((p) => button('retire', PLANT_NAMES[p], e.capacity[p] >= 2 ? '關掉四分之一' : '已經沒有了', p))),
    h('h3', null, '電價與用電'),
    h('p', { class: 'hint' }, ENERGY_ACTION_TEXT.subsidy.note),
    h('div', { class: 'seg two' },
      button('subsidy', '增加電價補貼', '電價下降，國庫多花', 'up'),
      button('subsidy', '減少電價補貼', '電價上漲，國庫少花', 'down'),
      button('save', ENERGY_ACTION_TEXT.save.name, ENERGY_ACTION_TEXT.save.note),
      button('import', ENERGY_ACTION_TEXT.import.name, isBlind() ? ENERGY_ACTION_TEXT.import.note : `${ENERGY_ACTION_TEXT.import.note}這個月國庫 −${importCost(state).toFixed(1)}。`)),
    flags.length > 0 && h('p', { class: 'hint' }, `施行中：${flags.join('、')}`));
}

/** 發展型國家：發展計畫、冠軍企業與財閥、銀行曝險與連鎖倒閉的風險。放在財經分頁，能源面板下面。 */
export function developPanel(state: GameState, update: (next: GameState) => void): HTMLElement {
  const d = state.ext!.develop!;
  const flags = (Object.keys(d.flags) as DevelopFlag[]).map((f) => DEVELOP_FLAG_NAMES[f]);
  const NOTES: Record<DevelopBlock, string> = {
    done: '這個月做過了', capital: '政治資本不足', unavailable: '不能做', limit: '已經在做', busy: '已經滿了', partner: '沒有關係夠好的強權',
    cooldown: '要再等一陣子', none: '現在沒有對象',
  };
  const button = (action: DevelopAction, label: string, fallback: string, option?: string) => {
    const block = developBlock(state, action, option);
    const wait = block === 'cooldown' && (action === 'open' || action === 'deleverage') ? `還要等 ${developWait(state, action)} 個月` : null;
    return h('button', { type: 'button', class: 'chip', id: `develop-${action}${option ? `-${option}` : ''}`, disabled: block !== null, onclick: () => update(developAct(state, action, option)) },
      label, h('small', null, wait ?? (block ? NOTES[block] : fallback)));
  };
  const risk = fragility(state);
  const index = chaebolIndex(d);
  const left = Math.max(0, DEVELOP_MOVES - d.used.length);
  const year = (m: number) => Math.floor((m - 1) / 12) + 1;
  const partner = bestPartner(state);
  const planNote = (t: PlanType) => {
    const spec = DEV_PLAN_SPECS[t];
    const cost = spec.monthly < 0 ? '有關稅收入' : isBlind() ? '每月花錢' : `每月國庫 −${spec.monthly.toFixed(2)}`;
    return `${spec.months / 12} 年，資本 −${spec.capital}，${cost}`;
  };
  return h('section', { class: 'sheet dlc-panel', id: 'develop-panel' }, h('h2', null, '發展型國家'),
    h('p', { class: 'hint' }, `發展計畫要做好幾年，冠軍企業靠國營銀行的貸款長大。景氣好的時候一路成長；負債堆得太高，景氣一轉就可能一家拖垮一家。本月還能做 ${left} 件事。`),
    h('ul', { class: 'media' },
      h('li', null, line('連鎖倒閉的風險', `${level(risk)}${num(risk)}`, risk >= 45 ? 'no' : ''), meter(risk, risk >= 45 ? 'bad' : risk >= 25 ? 'warn' : 'good'),
        h('p', { class: 'hint' }, `冠軍企業的負債${isBlind() ? '' : `平均${num(avgDebt(d))}`}，銀行借給它們的曝險${level(d.exposure)}${num(d.exposure)}。經濟快速下滑、金融危機、物價失控或高負債時升息，都可能引爆。${d.crashes > 0 ? `已經連鎖倒閉過 ${d.crashes} 次。` : ''}${d.hazard ? '政府救過一次，企業借錢更大膽了。' : ''}`)),
      h('li', null, line('財閥集中度', `${level(index)}${num(index)}`, index >= 40 ? 'no' : ''), meter(index, index >= 50 ? 'bad' : index >= 30 ? 'warn' : 'good'),
        h('p', { class: 'hint' }, `規模到 ${CHAEBOL} 的冠軍企業就是財閥：每年捐政治獻金，影響力高時在國會替喜歡的法案拉票、擋下不喜歡的法案，也讓銀行越借越多。`))),
    h('h3', null, `發展計畫（${d.plans.length}／${MAX_PLANS}）`),
    d.plans.length > 0
      ? h('ul', { class: 'media plans' }, d.plans.map((p) => h('li', null,
        line(PLAN_NAMES[p.type], `第 ${year(p.due)} 年 ${((p.due - 1) % 12) + 1} 月完成`),
        h('p', { class: 'hint' }, `扶植${SECTOR_WORDS[p.sector]}${p.monthly === 0 ? '，經費已經在法案裡編列' : isBlind() ? '' : p.monthly < 0 ? '，每月有關稅收入' : `，每月國庫 −${p.monthly.toFixed(2)}`}${p.partner ? `，技術來自${POWER_NAMES[p.partner]}` : ''}。`))))
      : h('p', { class: 'hint' }, '目前沒有發展計畫。'),
    h('h3', null, `冠軍企業（${d.champions.length}／${MAX_CHAMPIONS}）`),
    d.champions.length > 0
      ? h('ul', { class: 'media champions' }, d.champions.map((c) => h('li', null,
        line(c.name, `${isChaebol(c) ? '財閥，' : ''}規模${level(c.size)}${num(c.size)}`, isChaebol(c) ? 'no' : ''), meter(c.debt, c.debt >= 60 ? 'bad' : c.debt >= 45 ? 'warn' : 'good'),
        h('p', { class: 'hint' }, `${SECTOR_WORDS[c.sector]}，${c.soe ? '國營' : '民營'}${c.crony ? '，被親信把持' : ''}。負債${level(c.debt)}${num(c.debt)}，政治影響力${level(c.clout)}${num(c.clout)}。`))))
      : h('p', { class: 'hint' }, '目前沒有冠軍企業。'),
    h('h3', null, DEVELOP_ACTION_TEXT.plan.name),
    h('p', { class: 'hint' }, `${DEVELOP_ACTION_TEXT.plan.note}${partner ? '' : '技術移轉要和某個強權的關係夠好。'}`),
    h('div', { class: 'seg two' }, PLAN_TYPES.map((t) => button('plan', PLAN_NAMES[t], planNote(t), t))),
    h('details', { class: 'more' }, h('summary', null, '每種計畫做什麼'), h('ul', { class: 'media' }, PLAN_TYPES.map((t) => h('li', null, line(PLAN_NAMES[t], ''), h('p', { class: 'hint' }, PLAN_NOTES[t]))))),
    h('h3', null, DEVELOP_ACTION_TEXT.champion.name),
    h('p', { class: 'hint' }, DEVELOP_ACTION_TEXT.champion.note),
    h('div', { class: 'seg' }, CHAMPION_SECTORS.map((sector: SectorId) => button('champion', SECTOR_WORDS[sector], '成立一家', sector))),
    h('h3', null, '管財閥'),
    h('div', { class: 'seg two' },
      button('open', DEVELOP_ACTION_TEXT.open.name, DEVELOP_ACTION_TEXT.open.note),
      button('breakup', DEVELOP_ACTION_TEXT.breakup.name, `資本 −${breakupCapital(state)}。${DEVELOP_ACTION_TEXT.breakup.note}`),
      button('deleverage', DEVELOP_ACTION_TEXT.deleverage.name, DEVELOP_ACTION_TEXT.deleverage.note)),
    flags.length > 0 && h('p', { class: 'hint' }, `施行中：${flags.join('、')}`));
}

/** 人口與移民：人口結構、生育率、年金基金與預計用完的年份、勞動力、移民與排外情緒。放在社會分頁，文化面板下面。 */
export function censusPanel(state: GameState, update: (next: GameState) => void): HTMLElement {
  const c = state.ext!.census!;
  const flags = (Object.keys(c.flags) as CensusFlag[]).map((f) => CENSUS_FLAG_NAMES[f]);
  const NOTES: Record<CensusBlock, string> = { done: '這個月做過了', capital: '政治資本不足', unavailable: '不能做', limit: '已經到底了', cooldown: `還要等 ${retireWait(state)} 個月` };
  const button = (action: CensusAction, label: string, fallback: string, option?: string) => {
    const block = censusBlock(state, action, option);
    return h('button', { type: 'button', class: 'chip', id: `census-${action}${option ? `-${option}` : ''}`, disabled: block !== null, onclick: () => update(censusAct(state, action, option)) },
      label, h('small', null, block ? NOTES[block] : fallback));
  };
  const left = yearsLeft(state);
  const net = pensionNet(state);
  const year = Math.floor((state.month - 1) / 12) + 1;
  const fundText = c.broke > 0 ? '已經用完' : left === null ? '四十年內用不完' : `約 ${left} 年後用完`;
  const fundTone = c.broke > 0 || (left !== null && left <= 4) ? 'bad' : left !== null && left <= 10 ? 'warn' : 'good';
  const labour = workforce(state);
  const foreign = foreignShare(c);
  const party = c.party && nativistExists(state) ? partyIn(state) : null;
  const shifting = shiftingGroups(state);
  return h('section', { class: 'sheet dlc-panel', id: 'census-panel' }, h('h2', null, '人口與移民'),
    h('p', { class: 'hint' }, `人口每年往前推一年：孩子越生越少，長者越來越多，繳年金的人跟著變少。頭兩屆通常撐得住，第三屆起才真的吃緊；接手上一局時，人口與年金也會一起帶過去。每月最多做 ${CENSUS_MOVES} 件事。`),
    h('ul', { class: 'media' },
      h('li', null, line('人口結構', isBlind() ? (c.cohorts.old >= 20 ? '超高齡社會' : c.cohorts.old >= 14 ? '高齡社會' : '年輕') : `長者 ${c.cohorts.old.toFixed(1)}%`, c.cohorts.old >= 20 ? 'no' : ''),
        meter(c.cohorts.old * 3, c.cohorts.old >= 20 ? 'bad' : c.cohorts.old >= 14 ? 'warn' : 'good'),
        h('p', { class: 'hint' }, isBlind() ? '長者越多，撐起年金的人越少。'
          : `兒童 ${c.cohorts.young.toFixed(1)}%、工作年齡 ${c.cohorts.working.toFixed(1)}%、長者 ${c.cohorts.old.toFixed(1)}%。總人口指數 ${c.pop.toFixed(1)}，開局是 100。${shifting.length > 0 ? '長者與新移民群體的人口占比會跟著人口結構慢慢變。' : ''}`)),
      h('li', null, line('生育率', isBlind() ? (c.fertility < 1.3 ? '很低' : c.fertility < 2.1 ? '偏低' : '足夠') : `每位女性 ${c.fertility.toFixed(2)} 個孩子`, c.fertility < 1.3 ? 'no' : ''),
        h('p', { class: 'hint' }, `要 2.1 才能維持人口。平均餘命${isBlind() ? '每年慢慢延長' : ` ${c.life.toFixed(1)} 歲`}。生育補助：${BONUS_NAMES[c.bonus]}。`)),
      h('li', null, line('年金基金', fundText, fundTone === 'bad' ? 'no' : ''), meter(c.broke > 0 ? 0 : left === null ? 100 : left * 5, fundTone),
        h('p', { class: 'hint' }, c.broke > 0 ? '每個月的缺口由國庫墊付，墊的比缺的多。調高費率、調降給付或延後退休，收支打平才會恢復。'
          : `${isBlind() ? '' : `餘額 ${c.fund.toFixed(1)}，${Math.abs(net) < 0.005 ? '每月收支大致打平' : `每月${net >= 0 ? '多' : '少'} ${Math.abs(net).toFixed(2)}`}。`}${left === null ? '' : `照現在的條件，大約在第 ${year + left} 年用完。`}不算之後的政策與景氣。`)),
      h('li', null, line('退休與年金', `${c.retire} 歲退休`),
        h('p', { class: 'hint' }, `費率 ${c.rate}%，給付是退休前所得的 ${c.benefit}%。`)),
      h('li', null, line('勞動力', `${labour >= 99 ? '足夠' : labour >= 95 ? '吃緊' : '缺工'}${num(labour)}`, labour < 97 ? 'no' : ''), meter((labour - 80) * 3, labour < 95 ? 'bad' : labour < 99 ? 'warn' : 'good'),
        h('p', { class: 'hint' }, '開局是 100。工作年齡的人變少，經濟慢慢被拖累，企業也會抱怨缺工。')),
      h('li', null, line('外來人口', isBlind() ? (foreign >= 8 ? '很多' : foreign >= 4 ? '不少' : '不多') : `${foreign.toFixed(1)}%`),
        h('p', { class: 'hint' }, isBlind() ? '移民補上勞動力。' : `今年預計再進來總人口的 ${totalInflow(c).toFixed(2)}%。移工做幾年就回國，其他移民會定居下來。`)),
      h('li', null, line('排外情緒', `${level(c.nativism)}${num(c.nativism)}`, c.nativism >= 50 ? 'no' : ''), meter(c.nativism, c.nativism >= 55 ? 'bad' : c.nativism >= 35 ? 'warn' : 'good'),
        h('p', { class: 'hint' }, `移民融入程度${level(c.integration)}${num(c.integration)}。配額越多、景氣越差，排外情緒越高；太高時會有暴動${state.dlc?.includes('rivalry') ? '，也可能出現反移民政黨' : ''}。`)),
      party && h('li', null, line(NATIVIST_PARTY, `${party.seats} 席`, 'no'), h('p', { class: 'hint' }, '每次選舉依排外情緒調整席次。'))),
    h('h3', null, '退休與年金'),
    h('p', { class: 'hint' }, `${CENSUS_ACTION_TEXT.retire.note}${CENSUS_ACTION_TEXT.rate.note}${CENSUS_ACTION_TEXT.benefit.note}`),
    h('div', { class: 'seg two' },
      button('retire', CENSUS_ACTION_TEXT.retire.name, `資本 −${retireCapital(state)}，到 ${c.retire + 1} 歲`),
      button('rate', '調高費率', `到 ${c.rate + CENSUS_ACTIONS.rate.step}%`, 'up'),
      button('rate', '調低費率', `到 ${c.rate - CENSUS_ACTIONS.rate.step}%`, 'down'),
      button('benefit', '調高給付', `到 ${c.benefit + CENSUS_ACTIONS.benefit.step}%`, 'up'),
      button('benefit', '調降給付', `到 ${c.benefit - CENSUS_ACTIONS.benefit.step}%`, 'down')),
    h('h3', null, CENSUS_ACTION_TEXT.quota.name),
    h('p', { class: 'hint' }, CENSUS_ACTION_TEXT.quota.note),
    h('ul', { class: 'media' }, QUOTAS.map((q) => h('li', null, line(QUOTA_NAMES[q], `${QUOTA_LEVELS[c.quotas[q]]}（${c.quotas[q]}／${MAX_QUOTA}）`),
      h('div', { class: 'seg two' }, button('quota', '調高', `${QUOTA_NAMES[q]}多一級`, `${q}-up`), button('quota', '調低', `${QUOTA_NAMES[q]}少一級`, `${q}-down`))))),
    h('h3', null, CENSUS_ACTION_TEXT.bonus.name),
    h('p', { class: 'hint' }, CENSUS_ACTION_TEXT.bonus.note),
    h('div', { class: 'seg two' },
      button('bonus', '增加生育補助', BONUS_NAMES[Math.min(CENSUS_ACTIONS.bonus.max, c.bonus + 1)], 'up'),
      button('bonus', '減少生育補助', BONUS_NAMES[Math.max(0, c.bonus - 1)], 'down')),
    flags.length > 0 && h('p', { class: 'hint' }, `施行中：${flags.join('、')}`));
}
/** 反移民政黨在國會的那一筆。 */
const partyIn = (state: GameState) => (['ruling', 'ally', 'opposition', 'minor'] as const).flatMap((b) => state.parties[b].members ?? []).find((m) => m.name === NATIVIST_PARTY) ?? null;

/** 司法與憲政：法院的組成、公信力、審理中的案子與等你回應的判決。放在國會分頁，政黨對決面板下面。 */
export function courtPanel(state: GameState, update: (next: GameState) => void): HTMLElement {
  const c = state.ext!.court!;
  const flags = (Object.keys(c.flags) as CourtFlag[]).map((f) => COURT_FLAG_NAMES[f]);
  const year = (m: number) => Math.floor((m - 1) / 12) + 1;
  const NOTES: Record<CourtBlock, string> = {
    done: '這個月做過了', capital: '政治資本不足', unavailable: '不能做', vacancy: '現在沒有出缺', votes: '國會的票不夠', limit: '已經到底了',
    entrenched: '法院地位已經入憲', ruling: '沒有等你回應的判決', event: '先在事件裡回應',
  };
  const button = (action: CourtAction, label: string, fallback: string, option?: string) => {
    const block = courtBlock(state, action, option);
    return h('button', { type: 'button', class: 'chip', id: `court-${action}${option ? `-${option}` : ''}`, disabled: block !== null, onclick: () => update(courtAct(state, action, option)) },
      label, h('small', null, block ? NOTES[block] : fallback));
  };
  const seated = sitting(c);
  const open = vacancies(c).length;
  const law = (id: string) => `「${POLICY_BY_ID.get(id)?.title ?? '這條法律'}」`;
  const lean = benchLean(c);
  const LAST: Record<string, string> = {
    'confirmed-loyal': '國會同意了你提名的忠誠人選。', 'confirmed-respected': '國會同意了你提名的受敬重人選。', rejected: '國會否決了你的提名，席位還空著。',
    packed: '法院擴編案過關，新的席位全部補上你的人。', packfail: '法院擴編案被自己人擋下。不過，中間那位大法官好像聽懂了。',
    overridden: '國會表決推翻了判決。', accepted: '你接受了判決，法律失效。', defied: '你公開抨擊法院，判決擱著不執行。', attacked: '你公開抨擊法院。',
  };
  const last = c.last && c.last.month === state.month ? (c.last.id.startsWith('purged-') ? `退休年齡調到 ${c.retireAge} 歲，${c.last.id.slice(7)} 位大法官馬上退休。` : LAST[c.last.id]) : null;
  const expected = c.case ? expectedVotes(c, c.case.severity) : 0;
  return h('section', { class: 'sheet dlc-panel', id: 'court-panel' }, h('h2', null, '司法與憲政'),
    h('p', { class: 'hint' }, `有爭議的法律通過以後，在野黨會聲請釋憲，由在任的大法官投票。判不判違憲，看法院的組成與公信力。每月最多做 ${COURT_MOVES} 件事。`),
    h('ul', { class: 'media' },
      h('li', null, line('法院公信力', `${level(c.legit)}${num(c.legit)}`, c.legit < 30 ? 'no' : ''), meter(c.legit, tone(c.legit, 30, 50)),
        h('p', { class: 'hint' }, `公信力高，判決站得住，不執行的代價也高；打得太低又一再抗命，就會走到憲政危機。${c.defied >= 0.5 ? `你最近不執行判決${c.defied >= 1.5 ? '好幾次' : '過'}。` : ''}`)),
      h('li', null, line('法院組成', `${seated.length} 位在任${open ? `，${open} 席出缺` : ''}`, seated.length < quorum(c) ? 'no' : ''),
        h('p', { class: 'hint' }, `整體${lean <= -0.6 ? '對你不友善' : lean <= -0.2 ? '略偏不友善' : lean < 0.2 ? '中立' : lean < 0.6 ? '略偏友善' : '對你友善'}。判違憲要 ${strikeLine(c)} 票，至少 ${quorum(c)} 位在任才能開庭${seated.length < quorum(c) ? '；現在人數不夠，法院癱瘓了' : ''}。強制退休年齡 ${c.retireAge} 歲${c.packed ? `，擴編過 ${c.packed} 次` : ''}。`)),
      c.case && h('li', null, line('審理中', law(c.case.law)),
        h('p', { class: 'hint' }, `第 ${year(c.case.due)} 年 ${((c.case.due - 1) % 12) + 1} 月宣判${isBlind() ? '' : `，照現在的組成，預計約 ${Math.round(expected)} 票判違憲（要 ${strikeLine(c)} 票）`}。宣判前補上的大法官也會投票。`)),
      c.ruling && h('li', { class: 'chosen' }, line('等你回應', `${law(c.ruling.law)}違憲`, 'no'),
        h('p', { class: 'hint' }, `大法官以 ${c.ruling.votes} 比 ${c.ruling.of - c.ruling.votes} 宣告違憲。第 ${year(c.ruling.due)} 年 ${((c.ruling.due - 1) % 12) + 1} 月以前沒有回應，法律就失效。`))),
    h('ul', { class: 'bench', 'aria-label': '大法官席位' }, c.bench.map((j) => h('li', { class: j.lean === null ? 'open' : j.lean < 0 ? 'foe' : j.lean > 0 ? 'friend' : '' },
      h('strong', null, `第${chineseNumber(j.seat)}席`), h('span', null, j.lean === null ? '出缺' : LEAN_WORDS[String(j.lean)]),
      h('small', null, j.lean === null ? `從第 ${year(j.since)} 年空著` : `${j.age} 歲，任期到第 ${year(j.term)} 年`)))),
    last && h('p', { class: 'hint', role: 'status' }, last),
    c.ruling && [h('h3', null, '回應判決'),
      h('div', { class: 'seg two' },
        button('accept', COURT_ACTION_TEXT.accept.name, '法律失效'),
        button('override', COURT_ACTION_TEXT.override.name, `要 ${overrideLine(state)} 席，資本 −${COURT_ACTIONS.override.capital}`),
        button('attack', '公開抨擊、不執行', '法律照常執行'))],
    h('h3', null, '人事與法院'),
    h('p', { class: 'hint' }, `${COURT_ACTION_TEXT.nominate.note}${open ? ` 國會同意的機會：忠誠的人選約 ${Math.round(confirmOdds(state, 'loyal') * 100)}%。` : ''}`),
    h('div', { class: 'seg two' },
      button('nominate', '提名忠誠的人選', `資本 −${COURT_ACTIONS.nominate.loyal}`, 'loyal'),
      button('nominate', '提名受敬重的人選', `資本 −${COURT_ACTIONS.nominate.respected}`, 'respected')),
    h('p', { class: 'hint' }, `${COURT_ACTION_TEXT.pack.note}${COURT_ACTION_TEXT.retire.note}`),
    h('div', { class: 'seg two' },
      button('pack', COURT_ACTION_TEXT.pack.name, `過關機會約 ${Math.round(packOdds(state) * 100)}%`),
      button('retire', COURT_ACTION_TEXT.retire.name, `到 ${Math.max(COURT_ACTIONS.retire.min, c.retireAge - COURT_ACTIONS.retire.step)} 歲`),
      !c.ruling && button('attack', COURT_ACTION_TEXT.attack.name, '公信力下降')),
    !c.ruling && h('p', { class: 'hint' }, COURT_ACTION_TEXT.attack.note),
    flags.length > 0 && h('p', { class: 'hint' }, `施行中：${flags.join('、')}`));
}

/** 內戰與和平進程：叛軍兵力、占據的選區、怨氣、和平進程的四個階段，以及每月兩件事。放在外交分頁，在對外戰爭下面。 */
export function rebelsPanel(state: GameState, update: (next: GameState) => void): HTMLElement {
  const r = state.ext!.rebels!;
  const flags = (Object.keys(r.flags) as RebelFlag[]).map((f) => REBEL_FLAG_NAMES[f]);
  const NOTES: Record<RebelBlock, string> = {
    done: '這個月做過了', capital: '政治資本不足', unavailable: '現在不行', peace: '和談中，現在不行', wait: '要再等一陣子', mediator: '已經有人在調停', over: '叛亂已經結束', court: '一年內不能再特赦',
  };
  const button = (action: RebelAction, note: string) => {
    const block = rebelBlock(state, action);
    return h('button', { type: 'button', class: 'chip', id: `rebels-${action}`, disabled: block !== null, onclick: () => update(rebelAct(state, action)) },
      REBEL_ACTION_TEXT[action].name, h('small', null, block ? NOTES[block] : note));
  };
  const held = heldShare(state);
  const full = fullFronts(r);
  const p = r.peace;
  const year = (m: number) => Math.floor((m - 1) / 12) + 1;
  const left = Math.max(0, REBEL_MOVES - r.used.length);
  const LAST: Record<string, string> = {
    cleared: '部隊攻進叛軍的據點，叛軍往山裡退。', 'splinter-hit': '部隊追擊不接受協議的分裂派系。', atrocity: '清剿行動出事了：砲彈落進了村子裡。',
    hearts: '工程隊和醫療隊進了山。', ceasefire: '叛軍答應停火了。', refused: `叛軍拒絕停火。${REBEL_ACTIONS.talks.gap} 個月後可以再試。`, agreement: '雙方開始談和平協議。', amnesty: '一批叛軍放下武器下山了。',
  };
  const last = r.last && r.last.month === state.month ? (r.last.id.startsWith('mediator-') ? `${POWER_NAMES[r.last.id.slice(9) as PowerId] ?? '強權'}答應出面調停。` : LAST[r.last.id]) : null;
  const talksNote = !p ? (isBlind() ? '試著停火' : `叛軍答應的機會約 ${Math.round(peaceOdds(state) * 100)}%`) : p.stage === 1 ? (state.month >= p.due ? '開始談和平協議' : `停火滿 ${STAGE_MONTHS.ceasefire} 個月才能談`) : '協議已經在談了';
  const stageLine = p
    ? h('li', { class: 'chosen' }, line('和平進程', `${STAGE_NAMES[p.stage]}（第 ${p.stage} 步，共 4 步）`, 'ok'),
      h('p', { class: 'hint' }, p.stage === 1 ? `停火中，戰線不動。第 ${year(p.due)} 年 ${((p.due - 1) % 12) + 1} 月以後可以開始談協議；停火線上隨時可能有人開槍。`
        : p.stage === 2 ? (p.vote !== null ? `協議交付公投，第 ${year(p.vote)} 年 ${((p.vote - 1) % 12) + 1} 月開票${isBlind() ? '' : `，現在大約 ${Math.round(peaceVoteYes(state))}% 贊成`}。`
          : `正在談協議，第 ${year(p.due)} 年 ${((p.due - 1) % 12) + 1} 月談好以後，要交付公投或送國會批准${isBlind() ? '' : `；公投現在大約 ${Math.round(peaceVoteYes(state))}% 贊成`}。${p.rejected ? `公投已經被否決過 ${p.rejected} 次。` : ''}`)
          : p.stage === 3 ? '叛軍每月交出一批武器與據點。交完以後進入重返社會。'
            : `前叛軍在職訓與安置計畫裡，第 ${year(p.due)} 年 ${((p.due - 1) % 12) + 1} 月完成；國庫每月花一點錢。`))
    : null;
  if (r.ended !== null) {
    return h('section', { class: 'sheet dlc-panel', id: 'rebels-panel' }, h('h2', null, '內戰與和平進程'),
      h('p', { class: 'hint' }, `第 ${year(r.ended)} 年，內戰結束了。山裡的怨氣如果一直很高，兩年後可能有人再拿起槍。`),
      h('ul', { class: 'media' }, h('li', null, line('怨氣', `${level(r.grievance)}${num(r.grievance)}`, r.grievance >= 60 ? 'no' : ''), meter(r.grievance, r.grievance >= 60 ? 'bad' : r.grievance >= 45 ? 'warn' : 'good'))),
      flags.length > 0 && h('p', { class: 'hint' }, `施行中：${flags.join('、')}`));
  }
  return h('section', { class: 'sheet dlc-panel', id: 'rebels-panel' }, h('h2', null, '內戰與和平進程'),
    h('p', { class: 'hint' }, `${r.name}在山區占據了一部分國土，在那裡收稅、招兵。貧窮、鎮壓與平民傷亡都會替它招到人。本月還能做 ${left} 件事。`),
    h('ul', { class: 'media' },
      h('li', null, line('叛軍兵力', `${level(r.strength)}${num(r.strength)}`, r.strength >= 50 ? 'no' : ''), meter(r.strength, r.strength >= 50 ? 'bad' : r.strength >= 30 ? 'warn' : 'good'),
        h('p', { class: 'hint' }, `兵力超過二十，戰線就會往外推；超過五十，會開出新的戰線。首領${r.leader === 'free' ? '還在逃' : r.leader === 'jailed' ? '已經被捕' : '已經死了'}。`)),
      h('li', null, line('占據的國土', isBlind() ? `${r.fronts.length} 個選區有戰線` : `全國 ${held.toFixed(1)}%，${r.fronts.length} 個選區有戰線`, full >= COLLAPSE ? 'no' : ''),
        h('p', { class: 'hint' }, `那裡的稅收不進來，民心與市長、選戰都打折。完全被占的選區有 ${full} 個；到 ${COLLAPSE} 個，國家開始崩解，軍方也會坐不住。`)),
      h('li', null, line('怨氣', `${level(r.grievance)}${num(r.grievance)}`, r.grievance >= 55 ? 'no' : ''), meter(r.grievance, r.grievance >= 55 ? 'bad' : r.grievance >= 40 ? 'warn' : 'good'),
        h('p', { class: 'hint' }, `貧窮${level(poverty(state))}、鎮壓${level(repression(state))}。景氣差、自由低、清剿傷到平民，怨氣都會上升。`)),
      h('li', null, line('平民傷亡紀錄', `${level(r.harm)}${num(r.harm)}`, r.harm >= 40 ? 'no' : ''), meter(r.harm, r.harm >= 40 ? 'bad' : r.harm >= 20 ? 'warn' : 'good'),
        h('p', { class: 'hint' }, `清剿傷及平民的機會約 ${Math.round(harmRisk(state) * 100)}%。傷亡紀錄多，怨氣高、和談難、公投也難過。歷來清剿傷亡 ${r.casualties.toLocaleString()} 人。`)),
      r.foreign >= 1 && h('li', null, line('外國支援', `${level(r.foreign)}${num(r.foreign)}`, r.foreign >= 30 ? 'no' : ''), h('p', { class: 'hint' }, '對外戰爭的敵方、敵視我們的強權，都會送槍給叛軍。')),
      r.splinter >= 1 && h('li', null, line('分裂派系', `${level(r.splinter)}${num(r.splinter)}`, 'no'), h('p', { class: 'hint' }, '不接受和談的人。和談期間只能清剿他們。')),
      stageLine),
    r.fronts.length > 0 && [h('h3', null, '戰線'),
      h('ul', { class: 'media fronts' }, r.fronts.map((f) => h('li', null, line(districtLabel(state, f.id), f.control >= FULL ? '完全被占' : `控制${level(f.control)}${num(f.control)}`, f.control >= 50 ? 'no' : ''),
        meter(f.control, f.control >= 50 ? 'bad' : f.control >= 25 ? 'warn' : 'good'))))],
    last && h('p', { class: 'hint', role: 'status' }, last),
    h('h3', null, '本月要做的事'),
    h('p', { class: 'hint' }, `${REBEL_ACTION_TEXT.clear.note}${isBlind() ? '' : `現在的力道約 ${Math.round(clearPower(state))}。`}`),
    h('div', { class: 'seg two' }, button('clear', `資本 −${REBEL_ACTIONS.clear.capital}，國庫 −${REBEL_ACTIONS.clear.treasury}`), button('hearts', `資本 −${REBEL_ACTIONS.hearts.capital}，國庫 −${REBEL_ACTIONS.hearts.treasury}`)),
    h('p', { class: 'hint' }, `${REBEL_ACTION_TEXT.talks.note}${REBEL_ACTION_TEXT.mediate.note}`),
    h('div', { class: 'seg two' }, button('talks', talksNote), button('mediate', `資本 −${REBEL_ACTIONS.mediate.capital}`)),
    h('p', { class: 'hint' }, REBEL_ACTION_TEXT.amnesty.note),
    h('div', { class: 'seg two' }, button('amnesty', `資本 −${REBEL_ACTIONS.amnesty.capital}，國庫 −${REBEL_ACTIONS.amnesty.treasury}`)),
    flags.length > 0 && h('p', { class: 'hint' }, `施行中：${flags.join('、')}`));
}

/** 治安與黑金：犯罪率、幫派勢力、警力與清廉、例外狀態與羈押、樁腳關係、各地的黑道滲透，以及每月兩件事。放在內閣分頁，情報局面板下面。 */
export function crimePanel(state: GameState, update: (next: GameState) => void): HTMLElement {
  const c = state.ext!.crime!;
  const flags = (Object.keys(c.flags) as CrimeFlag[]).map((f) => CRIME_FLAG_NAMES[f]);
  const NOTES: Record<CrimeBlock, string> = {
    done: '這個月做過了', capital: '政治資本不足', unavailable: '不能做', active: '已經在例外狀態', inactive: '沒有例外狀態', cooldown: '要再等一陣子', none: '現在沒有對象',
  };
  const button = (action: CrimeAction, note: string) => {
    const block = crimeBlock(state, action);
    const wait = block === 'cooldown' && (action === 'reform' || action === 'prevent') ? `還要等 ${crimeWait(state, action)} 個月` : null;
    return h('button', { type: 'button', class: 'chip', id: `crime-${action}`, disabled: block !== null, onclick: () => update(crimeAct(state, action)) },
      CRIME_ACTION_TEXT[action].name, h('small', null, wait ?? (block ? NOTES[block] : note)));
  };
  const left = Math.max(0, CRIME_MOVES - c.used.length);
  const target = crimeTarget(state);
  const months = c.exception === null ? 0 : state.month - c.exception;
  const worst = worstDistricts(state, 5);
  const brokers = brokerDistricts(state).length;
  return h('section', { class: 'sheet dlc-panel', id: 'crime-panel' }, h('h2', null, '治安與黑金'),
    h('p', { class: 'hint' }, `鐵腕讓犯罪率掉得快、支持來得快，自由與制衡的代價慢慢才到；預防比較慢，也要花錢。收了樁腳，選票馬上來，黑道也從此受你保護。本月還能做 ${left} 件事。`),
    h('ul', { class: 'media' },
      h('li', null, line('犯罪率', `${level(c.crime)}${num(c.crime)}`, c.crime >= 50 ? 'no' : ''), meter(c.crime, c.crime >= 50 ? 'bad' : c.crime >= 35 ? 'warn' : 'good'),
        h('p', { class: 'hint' }, `${isBlind() ? '' : `正往 ${Math.round(target)} 走。`}景氣差、貧富差距大、幫派大時上升；有效的警力、預防計畫與例外狀態壓得住。`)),
      h('li', null, line('幫派勢力', `${level(c.gangs)}${num(c.gangs)}`, c.gangs >= 50 ? 'no' : ''), meter(c.gangs, c.gangs >= 50 ? 'bad' : c.gangs >= 35 ? 'warn' : 'good')),
      h('li', null, line('警力', `${level(c.capacity)}${num(c.capacity)}`), line('警察清廉', `${level(c.integrity)}${num(c.integrity)}`, c.integrity < 45 ? 'no' : ''), meter(c.integrity, tone(c.integrity, 40, 55)),
        h('p', { class: 'hint' }, `清廉越低，警力被吃掉越多${isBlind() ? '' : `（實際能用的警力${num(effectivePolice(c))}）`}；低於 40 時掃黑的消息會走漏。`)),
      h('li', null, line('例外狀態', c.exception === null ? '沒有' : `第 ${months + 1} 個月`, c.exception === null ? '' : 'no'),
        h('p', { class: 'hint' }, `羈押中 ${c.detained.toLocaleString()} 人，監所床位 ${c.cells.toLocaleString()} 個。${c.detained > c.cells ? '已經關不下了。' : ''}`)),
      h('li', null, line('樁腳關係', `${level(c.ties)}${num(c.ties)}`, c.ties >= 25 ? 'no' : ''), meter(c.ties, c.ties >= 40 ? 'bad' : c.ties >= 20 ? 'warn' : 'good'),
        h('p', { class: 'hint' }, '關係越深，黑道越受保護，賄選醜聞與在野黨的揭發也越常見。')),
      h('li', null, line('人權紀錄', `${level(c.harm)}${num(c.harm)}`, c.harm >= 30 ? 'no' : ''), meter(c.harm, c.harm >= 40 ? 'bad' : c.harm >= 20 ? 'warn' : 'good'),
        h('p', { class: 'hint' }, '羈押過多、法外處決留下的傷害，每月拉低自由。'))),
    h('h3', null, '黑道滲透最深的地方'),
    h('p', { class: 'hint' }, `滲透到 ${CAPTURE} 以上，市長可能落到黑道背景的人手上；${CAPTURE_LINE} 個地方以上，信任與穩定流失得更快，檢察官也有生命危險。`),
    h('ul', { class: 'media gangs' }, worst.map((id) => {
      const n = c.influence[id] ?? 0;
      const taken = c.captured.includes(id);
      return h('li', null, line(districtLabel(state, id), `${taken ? '市長是黑道的人，' : ''}滲透${level(n)}${num(n)}`, taken || n >= CAPTURE ? 'no' : ''), meter(n, n >= CAPTURE ? 'bad' : n >= 45 ? 'warn' : 'good'),
        c.brokered.includes(id) && h('p', { class: 'hint' }, '收過這裡的樁腳，黑道在這裡受保護。'));
    })),
    h('h3', null, '鐵腕'),
    h('div', { class: 'seg two' },
      button('sweep', isBlind() ? `資本 −2，國庫 −1` : `力道 ${Math.round(sweepPower(state))}，資本 −2，國庫 −1`),
      inException(c) ? button('lift', CRIME_ACTION_TEXT.lift.note) : button('exception', `資本 −${exceptionCapital(state)}。犯罪率掉得快，自由與制衡慢慢流失。`)),
    h('p', { class: 'hint' }, CRIME_ACTION_TEXT.sweep.note),
    h('h3', null, '預防'),
    h('div', { class: 'seg two' }, button('reform', CRIME_ACTION_TEXT.reform.note), button('prevent', CRIME_ACTION_TEXT.prevent.note)),
    h('h3', null, '黑金'),
    h('div', { class: 'seg two' },
      button('broker', brokers > 0 ? `${brokers} 個地方的角頭願意幫忙` : CRIME_ACTION_TEXT.broker.note),
      button('cut', CRIME_ACTION_TEXT.cut.note)),
    h('p', { class: 'hint' }, CRIME_ACTION_TEXT.broker.note),
    flags.length > 0 && h('p', { class: 'hint' }, `施行中：${flags.join('、')}`));
}
