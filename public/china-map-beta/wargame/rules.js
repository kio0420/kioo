// War-game rules for the China map beta. Pure functions over a plain state object so the same
// file runs in the page and in Node (for tests and AI-vs-AI runs). No DOM access here.
(function (root) {
  'use strict';

  const SIDES = ['紅軍', '藍軍'];
  const TERRAIN = [
    { name: '平原', move: 1, def: 1 },
    { name: '山地', move: 2, def: 1.5 },
    { name: '荒漠', move: 2, def: 1.2 },
  ];
  const ROAD = 1, RAIL = 2, HSR = 4, SEA = 8;
  const AP_MAX = 8;
  const TURN_LIMIT = 30;
  const REINFORCE = [0, 1, 2]; // per turn, by region value (none / major city / capital)
  const START = [2, 4, 6];     // starting troops by region value

  // Combat results table: rows are odds buckets, columns the die (1-6).
  const ODDS = [0.5, 1, 1.5, 2, 3]; // bucket boundaries
  const CRT = [
    ['AE', 'AE', 'AR', 'AR', 'AR', 'EX'],
    ['AE', 'AR', 'AR', 'EX', 'EX', 'DR'],
    ['AR', 'AR', 'EX', 'EX', 'DR', 'DR'],
    ['AR', 'EX', 'EX', 'DR', 'DR', 'DE'],
    ['EX', 'EX', 'DR', 'DR', 'DE', 'DE'],
    ['EX', 'DR', 'DR', 'DE', 'DE', 'DE'],
  ];
  const RESULT = { AE: '進攻方潰敗', AR: '進攻受挫', EX: '兩敗俱傷', DR: '守軍撤退', DE: '守軍殲滅' };

  // Scenarios: who owns each province at the start (province code = first two digits).
  const SCENARIOS = {
    ns: {
      name: '南北對峙',
      note: '北方紅軍（含江蘇、安徽）對南方藍軍，大致沿淮河、長江中游與秦嶺對峙。',
      side: (prov) => (['31', '33', '35', '36', '42', '43', '44', '45', '46', '50', '51', '52', '53', '54', '81', '82'].includes(prov) ? 1 : 0),
    },
    ew: {
      name: '東西對峙',
      note: '沿海與中原的紅軍，對內陸與西部的藍軍。',
      side: (prov) => (['15', '45', '50', '51', '52', '53', '54', '61', '62', '63', '64', '65', '14', '43', '42'].includes(prov) ? 1 : 0),
    },
  };

  // board.json → { regions: Map(code → {code, lon, lat, terrain, value, km2, nb: Map(code → flags)}) }
  function makeBoard(raw) {
    const regions = new Map();
    for (const [code, [lon, lat, terrain, value, km2]] of Object.entries(raw.r)) {
      regions.set(code, { code, lon, lat, terrain, value, km2, nb: new Map() });
    }
    for (const [a, b, f] of raw.e) {
      const A = regions.get(a), B = regions.get(b);
      if (!A || !B) continue;
      A.nb.set(b, f);
      B.nb.set(a, f);
    }
    return { regions };
  }

  function newGame(board, scenario = 'ns', ai = [false, true]) {
    const sc = SCENARIOS[scenario] || SCENARIOS.ns;
    const own = {}, troops = {};
    for (const r of board.regions.values()) {
      own[r.code] = sc.side(r.code.slice(0, 2));
      troops[r.code] = START[r.value];
    }
    return { v: 1, scenario, turn: 1, side: 0, ap: AP_MAX, own, troops, ai: ai.slice(), log: [{ t: 1, s: 0, msg: `${sc.name}：第 1 回合，${SIDES[0]}先行動。` }], winner: null };
  }

  // Regions of `side` connected to one of its capitals through its own territory.
  function supplied(board, st, side) {
    const out = new Set();
    const queue = [];
    for (const r of board.regions.values()) if (r.value === 2 && st.own[r.code] === side) { out.add(r.code); queue.push(r.code); }
    while (queue.length) {
      const c = queue.pop();
      for (const n of board.regions.get(c).nb.keys()) if (!out.has(n) && st.own[n] === side) { out.add(n); queue.push(n); }
    }
    return out;
  }

  // Every legal destination for troops in `from`: { to, kind: move|attack|rail|road, cost, sea }.
  function targets(board, st, from, sup = supplied(board, st, st.side)) {
    if (st.troops[from] < 2) return [];
    return reach(board, st, from, sup).filter((t) => t.cost <= st.ap);
  }

  // Destinations from `from` regardless of troops and action points. Rail and road links are
  // symmetric, so reach(x) also lists the own regions that can send troops to x.
  function reach(board, st, from, sup) {
    const side = st.side;
    const R = board.regions.get(from);
    if (!R || st.own[from] !== side) return [];
    const best = new Map();
    const offer = (t) => { const cur = best.get(t.to); if (!cur || t.cost < cur.cost) best.set(t.to, t); };

    for (const [n, f] of R.nb) {
      const T = board.regions.get(n);
      const paved = f & (ROAD | RAIL | HSR);
      const cost = paved ? 1 : TERRAIN[T.terrain].move;
      offer({ to: n, kind: st.own[n] === side ? 'move' : 'attack', cost, sea: !!(f & SEA) && !paved });
    }
    if (sup.has(from)) {
      // Rail: any distance through own supplied territory along rail links, one action.
      const seen = new Set([from]);
      const queue = [from];
      while (queue.length) {
        const c = queue.pop();
        for (const [n, f] of board.regions.get(c).nb) {
          if (seen.has(n) || !(f & (RAIL | HSR)) || st.own[n] !== side || !sup.has(n)) continue;
          seen.add(n); queue.push(n);
          offer({ to: n, kind: 'rail', cost: 1 });
        }
      }
      // Road march: up to 3 borders through own territory along road links, one action.
      let frontier = [from];
      const seenR = new Set([from]);
      for (let d = 0; d < 3; d++) {
        const next = [];
        for (const c of frontier) for (const [n, f] of board.regions.get(c).nb) {
          if (seenR.has(n) || !(f & ROAD) || st.own[n] !== side) continue;
          seenR.add(n); next.push(n);
          offer({ to: n, kind: 'road', cost: 1 });
        }
        frontier = next;
      }
    }
    // Adjacent own regions keep their plain "move" label when the cost is the same.
    for (const n of R.nb.keys()) {
      const t = best.get(n);
      if (t && st.own[n] === side && t.kind !== 'move') t.kind = 'move';
    }
    return [...best.values()];
  }

  function defenceMult(board, st, code, supDef) {
    const R = board.regions.get(code);
    return TERRAIN[R.terrain].def * (R.value === 2 ? 1.25 : 1) * (supDef ? 1 : 0.5);
  }

  // Odds the attacker would face, before the die roll.
  function odds(board, st, from, to, n, sea, sup = supplied(board, st, st.side)) {
    const def = st.own[to];
    const supDef = def < 0 ? true : supplied(board, st, def).has(to);
    const a = n * (sup.has(from) ? 1 : 0.5) * (sea ? 0.5 : 1);
    const d = st.troops[to] * defenceMult(board, st, to, supDef);
    return { a, d, ratio: d > 0 ? a / d : Infinity, col: d > 0 ? ODDS.filter((x) => a / d >= x).length : 5 };
  }

  const nameOf = (board, code, names) => (names ? names(code) : code);

  function spend(st, cost) {
    if (cost > st.ap) throw new Error('行動點不足');
    st.ap -= cost;
  }

  // Move or attack. Returns a result object describing what happened.
  function act(board, st, from, to, n, rng = Math.random, names) {
    if (st.winner != null) throw new Error('遊戲已結束');
    const sup = supplied(board, st, st.side);
    const t = targets(board, st, from, sup).find((x) => x.to === to);
    if (!t) throw new Error('不能移動到那裡');
    n = Math.max(1, Math.min(Math.floor(n), st.troops[from] - 1));
    const side = st.side;
    const A = nameOf(board, from, names), B = nameOf(board, to, names);

    if (t.kind !== 'attack') {
      spend(st, t.cost);
      st.troops[from] -= n;
      st.troops[to] += n;
      const how = t.kind === 'rail' ? '鐵路調動' : t.kind === 'road' ? '公路行軍' : '移動';
      return logIt(st, { kind: 'move', from, to, n, msg: `${SIDES[side]}${how}：${A} → ${B}，${n} 個師。` });
    }

    spend(st, t.cost);
    const o = odds(board, st, from, to, n, t.sea, sup);
    const D = st.troops[to];
    st.troops[from] -= n;
    if (D === 0) {
      capture(board, st, to, side, n);
      return logIt(st, { kind: 'attack', from, to, n, code: 'DE', die: 0, captured: true, msg: `${SIDES[side]}進佔無人防守的${B}。` });
    }
    const die = 1 + Math.floor(rng() * 6);
    const code = CRT[o.col][die - 1];
    let aLoss = 0, dLoss = 0, captured = false, retreatTo = null;
    if (code === 'AE') aLoss = Math.ceil(n * 0.75);
    else if (code === 'AR') { aLoss = Math.ceil(n * 0.4); dLoss = Math.floor(D * 0.1); }
    else if (code === 'EX') { aLoss = dLoss = Math.ceil(Math.min(n, D) * 0.5); }
    else if (code === 'DR') { dLoss = Math.ceil(D * 0.4); aLoss = Math.floor(n * 0.1); }
    else if (code === 'DE') { dLoss = D; aLoss = Math.floor(n * 0.1); }
    aLoss = Math.min(aLoss, n);
    dLoss = Math.min(dLoss, D);
    let left = D - dLoss;
    const survivors = n - aLoss;

    if (code === 'DR' && left > 0 && survivors > 0) {
      // Defenders fall back to their strongest neighbouring region, if they have one.
      const def = st.own[to];
      let best = null;
      for (const nb of board.regions.get(to).nb.keys()) if (st.own[nb] === def && (best == null || st.troops[nb] > st.troops[best])) best = nb;
      if (best != null) { st.troops[best] += left; retreatTo = best; left = 0; }
    }
    if (left === 0 && survivors > 0) {
      capture(board, st, to, side, survivors);
      captured = true;
    } else {
      st.troops[to] = left;
      st.troops[from] += survivors; // the attack fails: survivors return
    }
    const ratioTxt = o.ratio === Infinity ? '∞' : o.ratio >= 1 ? `${o.ratio.toFixed(1)}:1` : `1:${(1 / o.ratio).toFixed(1)}`;
    let msg = `${SIDES[side]}進攻${B}（${ratioTxt}，擲 ${die}）：${RESULT[code]}，我方損失 ${aLoss}、敵方損失 ${dLoss}`;
    if (retreatTo) msg += `，守軍退往${nameOf(board, retreatTo, names)}`;
    msg += captured ? `，佔領${B}。` : '。';
    if (captured && board.regions.get(to).value === 2) msg += ` ★ 攻下省會！`;
    const res = logIt(st, { kind: 'attack', from, to, n, code, die, ratio: o.ratio, aLoss, dLoss, captured, retreatTo, msg });
    checkWinner(board, st);
    return res;
  }

  function capture(board, st, code, side, n) {
    st.own[code] = side;
    st.troops[code] = n;
  }

  function logIt(st, res) {
    st.log.push({ t: st.turn, s: st.side, msg: res.msg });
    if (st.log.length > 200) st.log.splice(0, st.log.length - 200);
    return res;
  }

  function capitals(board, st, side) {
    let n = 0;
    for (const r of board.regions.values()) if (r.value === 2 && st.own[r.code] === side) n++;
    return n;
  }

  function checkWinner(board, st) {
    if (st.winner != null) return st.winner;
    const c0 = capitals(board, st, 0), c1 = capitals(board, st, 1);
    if (c0 === 0) st.winner = 1;
    else if (c1 === 0) st.winner = 0;
    if (st.winner != null) st.log.push({ t: st.turn, s: st.winner, msg: `${SIDES[st.winner]}攻下對方所有省會，獲得勝利！` });
    return st.winner;
  }

  // Ends the current side's turn and prepares the next one (attrition, reinforcements, AP).
  function endTurn(board, st) {
    if (st.winner != null) return st;
    st.side = 1 - st.side;
    if (st.side === 0) st.turn++;
    if (st.turn > TURN_LIMIT) {
      const c0 = capitals(board, st, 0), c1 = capitals(board, st, 1);
      st.winner = c0 === c1 ? -1 : c0 > c1 ? 0 : 1;
      st.turn = TURN_LIMIT;
      st.log.push({ t: st.turn, s: 0, msg: st.winner < 0 ? `${TURN_LIMIT} 回合結束，雙方省會數相同，和局。` : `${TURN_LIMIT} 回合結束，${SIDES[st.winner]}掌握較多省會（${Math.max(c0, c1)} 對 ${Math.min(c0, c1)}），獲勝。` });
      return st;
    }
    const sup = supplied(board, st, st.side);
    let gained = 0, lost = 0;
    for (const r of board.regions.values()) {
      if (st.own[r.code] !== st.side) continue;
      if (sup.has(r.code)) { st.troops[r.code] += REINFORCE[r.value]; gained += REINFORCE[r.value]; }
      else if (st.troops[r.code] > 1) { st.troops[r.code]--; lost++; }
    }
    st.ap = AP_MAX;
    let msg = `第 ${st.turn} 回合，${SIDES[st.side]}行動：補充 ${gained} 個師`;
    if (lost) msg += `，斷補地區損失 ${lost} 個師`;
    st.log.push({ t: st.turn, s: st.side, msg: msg + '。' });
    return st;
  }

  // Greedy computer player: attack at good odds, otherwise rush reserves to the weakest front.
  // aiStep makes one move and returns its result, or null when the AI has nothing left to do.
  function aiTurn(board, st, rng = Math.random, names, onAct) {
    for (let guard = 0; guard < 40; guard++) {
      const res = aiStep(board, st, rng, names);
      if (!res) break;
      onAct?.(res);
    }
  }
  function aiStep(board, st, rng = Math.random, names) {
    const side = st.side;
    if (st.ap <= 0 || st.winner != null) return null;
    const sup = supplied(board, st, side);
    let best = null;
    for (const r of board.regions.values()) {
      if (st.own[r.code] !== side || st.troops[r.code] < 2) continue;
      for (const [to, f] of r.nb) {
        if (st.own[to] === side) continue;
        const T = board.regions.get(to);
        const paved = f & (ROAD | RAIL | HSR);
        const cost = paved ? 1 : TERRAIN[T.terrain].move;
        if (cost > st.ap) continue;
        const sea = !!(f & SEA) && !paved;
        const max = st.troops[r.code] - 1;
        const full = odds(board, st, r.code, to, max, sea, sup);
        if (full.ratio < 1.5) continue;
        // Commit enough for about 3:1 and keep the rest for other attacks.
        const per = full.a / max;
        const n = full.d === 0 ? 1 : Math.min(max, Math.ceil((full.d * 3) / per));
        const ratio = full.d === 0 ? Infinity : (n * per) / full.d;
        const score = (1 + T.value * 3) * Math.min(ratio, 4) / cost;
        if (!best || score > best.score) best = { from: r.code, to, n, score };
      }
    }
    if (best) return act(board, st, best.from, best.to, best.n, rng, names);

    // No good attack: move the biggest spare reserve to the most threatened front region.
    let need = null;
    for (const r of board.regions.values()) {
      if (st.own[r.code] !== side) continue;
      let enemy = 0;
      for (const n of r.nb.keys()) if (st.own[n] !== side) enemy += st.troops[n];
      if (!enemy) continue;
      const gap = enemy * 1.6 - st.troops[r.code] + r.value * 3;
      if (!need || gap > need.gap) need = { code: r.code, gap };
    }
    if (!need || need.gap <= 0) return null;
    let src = null;
    for (const t of reach(board, st, need.code, sup)) {
      const c = t.to;
      if (st.troops[c] < 3) continue;
      const front = [...board.regions.get(c).nb.keys()].some((n) => st.own[n] !== side);
      const spare = st.troops[c] - (front ? Math.max(3, st.troops[c] >> 1) : 1);
      if (spare >= 2 && (!src || spare > src.spare)) src = { code: c, spare };
    }
    if (!src) return null;
    const t = targets(board, st, src.code, sup).find((x) => x.to === need.code);
    if (!t) return null;
    return act(board, st, src.code, need.code, Math.min(src.spare, Math.ceil(need.gap) + 2), rng, names);
  }

  const api = { SIDES, TERRAIN, SCENARIOS, RESULT, CRT, ODDS, AP_MAX, TURN_LIMIT, REINFORCE, ROAD, RAIL, HSR, SEA, makeBoard, newGame, supplied, targets, odds, act, endTurn, aiTurn, aiStep, capitals, checkWinner };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WG = api;
})(typeof window !== 'undefined' ? window : globalThis);
