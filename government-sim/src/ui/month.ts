import { h } from '../../../src/ui/dom';
import { averageSupport, campSeats, CONFIG, groupEntries, isCampaign, monthVoices, ownLaws, STATS, termStart } from '../engine';
import type { AchievementId, Change, GameState, GroupId, MonthReport, StatId } from '../engine';
import { groupPortrait, nationScene, policyScene, scenePicture, statIcon } from './art';
import { freshAwards } from './awards';
import { changeText, isBlind, statText, supportText } from './blind';
import { article, timeline } from './chronicle';
import { POLICIES, POLICY_BY_ID, VOICE_LINES } from './content';
import { meter } from './desk';
import { electionNight } from './election';
import { newsText, sourceName } from './events-text';
import { GROUP_NAMES, monthText, REGIME_NAMES, signed, STAT_NAMES, SYSTEM_NAMES, TONE_NAMES } from './labels';

const round = (n: number) => Math.round(n);

/** 每月固定在最上面的國家現況。 */
export function statusBand(state: GameState, title: string, menu: HTMLElement, last: MonthReport | null = null): HTMLElement {
  const { trust, economy, stability } = state.stats;
  const mood = trust >= 55 ? '天氣晴朗，群眾揮旗' : trust >= 40 ? '天色多雲，群眾觀望' : '下著雨，群眾舉牌抗議';
  const scene = `首都全景：${mood}，${economy >= 50 ? '市區燈火通明' : '市區燈光稀疏'}${stability < 40 ? '，街上冒出濃煙' : ''}`;
  const delta = (s: StatId) => {
    const total = last?.changes.filter((c) => c.kind === 'stat' && c.key === s).reduce((sum, c) => sum + c.delta, 0) ?? 0;
    return Math.abs(total) >= 0.05 && h('small', { class: total > 0 ? 'up' : 'down' }, changeText(total));
  };
  // 1945 英國的第一屆比四年長，從開局算到 1950 年 2 月的大選。
  const start = termStart(state);
  const term = state.month - start;
  const facts = state.outcome ? [] : [`任期第 ${term} / ${state.lastElection + CONFIG.termMonths - start} 個月`, `執政陣營 ${campSeats(state.parties)} 席`,
    ...(state.politics ? [...(state.politics.system === 'cabinet' ? [] : [`${SYSTEM_NAMES[state.politics.system]}${state.politics.cohabiting ? '，共治中' : ''}`]), REGIME_NAMES[state.politics.regime], `政治資本 ${state.politics.capital}`] : [])];
  return h('header', { class: 'status' },
    h('div', { class: 'view' }, nationScene(state, `${scene}${state.dlc?.length ? `，已開 ${state.dlc.length} 個 DLC` : ''}`, state.dlc ?? []), h('div', { class: 'status-top' }, h('h1', { tabindex: -1 }, title), menu)),
    facts.length > 0 && h('p', { class: 'term' }, facts.map((f) => h('span', null, f))),
    h('dl', { class: 'stats' }, STATS.map((s) =>
      h('div', { class: state.stats[s] < (s === 'treasury' ? 0 : 35) ? 'low' : '' },
        h('dt', null, statIcon(s), STAT_NAMES[s]), h('dd', null, statText(state.stats[s]), delta(s), meter(state.stats[s]))))));
}

/** 一項數值的本月變化，點開可以看每個來源。 */
function changeRow(name: string, picture: Node, value: number, changes: Change[], bar: boolean): HTMLElement {
  const total = changes.reduce((sum, c) => sum + c.delta, 0);
  const shown = Math.round(total * 10) / 10;
  return h('details', { class: 'change' },
    h('summary', null,
      picture, h('span', { class: 'name' }, name),
      h('span', { class: 'value' }, (bar ? supportText : statText)(value)),
      h('span', { class: `delta ${shown > 0 ? 'up' : shown < 0 ? 'down' : ''}` }, changeText(total)),
      bar && meter(value)),
    changes.length > 0
      ? h('ul', null, changes.map((c) => h('li', null, h('span', null, sourceName(c.source)), h('span', null, isBlind() ? (c.delta > 0 ? '加分' : '扣分') : signed(c.delta)))))
      : h('p', null, '本月沒有變化。'));
}

export function reportView(state: GameState, report: MonthReport, next: { label: string; go: () => void }, awards: AchievementId[] = []): HTMLElement {
  const picks = state.history.find((x) => x.month === report.month)?.picks ?? [];
  const changesOf = (kind: Change['kind'], key: GroupId | StatId) => report.changes.filter((c) => c.kind === kind && c.key === key);
  const debt = state.debtMonths ?? 0;
  return h('main', null,
    !state.outcome && debt > 0 && h('p', { class: 'warning', role: 'alert' },
      `國庫已經連續 ${debt} 個月低於 ${CONFIG.bankruptcy.limit}，滿 ${CONFIG.bankruptcy.months} 個月國家就會破產。`),
    (report.news ?? []).length > 0 && h('section', { class: 'sheet' }, h('h2', null, '本月新聞'),
      h('ul', { class: 'news-list' }, report.news!.map((item) => {
        const { title, text, scene, good } = newsText(item, state);
        return h('li', { class: good ? 'good' : 'bad' }, scenePicture(scene), h('div', null, h('h3', null, title), h('p', null, text)));
      }))),
    freshAwards(awards),
    report.election && electionNight(state, report.election),
    h('section', { class: 'sheet' },
      h('h2', null, '人民怎麼說'),
      h('ul', { class: 'voices' }, monthVoices(state, report, POLICIES, VOICE_LINES).map((v) =>
        h('li', { class: `tone-${v.tone}` },
          groupPortrait(v.group, v.support),
          h('div', null, h('p', null, `「${v.text}」`),
            h('span', null, `${GROUP_NAMES[v.group]}，${isBlind() ? '' : `支持度 ${round(v.support)}，`}${TONE_NAMES[v.tone]}`)))))),
    h('section', { class: 'sheet' },
      h('h2', null, '你批准的政策'),
      h('ul', { class: 'results' }, picks.map((id) => {
        const vote = report.votes.find((v) => v.policyId === id);
        const passed = vote?.passed ?? true;
        const policy = POLICY_BY_ID.get(id);
        const wait = passed && policy && policy.implementationMonths > 0 ? `，${policy.implementationMonths} 個月後生效` : '';
        return h('li', null, policy && policyScene(policy), h('span', null, sourceName(id)),
          h('span', { class: passed ? 'ok' : 'no' }, vote
            ? `${passed ? '通過' : '否決'}${isBlind() ? '' : `，${Math.floor(vote.votes)} 票（門檻 ${vote.threshold}）`}${wait}` : '已執行'));
      }))),
    h('section', { class: 'sheet' },
      h('h2', null, '各群體支持度'), h('p', { class: 'hint' }, '點一下看變化來自哪裡。'),
      groupEntries(state.groups).map(([g, { support }]) => changeRow(GROUP_NAMES[g], groupPortrait(g, support), support, changesOf('support', g), true))),
    h('section', { class: 'sheet' },
      h('h2', null, '國家數值'),
      STATS.map((s) => changeRow(STAT_NAMES[s], statIcon(s), state.stats[s], changesOf('stat', s), false))),
    h('div', { class: 'bar' }, h('button', { type: 'button', class: 'primary', onclick: next.go }, next.label)));
}

/** 依國家狀態與下台方式給的歷史評價。 */
export function legacy(state: GameState): { grade: string; verdict: string } {
  const { trust, economy, treasury, liberty, stability, checks } = state.stats;
  const wealth = Math.min(100, Math.max(0, 50 + treasury / 2));
  const score = averageSupport(state.groups) * 0.2 + trust * 0.15 + economy * 0.2 + wealth * 0.1 + liberty * 0.13 + checks * 0.1 + stability * 0.12
    - (state.outcome === 'complete' ? 0 : state.outcome === 'defeat' ? 5 : 20);
  const grade = score >= 70 ? 'S' : score >= 62 ? 'A' : score >= 54 ? 'B' : score >= 45 ? 'C' : 'D';
  if (state.politics?.regime === 'authoritarian') return { grade, verdict: '課本說你帶來秩序，但沒有人敢問代價是什麼。' };
  return { grade, verdict: {
    S: '後來的每一任總理，都被拿來和你比較。', A: '人們談到你的年代，會說那時候日子不錯。', B: '有功有過，你的銅像立在一座不太大的公園裡。',
    C: '大家記得的是爭議，至於做過什麼，要查一下。', D: '你的名字成了政治課的反面教材。',
  }[grade]! };
}

export function endView(state: GameState, restart: () => void): HTMLElement {
  const months = state.month - 1;
  const [title, story] = {
    complete: ['執政圓滿', '你完成了兩屆任期'], defeat: ['敗選下台', '選民選擇了別人'], bankrupt: ['國家破產', '國庫付不出薪水，政府停擺'],
    revolution: ['人民革命', '群眾衝進總理府，你從後門離開'], coup: ['軍事政變', '戰車開上首都大道，電視台開始播放軍樂'],
    ousted: ['被迫下台', '秘書室的醜聞一件一件被翻出來，國會通過彈劾'],
    surrender: ['戰敗投降', '前線全面崩潰，敵軍兵臨城下，政府只能簽下降書'],
    breakup: ['國家分裂', '第二個地方也在公投後宣布獨立，國會要求你為國家分裂負責'],
  }[state.outcome ?? 'complete'];
  const { grade, verdict } = legacy(state);
  const tally = state.politics?.tally;
  return h('main', { class: 'end' }, h('section', { class: 'sheet' },
    h('h2', null, title),
    h('div', { class: 'grade' }, h('strong', null, grade), h('p', null, h('b', null, '歷史評價'), verdict)),
    h('p', null, `${story}，總共執政 ${months} 個月。最後的政府信任是 ${round(state.stats.trust)}。`),
    tally && h('ul', { class: 'tally-list' }, ([['弊案', tally.scandals], ['撤換部長', tally.sacked], ['抗爭', tally.protests], ['重大危機', tally.crises], ['成功化解', tally.crisesSolved], ['通過法案', ownLaws(state).length]] as const)
      .map(([name, n]) => h('li', null, h('strong', null, n), h('span', null, name)))),
    state.blind && h('p', { class: 'finding' }, '盲測結束，以下公布真實數字。'),
    h('ul', { class: 'cabinet' }, groupEntries(state.groups).map(([g, { support }]) => h('li', null, groupPortrait(g, support),
      h('span', null, `${GROUP_NAMES[g]} ${round(support)}`)))),
    h('div', { class: 'actions' }, h('button', { type: 'button', class: 'primary', onclick: restart }, '回到開局設定'))),
    h('section', { class: 'sheet' }, h('h2', null, '歷史條目'), article(state)),
    h('section', { class: 'sheet' }, h('h2', null, '時光軸'), timeline(state)));
}

export const monthTitle = (state: GameState, phase: 'report' | 'choose') =>
  phase === 'report' ? `${monthText(state.month - 1)}月報` : `${monthText(state.month)}${isCampaign(state) ? '競選' : '提案'}`;
