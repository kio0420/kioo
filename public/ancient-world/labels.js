// 古典世界歷史地圖：地圖上直接標出政權名稱（逐年版與逐月 beta 版共用，由 atlas.js 呼叫）。
// 參考 GeaCron、Euratlas、TimeMap 等歷史地圖：國名直接寫在疆域上，大國字大、小國放得下才標，互相重疊的只留較大的。
// 標籤位置取最大一塊多邊形裡「離邊界最遠」的點（簡化版 pole of inaccessibility），每段疆域只算一次。
// No build step. All text is inserted with textContent, never as HTML.
(function () {
  'use strict';

  var KEY = 'ancientWorld.labels';

  // ---------- geometry helpers (lng/lat; x is scaled by cos(lat) so distances are roughly even) ----------
  function polygonsOf(g) {
    if (!g) return [];
    if (g.type === 'Polygon') return [g.coordinates];
    if (g.type === 'MultiPolygon') return g.coordinates;
    if (g.type === 'GeometryCollection') return (g.geometries || []).reduce(function (a, x) { return a.concat(polygonsOf(x)); }, []);
    return [];
  }
  function ringArea(r, k) {
    var s = 0;
    for (var i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j][0] * k) * r[i][1] - (r[i][0] * k) * r[j][1];
    return Math.abs(s) / 2;
  }
  function polyArea(poly) {
    var lat = 0, n = 0;
    poly[0].forEach(function (c) { lat += c[1]; n++; });
    var k = Math.cos((n ? lat / n : 0) * Math.PI / 180);
    var a = ringArea(poly[0], k);
    for (var h = 1; h < poly.length; h++) a -= ringArea(poly[h], k);
    return Math.max(0, a);
  }
  // squared distance from point to segment
  function segDist2(px, py, ax, ay, bx, by) {
    var dx = bx - ax, dy = by - ay, t = 0;
    if (dx || dy) t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    var x = ax + t * dx - px, y = ay + t * dy - py;
    return x * x + y * y;
  }
  // signed distance: > 0 inside the polygon (holes count as outside)
  function signedDist(x, y, poly, k) {
    var inside = false, best = Infinity;
    poly.forEach(function (r) {
      for (var i = 0, j = r.length - 1; i < r.length; j = i++) {
        var ax = r[i][0] * k, ay = r[i][1], bx = r[j][0] * k, by = r[j][1];
        if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
        var d = segDist2(x, y, ax, ay, bx, by);
        if (d < best) best = d;
      }
    });
    return (inside ? 1 : -1) * Math.sqrt(best);
  }
  function innerPoint(poly) {
    var r = poly[0], minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, lat = 0;
    r.forEach(function (c) { lat += c[1]; });
    var k = Math.cos(lat / r.length * Math.PI / 180) || 1;
    r.forEach(function (c) {
      var x = c[0] * k;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (c[1] < minY) minY = c[1]; if (c[1] > maxY) maxY = c[1];
    });
    var best = { x: (minX + maxX) / 2, y: (minY + maxY) / 2, d: -Infinity };
    best.d = signedDist(best.x, best.y, poly, k);
    var search = function (x0, y0, x1, y1, n) {
      for (var i = 0; i <= n; i++) for (var j = 0; j <= n; j++) {
        var x = x0 + (x1 - x0) * i / n, y = y0 + (y1 - y0) * j / n;
        var d = signedDist(x, y, poly, k);
        if (d > best.d) best = { x: x, y: y, d: d };
      }
    };
    search(minX, minY, maxX, maxY, 12);
    var cw = (maxX - minX) / 12, ch = (maxY - minY) / 12;
    search(best.x - cw, best.y - ch, best.x + cw, best.y + ch, 8);
    return { lat: best.y, lng: best.x / k, r: Math.max(0, best.d) };   // r: degrees of latitude
  }

  // 每段疆域的面積與標籤位置只算一次，存在 period 物件上
  function info(q) {
    if (q._lab) return q._lab;
    var polys = polygonsOf(q.geometry);
    var area = 0, big = null, bigA = -1;
    polys.forEach(function (p) {
      if (!p || !p[0] || p[0].length < 4) return;
      var a = polyArea(p);
      area += a;
      if (a > bigA) { bigA = a; big = p; }
    });
    var lab = { area: area, big: big, box: null, pt: null };
    if (big) {
      var b = { s: Infinity, n: -Infinity, w: Infinity, e: -Infinity };
      big[0].forEach(function (c) { b.s = Math.min(b.s, c[1]); b.n = Math.max(b.n, c[1]); b.w = Math.min(b.w, c[0]); b.e = Math.max(b.e, c[0]); });
      lab.box = b;
    }
    q._lab = lab;
    return lab;
  }
  // 標籤位置比較費時，等真的可能標出來時才算；外圈先抽稀到最多約 120 點
  function thin(r, max) {
    if (r.length <= max) return r;
    var k = Math.ceil(r.length / max), out = [];
    for (var i = 0; i < r.length; i += k) out.push(r[i]);
    out.push(r[r.length - 1]);
    return out;
  }
  function labelPoint(lab) {
    if (!lab.pt && lab.big) {
      // 只用外圈（內部的洞多半很小，忽略不影響放字的位置）
      lab.pt = innerPoint([thin(lab.big[0], 120)]);
    }
    return lab.pt;
  }

  // 標籤用的短名：去掉括號裡的補充說明
  function shortName(p) {
    var s = String(p.name_zh || '').replace(/（[^）]*）/g, '').replace(/\([^)]*\)/g, '').trim();
    return s || p.name_zh || '';
  }

  // ---------- the label layer ----------
  function create(map, opts) {
    opts = opts || {};
    var pane = map.createPane('labels');
    pane.style.zIndex = 440;            // 在政權上面、戰場標示（450）與彈出框下面
    pane.style.pointerEvents = 'none';
    var on = true;
    try { on = localStorage.getItem(KEY) !== '0'; } catch (e) { /* storage blocked */ }
    var items = [];   // { p, q }

    function draw() {
      pane.textContent = '';
      if (!on || !items.length) return;
      var size = map.getSize(), pad = 40;
      var view = { x0: -pad, y0: -pad, x1: size.x + pad, y1: size.y + pad };
      var cands = [];
      items.forEach(function (it) {
        var lab = info(it.q);
        if (!lab.box) return;
        var nw = map.latLngToContainerPoint([lab.box.n, lab.box.w]), se = map.latLngToContainerPoint([lab.box.s, lab.box.e]);
        var w = Math.abs(se.x - nw.x), h = Math.abs(se.y - nw.y);
        // 外框完全在畫面外、或小到連一個字都放不下的，不必算位置
        if (Math.max(nw.x, se.x) < view.x0 || Math.min(nw.x, se.x) > view.x1 || Math.max(nw.y, se.y) < view.y0 || Math.min(nw.y, se.y) > view.y1) return;
        if (w < 24 || h < 14) return;
        var pt = labelPoint(lab);
        var c = map.latLngToContainerPoint([pt.lat, pt.lng]);
        if (c.x < view.x0 || c.x > view.x1 || c.y < view.y0 || c.y > view.y1) return;
        // 離邊界最遠的距離（像素）決定字能多大：至少要放得下半個字高
        var rpx = Math.abs(map.latLngToContainerPoint([pt.lat + pt.r, pt.lng]).y - c.y);
        var name = shortName(it.p);
        var n = Math.max(1, Array.from(name).length);
        var culture = it.p.type === 'culture';
        var fs = Math.min(culture ? 14 : 20, Math.max(11, Math.sqrt(w * h) / 9));
        // 字寬太寬就縮小，縮到 11px 還放不下（或內部太窄）就不標
        while (fs > 11 && n * fs * 1.08 > w * 0.92) fs -= 1;
        if (n * fs * 1.08 > w * 0.92 || h < fs * 1.2 || rpx < fs * 0.55) return;
        cands.push({ it: it, name: name, n: n, fs: fs, x: c.x, y: c.y, area: lab.area, culture: culture });
      });
      // 大的先放；和已放的重疊就跳過
      cands.sort(function (a, b) { return (a.culture - b.culture) || (b.area - a.area); });
      var placed = [];
      var origin = map.containerPointToLayerPoint([0, 0]);
      var boxAt = function (c, fs) {
        var w = c.n * fs * 1.08, h = fs * 1.3;
        return { x0: c.x - w / 2 - 3, x1: c.x + w / 2 + 3, y0: c.y - h / 2 - 2, y1: c.y + h / 2 + 2 };
      };
      var free = function (box) {
        for (var i = 0; i < placed.length; i++) {
          var o = placed[i];
          if (box.x0 < o.x1 && box.x1 > o.x0 && box.y0 < o.y1 && box.y1 > o.y0) return false;
        }
        return true;
      };
      cands.forEach(function (c) {
        // 撞到別的標籤時先把字縮小再試，縮到 11px 還撞到才不標
        var fs = c.fs, box = boxAt(c, fs);
        while (!free(box) && fs > 11) { fs = Math.max(11, fs - 2); box = boxAt(c, fs); }
        if (!free(box)) return;
        c.fs = fs;
        placed.push(box);
        var d = document.createElement('div');
        d.className = 'plabel' + (c.culture ? ' culture' : '') + (c.fs >= 16 ? ' big' : '');
        var s = document.createElement('span');
        s.textContent = c.name;
        s.style.fontSize = Math.round(c.fs) + 'px';
        d.appendChild(s);
        L.DomUtil.setPosition(d, L.point(c.x + origin.x, c.y + origin.y));
        pane.appendChild(d);
      });
    }

    var queued = false;
    function schedule() {
      if (queued) return;
      queued = true;
      (window.requestAnimationFrame || setTimeout)(function () { queued = false; draw(); });
    }
    map.on('zoomstart', function () { pane.style.visibility = 'hidden'; });
    map.on('moveend zoomend resize', function () { pane.style.visibility = ''; schedule(); });

    // 地圖左上角的開關（在「回到全圖」下面）
    var btn = null;
    if (opts.container) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'maptool labeltoggle';
      btn.textContent = '名';
      var sync = function () {
        btn.setAttribute('aria-pressed', String(on));
        btn.title = on ? '隱藏地圖上的國名' : '在地圖上顯示國名';
        btn.setAttribute('aria-label', btn.title);
      };
      sync();
      btn.addEventListener('click', function () {
        on = !on;
        try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (e) { /* storage blocked */ }
        sync();
        draw();
      });
      opts.container.appendChild(btn);
    }

    return {
      // list: [{ p, q }] — the polities shown this year and the period drawn for each
      set: function (list) { items = list || []; schedule(); },
      redraw: schedule,
    };
  }

  window.AWLabels = { create: create, info: info, shortName: shortName };
})();
