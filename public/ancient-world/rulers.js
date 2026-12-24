// 政體與統治者：讀 data/rulers.json，給主地圖與逐月 beta 版共用。
// 日期字串為「年[-月[-日]]」，負數為西元前（沒有西元 0 年）。只到年的日期視為整年。
(function () {
  'use strict';
  var data = Object.create(null);

  function parse(s, isEnd) {
    var m = /^(-?\d+)(?:-(\d\d))?(?:-(\d\d))?$/.exec(String(s));
    if (!m) return null;
    var y = Number(m[1]), mo = m[2] ? Number(m[2]) : 0, d = m[3] ? Number(m[3]) : 0;
    // month index used for comparisons: year * 12 + (month - 1); year-only dates cover the whole year
    var idx = y * 12 + (mo ? mo - 1 : (isEnd ? 11 : 0));
    return { y: y, m: mo, d: d, idx: idx };
  }
  function fmtDate(p) {
    var s = (p.y < 0 ? '前' + (-p.y) : String(p.y)) + '年';
    if (p.m) s += p.m + '月';
    if (p.d) s += p.d + '日';
    return s;
  }

  function load(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error(url + '：HTTP ' + r.status);
      return r.json();
    }).then(function (j) {
      var ps = (j && j.polities) || {};
      Object.keys(ps).forEach(function (id) {
        var e = ps[id] || {};
        var list = Array.isArray(e.rulers) ? e.rulers : [];
        data[id] = {
          gov: e.gov,
          title: e.title || '',
          src: e.src || '',
          rulers: list.map(function (r) {
            var a = parse(r[1], false), b = parse(r[2], true);
            return a && b ? { name: String(r[0]), from: a, to: b } : null;
          }).filter(Boolean),
          // 實際掌權者與政府首長（攝政、將軍、宮相、首相……）：[名字, 起, 迄, 職稱, 政黨]
          power: (Array.isArray(e.power) ? e.power : []).map(function (r) {
            var a = parse(r[1], false), b = parse(r[2], true);
            return a && b ? { name: String(r[0]), from: a, to: b, title: String(r[3] || ''), party: r[4] ? String(r[4]) : '' } : null;
          }).filter(Boolean),
        };
      });
      return data;
    });
  }

  function govAt(id, year) {
    var e = data[id];
    if (!e || !e.gov) return '';
    if (typeof e.gov === 'string') return e.gov;
    if (Array.isArray(e.gov)) {
      for (var i = 0; i < e.gov.length; i++) {
        var g = e.gov[i];
        if (g[0] <= year && year <= g[1]) return g[2];
      }
    }
    return '';
  }

  // rulers in office during the given year (month omitted) or the given month (1–12)
  function rulersAt(id, year, month) {
    var e = data[id];
    if (!e) return [];
    var lo = year * 12 + (month ? month - 1 : 0), hi = year * 12 + (month ? month - 1 : 11);
    return e.rulers.filter(function (r) { return r.from.idx <= hi && r.to.idx >= lo; });
  }

  // power holders (regents, shoguns, prime ministers …) in office during the given year or month
  function powerAt(id, year, month) {
    var e = data[id];
    if (!e || !e.power) return [];
    var lo = year * 12 + (month ? month - 1 : 0), hi = year * 12 + (month ? month - 1 : 11);
    return e.power.filter(function (r) { return r.from.idx <= hi && r.to.idx >= lo; });
  }

  // the same, grouped by title in the order the titles first appear: [{ title, people: [...] }]
  function powerGroups(id, year, month) {
    var out = [], at = Object.create(null);
    powerAt(id, year, month).forEach(function (r) {
      var t = r.title || '實際掌權者';
      if (!at[t]) { at[t] = { title: t, people: [] }; out.push(at[t]); }
      at[t].people.push(r);
    });
    return out;
  }

  function label(r) { return r.party ? r.name + '（' + r.party + '）' : r.name; }

  // rulers whose reign starts in the given month (only dates known to the month count)
  function startsIn(id, year, month) {
    var e = data[id];
    if (!e) return [];
    var idx = year * 12 + month - 1;
    return e.rulers.filter(function (r) { return r.from.m && r.from.idx === idx; });
  }

  function reign(r) { return fmtDate(r.from) + '～' + fmtDate(r.to); }
  function info(id) { return data[id] || null; }

  window.AWRulers = { load: load, govAt: govAt, rulersAt: rulersAt, powerAt: powerAt, powerGroups: powerGroups, label: label, startsIn: startsIn, reign: reign, info: info, fmtDate: fmtDate };
})();
