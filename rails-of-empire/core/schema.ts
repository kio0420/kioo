// T04：劇本資料的 schema 驗證。回傳錯誤清單，空陣列代表通過。
import type { Scenario } from './types.ts';

const PARTIES = ['russia', 'japan', 'qing', 'britain', 'france', 'germany', 'usa', 'domestic'];
const FACTIONS = ['russia', 'japan', 'qing'];
const NPCS = ['britain', 'france', 'germany', 'usa'];
const KINDS = ['city', 'port', 'border', 'mine'];
const TERRAINS = ['plain', 'hill', 'mount'];
const GAUGES = [1524, 1435, 1067];
const RIGHTS = ['route', 'procurement', 'advisor', 'priority'];
const EFFECTS = ['extraAction', 'allianceOnConcession', 'halfUnrestConcession', 'setSiberia', 'freeUltimatum', 'unrest', 'leaseAllowed', 'npcOffer', 'reformChoice', 'navy'];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

export function validateScenario(raw: unknown): string[] {
  const err: string[] = [];
  const need = (cond: boolean, msg: string): void => { if (!cond) err.push(msg); };
  if (!isObj(raw)) return ['劇本必須是物件'];
  for (const k of ['id', 'name', 'note']) need(isStr(raw[k]), `缺少字串欄位 ${k}`);
  for (const k of ['startTurn', 'endTurn', 'siberia', 'korea']) need(isInt(raw[k]) && (raw[k] as number) >= 0, `${k} 必須是非負整數`);
  if (isInt(raw.startTurn) && isInt(raw.endTurn)) need(raw.startTurn >= 1 && raw.endTurn <= 37 && raw.startTurn <= raw.endTurn, '回合範圍要在 1 到 37 之間');

  const nodes = new Set<string>();
  const ports = new Set<string>();
  if (!Array.isArray(raw.nodes) || raw.nodes.length === 0) err.push('nodes 必須是非空陣列');
  else raw.nodes.forEach((n: unknown, i) => {
    if (!isObj(n)) { err.push(`nodes[${i}] 不是物件`); return; }
    need(isStr(n.id), `nodes[${i}].id 缺少`);
    if (isStr(n.id)) { need(!nodes.has(n.id), `節點 id 重複：${n.id}`); nodes.add(n.id); }
    need(isStr(n.name), `${n.id}.name 缺少`);
    need(isInt(n.prod) && n.prod >= 0 && n.prod <= 6, `${n.id}.prod 要是 0 到 6`);
    need(Array.isArray(n.kinds) && n.kinds.every((k) => KINDS.includes(k as string)), `${n.id}.kinds 不合法`);
    need(isInt(n.port) && n.port >= 0, `${n.id}.port 要是非負整數`);
    if (Array.isArray(n.kinds) && n.kinds.includes('port')) { ports.add(n.id as string); need(isInt(n.port) && n.port > 0, `港口 ${n.id} 要有港口能力`); }
    else need(n.port === 0, `${n.id} 不是港口，港口能力要是 0`);
    need(PARTIES.includes(n.sovereign as string), `${n.id}.sovereign 不合法`);
    need(typeof n.frozenH1 === 'boolean', `${n.id}.frozenH1 要是 true 或 false`);
  });

  const edges = new Set<string>();
  if (!Array.isArray(raw.edges)) err.push('edges 必須是陣列');
  else raw.edges.forEach((e: unknown, i) => {
    if (!isObj(e)) { err.push(`edges[${i}] 不是物件`); return; }
    need(isStr(e.id), `edges[${i}].id 缺少`);
    if (isStr(e.id)) { need(!edges.has(e.id), `路段 id 重複：${e.id}`); edges.add(e.id); }
    need(nodes.has(e.a as string) && nodes.has(e.b as string) && e.a !== e.b, `${e.id} 兩端要是不同的已知節點`);
    need(e.len === 1 || e.len === 2 || e.len === 3, `${e.id}.len 要是 1、2、3`);
    need(TERRAINS.includes(e.terrain as string), `${e.id}.terrain 不合法`);
    need(PARTIES.includes(e.sovereign as string), `${e.id}.sovereign 不合法`);
    need(Array.isArray(e.source_ids) && e.source_ids.every(isStr), `${e.id}.source_ids 要是字串陣列`);
  });

  if (!Array.isArray(raw.built)) err.push('built 必須是陣列');
  else raw.built.forEach((b: unknown, i) => {
    if (!isObj(b)) { err.push(`built[${i}] 不是物件`); return; }
    need(edges.has(b.edge as string), `built[${i}].edge 不存在`);
    need(FACTIONS.includes(b.owner as string), `built[${i}].owner 要是俄、日、清`);
    need(GAUGES.includes(b.gauge as number), `built[${i}].gauge 不合法`);
  });

  if (raw.leases !== undefined) {
    if (!isObj(raw.leases)) err.push('leases 要是物件');
    else for (const [n, f] of Object.entries(raw.leases)) { need(ports.has(n), `租借地 ${n} 要是港口`); need(FACTIONS.includes(f as string), `租借者 ${String(f)} 不合法`); }
  }

  if (!isObj(raw.factions)) err.push('factions 必須是物件');
  else for (const f of FACTIONS) {
    const x = raw.factions[f];
    if (!isObj(x)) { err.push(`缺少勢力 ${f}`); continue; }
    for (const k of ['treasury', 'rev', 'fixed', 'cred', 'reserve', 'navy', 'ship']) need(isInt(x[k]), `${f}.${k} 要是整數`);
    need(isInt(x.cred) && x.cred >= 0 && x.cred <= 100, `${f}.cred 要在 0 到 100`);
    if (f === 'qing') {
      need(isInt(x.sov) && x.sov >= 0 && x.sov <= 100, 'qing.sov 要在 0 到 100');
      need(isInt(x.unrest) && x.unrest >= 0 && x.unrest <= 100, 'qing.unrest 要在 0 到 100');
    } else need(isInt(x.stab) && x.stab >= 0 && x.stab <= 100, `${f}.stab 要在 0 到 100`);
    need(isObj(x.troops) && Object.entries(x.troops).every(([n, v]) => nodes.has(n) && isInt(v) && v >= 0), `${f}.troops 要是 節點→非負整數`);
  }

  const loanIds = new Set<string>();
  if (!Array.isArray(raw.loans)) err.push('loans 必須是陣列');
  else raw.loans.forEach((l: unknown, i) => {
    if (!isObj(l)) { err.push(`loans[${i}] 不是物件`); return; }
    need(isStr(l.id) && !loanIds.has(l.id), `loans[${i}].id 缺少或重複`);
    if (isStr(l.id)) loanIds.add(l.id);
    need(FACTIONS.includes(l.debtor as string), `${l.id}.debtor 不合法`);
    need(Array.isArray(l.creditors) && l.creditors.length > 0 && l.creditors.every((c) => isObj(c) && PARTIES.includes(c.party as string) && isInt(c.share) && c.share > 0)
      && (l.creditors as Obj[]).reduce((a, c) => a + (c.share as number), 0) === 100, `${l.id}.creditors 比例要合計 100`);
    need(isInt(l.P) && l.P > 0 && isInt(l.bal) && l.bal >= 0 && l.bal <= l.P, `${l.id} 本金與餘額不合法`);
    need(isInt(l.r) && l.r >= 1 && l.r <= 4, `${l.id}.r 要在 1 到 4`);
    need(isInt(l.n) && l.n >= 4 && l.n <= 40, `${l.id}.n 要在 4 到 40`);
    need(l.collateral === null || l.collateral === 'customs' || l.collateral === 'salt' || l.collateral === 'mine' || (typeof l.collateral === 'string' && edges.has(l.collateral.slice(5)) && l.collateral.startsWith('edge:')), `${l.id}.collateral 不合法`);
    need(Array.isArray(l.rights) && l.rights.length <= 3 && l.rights.every((r) => RIGHTS.includes(r as string)), `${l.id}.rights 不合法`);
    need(Array.isArray(l.routeEdges) && l.routeEdges.length <= 2 && l.routeEdges.every((e) => edges.has(e as string)), `${l.id}.routeEdges 不合法`);
  });
  if (Array.isArray(raw.loans)) {
    const used = new Map<string, string>();
    for (const l of raw.loans as Obj[]) {
      if (l.collateral === null) continue;
      const k = `${String(l.debtor)}:${String(l.collateral)}`;
      need(!used.has(k), `擔保品重複抵押：${k}（F9）`);
      used.set(k, l.id as string);
    }
  }

  if (raw.concessions !== undefined) {
    if (!Array.isArray(raw.concessions)) err.push('concessions 要是陣列');
    else raw.concessions.forEach((c: unknown, i) => {
      if (!isObj(c)) { err.push(`concessions[${i}] 不是物件`); return; }
      need(FACTIONS.includes(c.holder as string) && c.holder !== 'qing', `concessions[${i}].holder 要是俄或日`);
      need(Array.isArray(c.edges) && c.edges.length > 0 && c.edges.every((e) => edges.has(e as string)), `concessions[${i}].edges 要是已知路段`);
      need(Array.isArray(c.zone) && c.zone.every((z) => ['police', 'tax', 'mine'].includes(z as string)), `concessions[${i}].zone 不合法`);
      need(['short', 'long', 'lease'].includes(c.term as string), `concessions[${i}].term 不合法`);
      need(c.redeemFrom === null || isInt(c.redeemFrom), `concessions[${i}].redeemFrom 要是整數或 null`);
    });
  }
  if (raw.alliances !== undefined) {
    if (!Array.isArray(raw.alliances)) err.push('alliances 要是陣列');
    else raw.alliances.forEach((a: unknown, i) => {
      need(isObj(a) && Array.isArray(a.parties) && a.parties.length === 2 && a.parties.every((p) => FACTIONS.includes(p as string)) && a.parties[0] !== a.parties[1] && typeof a.secret === 'boolean', `alliances[${i}] 不合法`);
    });
  }
  if (raw.scoring !== undefined) {
    const sc = raw.scoring;
    if (!isObj(sc) || !isObj(sc.russia) || !isObj(sc.japan) || !isObj(sc.qing)) err.push('scoring 要有 russia、japan、qing');
    else {
      for (const k of ['vla', 'dal', 'directCap', 'edgePer', 'edgeCap']) need(isInt(sc.russia[k]) && (sc.russia[k] as number) >= 0, `scoring.russia.${k} 要是非負整數`);
      for (const k of ['koreaPer2', 'koreaCap']) need(isInt(sc.japan[k]) && (sc.japan[k] as number) >= 0, `scoring.japan.${k} 要是非負整數`);
      for (const k of ['sovPct', 'edgePer', 'edgeCap']) need(isInt(sc.qing[k]) && (sc.qing[k] as number) >= 0, `scoring.qing.${k} 要是非負整數`);
      if (!Array.isArray(sc.japan.corridors)) err.push('scoring.japan.corridors 要是陣列');
      else (sc.japan.corridors as unknown[]).forEach((c, i) => {
        need(isObj(c) && isStr(c.id) && isStr(c.name) && Array.isArray(c.edges) && c.edges.length > 0 && c.edges.every((e) => edges.has(e as string)) && isInt(c.full) && isInt(c.consent), `scoring.japan.corridors[${i}] 不合法`);
      });
    }
  }

  if (!Array.isArray(raw.events)) err.push('events 必須是陣列');
  else raw.events.forEach((ev: unknown, i) => {
    if (!isObj(ev)) { err.push(`events[${i}] 不是物件`); return; }
    need(isInt(ev.turn) && isInt(raw.startTurn) && isInt(raw.endTurn) && ev.turn >= raw.startTurn && ev.turn <= raw.endTurn, `事件 ${String(ev.id)} 的回合不在劇本範圍內`);
    need(isStr(ev.id) && isStr(ev.name), `events[${i}] 要有 id 與 name`);
    need(Array.isArray(ev.effects) && ev.effects.every((x) => isObj(x) && EFFECTS.includes(x.type as string)), `事件 ${String(ev.id)} 的效果不合法`);
    if (Array.isArray(ev.effects)) for (const x of ev.effects as Obj[]) {
      if (x.type === 'npcOffer') need(NPCS.includes(x.lender as string) && FACTIONS.includes(x.debtor as string) && isInt(x.P) && isInt(x.n) && ['A', 'B', 'C', 'D'].includes(x.grade as string), `事件 ${String(ev.id)} 的 npcOffer 不合法`);
      if (x.type === 'leaseAllowed') need(Array.isArray(x.nodes) && x.nodes.every((n) => ports.has(n as string)), `事件 ${String(ev.id)} 只能租借港口`);
    }
  });
  return err;
}

export function loadScenario(raw: unknown): Scenario {
  const err = validateScenario(raw);
  if (err.length > 0) throw new Error(`劇本資料錯誤：\n${err.join('\n')}`);
  return raw as Scenario;
}
