// 古典世界歷史地圖：深藍＋金色版面（chrono.css）共用的側欄功能，逐年主頁（app.js）與逐月 beta 版都用。
// 左側「地圖圖層」開關、右側時代說明、左下「當前視角」摘要。頁面上沒有對應元素時各自略過。
// No build step. All text is inserted with textContent, never as HTML.
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var ERA_NOTES = {
    '-500': '波斯、希臘化諸國、羅馬與秦漢等大帝國相繼興起，絲路開始連結歐亞兩端；末期西羅馬瓦解，中國進入南北朝。',
    '501': '拜占庭、伊斯蘭哈里發國、隋唐宋與蒙古帝國主導歐亞；十字軍、蒙古西征與黑死病改變各地局勢，末期大航海的序幕展開。',
    '1501': '歐洲航海帝國擴張到美洲、非洲與亞洲；鄂圖曼、薩法維、蒙兀兒與明清等陸上帝國並立，全球貿易網逐漸成形。',
    '1801': '工業革命與民族國家興起，殖民帝國瓜分世界；經過兩次世界大戰、去殖民化與冷戰，形成今日的國家格局。',
  };

  // atlas：AWAtlas.create() 的回傳值；label()：當前時間的文字（例如「西元 1914 年」或「西元 1914 年 7 月」）；year()：當前年份
  function setup(atlas, opts) {
    var A = window.AWAtlas;

    function renderViewNow() {
      var box = $('viewNow');
      if (!box) return;
      var e = A.eraOf(opts.year()), n = $('count') ? $('count').textContent.trim() : '';
      if (/^符合/.test(n)) n = '';   // 篩選中的「符合 n／m 個」不放進摘要
      box.textContent = '當前視角：' + opts.label() + (e ? '・' + e.name : '') + (n ? '・' + n + '政權' : '');
    }
    // 政權數在後段資料載入、或圖例篩選時才會變，所以跟著 #count 更新
    if ($('viewNow') && $('count') && window.MutationObserver) {
      new MutationObserver(renderViewNow).observe($('count'), { childList: true, characterData: true, subtree: true });
    }

    function update() {
      var e = A.eraOf(opts.year());
      if ($('eraSpan')) $('eraSpan').textContent = e ? A.fmtShort(e.start) + '～' + (e.end === A.MAX ? '今' : A.fmtShort(e.end)) : '';
      if ($('eraDesc')) $('eraDesc').textContent = e ? (ERA_NOTES[String(e.start)] || '') : '';
      renderViewNow();
    }

    // ---------- 左側「地圖圖層」開關 ----------
    (function setupLayers() {
      var map = atlas.map;
      if (!$('lyrPolities')) return;
      if (map.zoomControl) map.zoomControl.setPosition('topright');
      var overlay = map.getPane('overlayPane'), warPane = map.getPane('wars');
      var op = $('lyrOpacity'), opVal = $('lyrOpacityVal');
      $('lyrPolities').addEventListener('change', function () {
        overlay.style.display = this.checked ? '' : 'none';
        op.disabled = !this.checked;
      });
      op.addEventListener('input', function () {
        overlay.style.opacity = String(Number(op.value) / 100);
        opVal.textContent = op.value + '%';
      });
      // 國名開關沿用 labels.js 放在地圖上的按鈕，兩邊狀態一致
      var lbl = $('lyrLabels'), lblBtn = document.querySelector('.labeltoggle');
      if (lbl && lblBtn) {
        var syncL = function () { lbl.checked = lblBtn.getAttribute('aria-pressed') === 'true'; };
        syncL();
        lbl.addEventListener('change', function () { if (lbl.checked !== (lblBtn.getAttribute('aria-pressed') === 'true')) lblBtn.click(); syncL(); });
      } else if (lbl) lbl.closest('.lyr').hidden = true;
      if (warPane && $('lyrWars')) $('lyrWars').addEventListener('change', function () { warPane.style.display = this.checked ? '' : 'none'; });
      if ($('lyrTicks')) $('lyrTicks').addEventListener('change', function () { $('ticks').hidden = !this.checked; });
    })();

    return { update: update };
  }

  window.AWChrono = { setup: setup };
})();
