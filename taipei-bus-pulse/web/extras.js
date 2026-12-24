// Gamma: 常用站牌 (saved in this browser), 到站提醒 (while the page is open) and 異常警示
// (a long wait or buses missing, from live ETAs and the published headways).
// app.js calls the hooks; the decisions are in extras-core.js.
import { routeSchedule, taipeiClock } from "./planner.js";
import { FAV_KEY, parseFavs, serializeFavs, toggleFav, favId, checkReminder, serviceNow, routeAlert, stopAlert, alertText } from "./extras-core.js";

const REM_MIN_KEY = "tbp-gamma-remind-min";
const DIR_NAME = ["去程", "返程"];

export function initExtras(ctx) {
  const { $, esc, cityTag } = ctx;
  const store = (() => {
    try {
      return window.localStorage;
    } catch {
      return null; // storage blocked: favourites last until the page is closed
    }
  })();
  const S = {
    favs: parseFavs(store?.getItem(FAV_KEY)),
    rems: [], // {id, city, route_id, go_back, stop_id, route, stop, minutes}
    etas: new Map(), // "CITY:route_id" -> Map stop_id -> eta row (favourites and reminders)
    scan: null, // {at, rows} of the last 異常路線 scan
    scanning: false,
  };
  const remMin = () => Number($("rem-min").value) || 3;
  {
    const saved = Number(store?.getItem(REM_MIN_KEY));
    if ([1, 3, 5, 10].includes(saved)) $("rem-min").value = String(saved);
  }
  const saveFavs = () => {
    try {
      store?.setItem(FAV_KEY, serializeFavs(S.favs));
    } catch {
      /* full or blocked: keep the list for this visit */
    }
  };
  const routeOf = (city, rid) => ctx.findRoute(`${city}:${rid}`);
  const svc = (route, gb) => serviceNow(route?.times ? routeSchedule(route.times, gb) : null, taipeiClock());

  // ------------------------------------------------------------ buttons in the stop list
  function stopButtons(route, gb, stop) {
    const f = { city: route.city, route_id: route.route_id, go_back: gb, stop_id: stop.stop_id };
    const id = favId(f);
    const fav = S.favs.some((x) => favId(x) === id);
    const rem = S.rems.some((x) => x.id === id);
    return (
      `<button type="button" class="x-btn x-fav" data-x="fav" data-stop="${esc(stop.stop_id)}" aria-pressed="${fav}" title="${fav ? "從常用站牌移除" : "加入常用站牌"}" aria-label="${fav ? "從常用站牌移除" : "加入常用站牌"}">${fav ? "★" : "☆"}</button>` +
      `<button type="button" class="x-btn x-rem" data-x="rem" data-stop="${esc(stop.stop_id)}" aria-pressed="${rem}" title="${rem ? "取消到站提醒" : `車快到時提醒（${remMin()} 分鐘前）`}">${rem ? "提醒中" : "提醒"}</button>`
    );
  }
  function onStopClick(e, route, gb, list, toward) {
    const b = e.target.closest("button[data-x]");
    if (!b) return false;
    const stop = list.find((s) => String(s.stop_id) === b.dataset.stop);
    if (!stop) return true;
    const base = { city: route.city, route_id: route.route_id, go_back: gb, stop_id: stop.stop_id, route: route.name_zh, stop: stop.name_zh, toward };
    if (b.dataset.x === "fav") {
      const r = toggleFav(S.favs, base);
      if (r.full) ctx.flash("常用站牌最多 30 個，請先移除一些");
      S.favs = r.favs;
      saveFavs();
    } else {
      const id = favId(base);
      if (S.rems.some((x) => x.id === id)) S.rems = S.rems.filter((x) => x.id !== id);
      else {
        S.rems.push({ ...base, id, minutes: remMin() });
        if ("Notification" in window && Notification.permission === "default") Notification.requestPermission().catch(() => {});
      }
    }
    ctx.rerenderStops();
    renderFavs();
    return true;
  }

  // ------------------------------------------------------------ reminders
  function fire(rem, eta) {
    const text = `${rem.route}（往${rem.toward || DIR_NAME[rem.go_back]}）快到${rem.stop}了：${eta.text}`;
    const bar = $("rem-banner");
    $("rem-text").textContent = text;
    bar.hidden = false;
    try {
      if ("Notification" in window && Notification.permission === "granted") new Notification("公車快到了", { body: text, tag: rem.id });
    } catch {
      /* some browsers only allow notifications from a service worker: the banner is enough */
    }
  }
  function checkReminders(city, rid, etaMap) {
    const keep = [];
    for (const r of S.rems) {
      if (r.city !== city || r.route_id !== rid) {
        keep.push(r);
        continue;
      }
      const e = etaMap.get(r.stop_id);
      const { fire: f, done } = checkReminder(r, e);
      if (f) fire(r, e);
      if (!done) keep.push(r);
    }
    if (keep.length !== S.rems.length) {
      S.rems = keep;
      ctx.rerenderStops();
    }
  }

  // ------------------------------------------------------------ the selected route
  // Called by app.js after each ETA refresh of the selected route.
  function onRouteEta(route, stops, etaMap) {
    checkReminders(route.city, route.route_id, etaMap);
    S.etas.set(`${route.city}:${route.route_id}`, etaMap);
    const el = $("route-alert");
    const texts = [];
    for (const gb of [0, 1]) {
      const list = (gb ? stops?.back : stops?.go) ?? [];
      if (list.length < 2) continue;
      const { running, headwayMin } = svc(route, gb);
      const a = routeAlert(list.map((s) => etaMap.get(s.stop_id)), headwayMin, running);
      if (a) texts.push(`${DIR_NAME[gb]}${alertText(a, headwayMin, list.map((s) => s.name_zh))}`);
    }
    el.hidden = !texts.length;
    el.textContent = texts.length ? `${texts.join("；")}（依即時預估和公告班距推算）` : "";
    renderFavs();
  }

  // ------------------------------------------------------------ polling for favourites
  const wanted = () => {
    const keys = new Map();
    for (const f of [...S.favs, ...S.rems]) keys.set(`${f.city}:${f.route_id}`, { city: f.city, route_id: f.route_id });
    return [...keys.values()];
  };
  // Called by app.js on every refresh; reads the ETAs of the favourites' and reminders' routes.
  async function poll(currentKey) {
    const src = ctx.getSource();
    if (!src) return;
    const showFavs = favsVisible();
    const routes = wanted().filter((r) => `${r.city}:${r.route_id}` !== currentKey && (showFavs || S.rems.some((x) => x.city === r.city && x.route_id === r.route_id)));
    await Promise.all(
      routes.map(async (r) => {
        const route = routeOf(r.city, r.route_id) ?? { ...r };
        try {
          const eta = await src.eta(route);
          const m = new Map(eta.stops.map((e) => [e.stop_id, e]));
          S.etas.set(`${r.city}:${r.route_id}`, m);
          checkReminders(r.city, r.route_id, m);
        } catch {
          /* the next poll tries again; the list shows what it had */
        }
      }),
    );
    renderFavs();
  }
  const keepAwake = () => S.rems.length > 0;

  // ------------------------------------------------------------ 常用站牌 panel
  const favsVisible = () => !ctx.routeSelected() && !$("search").value.trim() && !ctx.planning();
  function renderFavs() {
    const box = $("favs");
    box.hidden = !favsVisible();
    if (box.hidden) return;
    const rows = S.favs.map((f) => {
      const e = S.etas.get(`${f.city}:${f.route_id}`)?.get(f.stop_id);
      const route = routeOf(f.city, f.route_id);
      const { running, headwayMin } = svc(route, f.go_back);
      const a = stopAlert(e, headwayMin, running);
      const cls = e && e.eta_code === 0 ? (e.eta_seconds < 180 ? "soon" : "ok") : "";
      const rem = S.rems.some((x) => x.id === favId(f));
      return `<li class="x-fav-row">
        <button type="button" class="x-go" data-key="${esc(`${f.city}:${f.route_id}`)}">${cityTag(f.city)}<span class="r-name">${esc(f.route)}</span>
          <span class="x-stop">${esc(f.stop)}<span class="r-od">往${esc(f.toward || DIR_NAME[f.go_back])}${rem ? "・提醒中" : ""}</span></span>
          <span class="eta ${cls}">${esc(e ? e.text : "–")}</span></button>
        ${a ? `<div class="x-alert">${esc(alertText(a, headwayMin))}</div>` : ""}
        <button type="button" class="x-btn x-del" data-del="${esc(favId(f))}" title="從常用站牌移除" aria-label="從常用站牌移除 ${esc(f.route)} ${esc(f.stop)}">×</button>
      </li>`;
    });
    $("favs-list").innerHTML = rows.join("");
    $("favs-empty").hidden = S.favs.length > 0;
    const others = S.rems.filter((r) => !S.favs.some((f) => favId(f) === r.id));
    $("rems-list").innerHTML = others
      .map((r) => `<li class="x-rem-row">${cityTag(r.city)}<span>${esc(r.route)} 在${esc(r.stop)}，${r.minutes} 分鐘前提醒</span><button type="button" class="x-btn" data-unrem="${esc(r.id)}">取消</button></li>`)
      .join("");
    renderScan();
  }

  // ------------------------------------------------------------ 異常路線 scan (both cities)
  function renderScan() {
    const el = $("scan-list");
    if (!S.scan) {
      el.innerHTML = "";
      return;
    }
    const at = S.scan.at.toLocaleTimeString("zh-TW", { hour12: false, timeZone: "Asia/Taipei", hour: "2-digit", minute: "2-digit" });
    $("scan-note").textContent = S.scan.rows.length
      ? `${at} 找到 ${S.scan.rows.length} 個路線方向有異常（依即時預估和公告班距推算，僅供參考）`
      : `${at} 沒有找到異常的路線（只檢查有公告班距的路線）`;
    $("scan-note").hidden = false;
    el.innerHTML = S.scan.rows
      .slice(0, 40)
      .map(
        (r) =>
          `<li><button type="button" class="x-go" data-key="${esc(r.key)}">${cityTag(r.city)}<span class="r-name">${esc(r.name)}</span><span class="r-od">${esc(DIR_NAME[r.gb])}：${esc(r.text)}</span></button></li>`,
      )
      .join("");
  }
  async function scan() {
    if (S.scanning) return;
    S.scanning = true;
    const btn = $("scan-go");
    btn.disabled = true;
    $("scan-note").hidden = false;
    $("scan-note").textContent = "下載雙北站牌和預估到站中…";
    try {
      const ds = await ctx.getPlannerSource();
      const { byCity } = await ds.allStops((pct) => ($("scan-note").textContent = `下載雙北站牌中…（${pct}%）`));
      const rows = [];
      for (const [city, byRoute] of Object.entries(byCity)) {
        for (const [rid, list] of byRoute) {
          const route = ds.routeByKey?.get(`${city}:${rid}`) ?? routeOf(city, rid);
          if (!route?.times) continue;
          let eta;
          try {
            eta = await ds.eta(route);
          } catch {
            continue;
          }
          const m = new Map(eta.stops.map((e) => [e.stop_id, e]));
          for (const gb of [0, 1]) {
            const stops = list.filter((s) => (gb === 1 ? s.go_back === 1 : s.go_back !== 1));
            if (stops.length < 5) continue;
            const { running, headwayMin } = svc(route, gb);
            const a = routeAlert(stops.map((s) => m.get(s.stop_id)), headwayMin, running);
            if (!a || (a.kind === "missed" && a.missed < 2)) continue;
            const rank = a.kind === "none" ? 1000 : a.kind === "missed" ? 100 + a.missed : a.sec / 600;
            rows.push({ key: `${city}:${rid}`, city, gb, name: route.name_zh, rank, text: alertText(a, headwayMin, stops.map((s) => s.name_zh)) });
          }
        }
      }
      rows.sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name, "zh-Hant", { numeric: true }));
      S.scan = { at: new Date(), rows };
    } catch (err) {
      $("scan-note").textContent = `檢查失敗：${err.message}`;
      S.scanning = false;
      btn.disabled = false;
      return;
    }
    S.scanning = false;
    btn.disabled = false;
    renderScan();
  }

  // ------------------------------------------------------------ wiring
  $("favs").addEventListener("click", (e) => {
    const del = e.target.closest("button[data-del]");
    if (del) {
      S.favs = S.favs.filter((f) => favId(f) !== del.dataset.del);
      saveFavs();
      renderFavs();
      return;
    }
    const un = e.target.closest("button[data-unrem]");
    if (un) {
      S.rems = S.rems.filter((r) => r.id !== un.dataset.unrem);
      renderFavs();
      return;
    }
    const go = e.target.closest("button[data-key]");
    if (go) ctx.selectRoute(go.dataset.key);
  });
  $("scan-go").addEventListener("click", scan);
  $("rem-min").addEventListener("change", () => {
    try {
      store?.setItem(REM_MIN_KEY, $("rem-min").value);
    } catch {
      /* not saved */
    }
  });
  $("rem-close").addEventListener("click", () => ($("rem-banner").hidden = true));

  return { stopButtons, onStopClick, onRouteEta, poll, keepAwake, renderFavs, hasWork: () => S.favs.length > 0 || S.rems.length > 0 };
}
