// 每回合給玩家的決定：最多 max_decisions 個（規格第 10 節：2 到 4 個重要決定）。
import { FORM_NAME, isElection, phaseName, su } from './sim.ts';
import type { Content, Decision, State } from './types.ts';

export interface Choice { label: string; decision: Decision }
export interface Offer { title: string; choices: Choice[] }

const nameOf = (c: Content, st: string) => c.scenario.stations.find((s) => s.id === st)?.name ?? st;

/** 依重要性排序：待決事件 → 被退回 → 設不設站 → 徵收方式 → 第二家顧問 → 選前承諾 → 接駁。 */
export function offers(s: State, content: Content): Offer[] {
  const out: Offer[] = [];
  for (const ev of s.pending) {
    const def = content.events.find((e) => e.id === ev.id)!;
    out.push({ title: `${def.title}（${nameOf(content, ev.station)}${su(content)}）`, choices: def.choices.map((ch, i) => ({ label: ch.text, decision: { kind: 'event', station: ev.station, event: ev.id, choice: i } })) });
  }
  for (const pr of s.projects) {
    const n = nameOf(content, pr.station);
    if (pr.returned) {
      out.push({ title: `財政機關退回${n}${su(content)}（報告自償率 ${(pr.reported_sl * 100).toFixed(0)}%）`, choices: [
        ...(pr.consulted_twice ? [] : [{ label: '請第二家顧問重估（0.3 億、1 季）', decision: { kind: 'consult', station: pr.station } as Decision }]),
        { label: '政治拍板照樣核定（信任下降）', decision: { kind: 'override', station: pr.station } },
        { label: '不設站', decision: { kind: 'veto', station: pr.station } },
      ] });
    }
  }
  for (const pr of s.projects) {
    if (pr.phase !== 'idea' && pr.phase !== 'cancelled') continue;
    const n = nameOf(content, pr.station);
    out.push({ title: `${n}${su(content)}要不要設？（目前：${phaseName(pr.phase)}）`, choices: [
      { label: content.scenario.kind === 'metro' ? '宣布要蓋' : '宣布設站', decision: { kind: 'announce', station: pr.station } },
      ...(pr.phase === 'idea' ? [{ label: content.scenario.kind === 'metro' ? '宣布不蓋' : '宣布不設站', decision: { kind: 'veto', station: pr.station } as Decision }] : []),
    ] });
  }
  for (const pr of s.projects) {
    if (!['eia', 'approve'].includes(pr.phase) || pr.k !== null || pr.returned) continue;
    out.push({ title: `${nameOf(content, pr.station)}${su(content)}怎麼徵收？（沒選就用 1.2 倍）`, choices: [
      { label: '公告現值強制徵收（快 1 季，抗爭與訴訟多，信任下降）', decision: { kind: 'acquire', station: pr.station, k: 1 } },
      { label: '接近市價協議價購（1.2 倍）', decision: { kind: 'acquire', station: pr.station, k: 1.2 } },
      { label: '高於市價（1.4 倍，最少抗爭）', decision: { kind: 'acquire', station: pr.station, k: 1.4 } },
    ] });
  }
  if (content.scenario.kind === 'metro') {
    for (const pr of s.projects) {
      if (!['plan', 'eia'].includes(pr.phase) || pr.form !== null) continue;
      const n = nameOf(content, pr.station);
      out.push({ title: `${n}要用什麼構造？（沒選就是${FORM_NAME.mixed}）`, choices: [
        { label: '全地下（貴、施工久，完工後沒有景觀爭議）', decision: { kind: 'form', station: pr.station, form: 'underground' } },
        { label: `${FORM_NAME.mixed}（折衷）`, decision: { kind: 'form', station: pr.station, form: 'mixed' } },
        { label: '全高架（便宜、快，沿線與環保團體反對）', decision: { kind: 'form', station: pr.station, form: 'elevated' } },
      ] });
    }
    for (const pr of s.projects) {
      if (!['plan', 'eia'].includes(pr.phase) || pr.bot !== null) continue;
      const n = nameOf(content, pr.station);
      out.push({ title: `${n}要政府自辦還是 BOT？（沒選就是自辦）`, choices: [
        { label: `BOT（政府只出 ${(content.params.bot_gov_share * 100).toFixed(0)}%，招商多 ${content.params.bot_tender} 季，運量不足要補貼）`, decision: { kind: 'bot', station: pr.station, bot: true } },
        { label: '政府自辦（超支全由政府付）', decision: { kind: 'bot', station: pr.station, bot: false } },
      ] });
    }
    const active = s.projects.filter((pr) => ['approve', 'acquire', 'build'].includes(pr.phase));
    if (active.length > 1 && s.priority === null) {
      out.push({ title: '兩條線同時進行，施工時先顧哪一條？', choices: active.map((pr) => ({ label: `先顧${nameOf(content, pr.station)}`, decision: { kind: 'priority', station: pr.station } as Decision })) });
    }
  }
  for (const pr of s.projects) {
    if (pr.phase !== 'plan' || pr.consulted_twice) continue;
    out.push({ title: `${nameOf(content, pr.station)}${su(content)}的顧問報告要再找一家確認嗎？`, choices: [
      { label: '請第二家顧問（0.3 億、延 1 季，誤差變小）', decision: { kind: 'consult', station: pr.station } },
    ] });
  }
  const nextElection = [...Array(content.scenario.election_every).keys()].map((k) => s.turn + 1 + k).find((t) => isElection(content, t));
  for (const pr of s.projects) {
    if (!['plan', 'eia', 'approve'].includes(pr.phase) || pr.promise !== null || nextElection === undefined) continue;
    out.push({ title: `要公開承諾${nameOf(content, pr.station)}${su(content)}在選前動工嗎？`, choices: [
      { label: `承諾在第 ${nextElection} 回合前動工（做到加分，跳票扣信任）`, decision: { kind: 'promise', station: pr.station, turn: nextElection } },
    ] });
  }
  if (content.scenario.kind !== 'metro') for (const county of [...new Set(content.scenario.zones.map((z) => z.county))]) {
    if (s.shuttles.includes(county)) continue;
    const pr = s.projects.find((x) => content.scenario.stations.find((st) => st.id === x.station)?.county === county);
    if (pr?.phase !== 'cancelled') continue;
    out.push({ title: `${county}沒有設站，要改做往既有高鐵站的快捷接駁嗎？`, choices: [
      { label: '開辦接駁（0.3 億，之後每季 0.1 億）', decision: { kind: 'shuttle', county } },
    ] });
  }
  return out.slice(0, content.params.max_decisions);
}
