(function () {
  "use strict";

  const CARDS = window.TAROT_CARDS;
  const SPREADS = window.TAROT_SPREADS;
  const MAYBE = new Set(window.TAROT_MAYBE_IDS);

  const SUITS = {
    wands: { name: "權杖", symbol: "♣" },
    cups: { name: "聖杯", symbol: "♥" },
    swords: { name: "寶劍", symbol: "♠" },
    pentacles: { name: "錢幣", symbol: "♦" }
  };
  const ROMAN = ["0", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X",
    "XI", "XII", "XIII", "XIV", "XV", "XVI", "XVII", "XVIII", "XIX", "XX", "XXI"];
  const TOPIC_LABEL = { love: "感情", career: "事業" };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  // ---------- 隨機 ----------
  function randomInt(max) {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0] % max;
  }

  function shuffle(arr, rand = randomInt) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = rand(i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // 每日一牌：「YYYY-MM-DD + 站台鹽值」雜湊成種子，再用 mulberry32 產生穩定的亂數
  const DAILY_SALT = "xingyu-tarot-v1";

  function hashSeed(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h = Math.imul(h ^ str.charCodeAt(i), 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    let t = seed >>> 0;
    return function (max) {
      t = (t + 0x6d2b79f5) >>> 0;
      let r = Math.imul(t ^ (t >>> 15), t | 1);
      r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
      return Math.floor((((r ^ (r >>> 14)) >>> 0) / 4294967296) * max);
    };
  }

  function todayKey(d = new Date()) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function dailyDraw(dateKey) {
    const rand = mulberry32(hashSeed(dateKey + DAILY_SALT));
    return { cardId: CARDS[rand(CARDS.length)].id, reversed: rand(2) === 1 };
  }

  // ---------- 牌面 ----------
  function cardLabel(card) {
    if (card.arcana === "major") return ROMAN[card.number];
    const courts = { 1: "A", 11: "侍者", 12: "騎士", 13: "皇后", 14: "國王" };
    return courts[card.number] || String(card.number);
  }

  function cardSymbol(card) {
    return card.arcana === "major" ? "✦" : SUITS[card.suit].symbol;
  }

  function frontInnerHtml(card) {
    return `
        <div class="face-content">
          <img class="card-art" src="img/cards/${escapeHtml(card.id)}.jpg" alt="" loading="lazy" decoding="async">
          <span class="corner">${cardLabel(card)}</span>
          <span class="symbol">${cardSymbol(card)}</span>
          <span class="cname">${escapeHtml(card.name)}</span>
          <span class="ename">${escapeHtml(card.nameEn)}</span>
        </div>`;
  }

  // 牌面朝下時不放任何正面內容（牌名、牌圖），翻牌時才由 revealCard 填入，避免螢幕閱讀器或原始碼提前洩漏
  function cardHtml(card, { reversed = false, faceUp = false, small = false } = {}) {
    const suitClass = card ? "suit-" + (card.suit || "major") : "";
    let front = "";
    if (card && faceUp) front = `<div class="face front ${suitClass}">${frontInnerHtml(card)}</div>`;
    else if (card) front = `<div class="face front sealed"></div>`;
    return `
      <div class="tcard ${faceUp ? "flipped" : ""} ${reversed ? "reversed" : ""} ${small ? "small" : ""}">
        <div class="inner">
          <div class="face back"><span>✦</span></div>
          ${front}
        </div>
      </div>`;
  }

  function revealCard(tcard, card) {
    const front = $(".face.front", tcard);
    if (front && front.classList.contains("sealed")) {
      front.className = "face front suit-" + (card.suit || "major");
      front.innerHTML = frontInnerHtml(card);
      tcard.classList.add("revealing"); // 只有真的當場翻開才放金光
    }
    tcard.classList.add("flipped");
  }

  // 抽到的牌先在背景預載圖片，翻牌時就不會看到空白
  function preloadArt(card) {
    const img = new Image();
    img.decoding = "async";
    img.src = `img/cards/${card.id}.jpg`;
  }

  const reduceMotion = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const wait = (ms) => new Promise((r) => setTimeout(r, reduceMotion() ? 0 : ms));

  function orientationText(reversed) {
    return reversed ? "逆位" : "正位";
  }

  function keywordChips(list) {
    return `<div class="keywords">${list.map((k) => `<span>${k}</span>`).join("")}</div>`;
  }

  // 牌圖載入成功才換掉 CSS 牌面；找不到圖時移除 <img>，保留原本的牌面
  function initCardArt() {
    document.addEventListener("load", (e) => {
      const img = e.target;
      if (img.classList && img.classList.contains("card-art")) img.closest(".front").classList.add("has-art");
    }, true);
    document.addEventListener("error", (e) => {
      const img = e.target;
      if (img.classList && img.classList.contains("card-art")) img.remove();
    }, true);
  }

  // ---------- 分頁 ----------
  function showView(name) {
    $$(".tab").forEach((t) => {
      t.classList.toggle("active", t.dataset.view === name);
      t.setAttribute("aria-selected", String(t.dataset.view === name));
    });
    $$(".view").forEach((v) => v.classList.toggle("active", v.id === "view-" + name));
    document.dispatchEvent(new CustomEvent("tarot:view", { detail: name }));
  }

  function initTabs() {
    $$(".tab").forEach((tab) => {
      tab.addEventListener("click", () => showView(tab.dataset.view));
    });
  }

  // 牌義詳細頁網址：#card/<id>，可直接分享或加入書籤
  function routeFromHash() {
    const m = location.hash.match(/^#card\/([\w-]+)$/);
    if (m && getCard(m[1])) openCard(m[1]);
  }

  // ---------- 占卜 ----------
  // 流程：洗牌 → 從扇形牌中親手選牌（牌飛到牌陣位置）→ 逐張翻牌 → 解讀
  const FAN_SIZE = 22;
  let currentSpread = SPREADS[0];
  let currentDraw = [];
  let currentMeta = {};
  let phase = "idle"; // idle | shuffling | picking | dealt | done
  let ritualToken = 0; // 重新洗牌時作廢進行中的動畫
  let deck = [];
  let allowReversed = true;

  // 表單上選的牌陣（推薦或手動）和桌面上的牌陣分開：洗牌時才套用，改問題不會清掉已有的結果
  let topic = "general";
  let manualSpread = null; // 使用者自己選的牌陣 id；null 表示跟著推薦走
  let wantReversed = true; // 使用者對「包含逆位」的選擇（是非題會暫時鎖定為開啟）
  let autoRunning = false; // 「替我抽完」進行中
  let revealRunning = false; // 「翻開全部」進行中
  let dealing = false; // 選完牌、牌組收起的短暫過場
  let previewId = null; // 還沒洗牌時，牌桌上預覽的牌陣

  function initReading() {
    $("#spread-list").innerHTML = `
      <button type="button" class="spread-btn" data-id=""><strong>依問題推薦</strong><small>自動挑選</small></button>` +
      SPREADS.map((s) => `
      <button type="button" class="spread-btn" data-id="${s.id}" title="${s.desc}">
        ${spreadMapHtml(s)}
        <strong>${s.name}</strong><small>${s.positions.length} 張・<span class="en">${s.nameEn}</span></small>
      </button>`).join("");
    $("#spread-list").addEventListener("click", (e) => {
      const btn = e.target.closest(".spread-btn");
      if (!btn) return;
      manualSpread = btn.dataset.id || null;
      toggleSpreadList(false);
      $("#btn-spread").focus();
      renderSetup();
    });
    $("#btn-spread").addEventListener("click", () => toggleSpreadList($("#spread-list").hidden));

    $("#topic").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-topic]");
      if (!btn) return;
      topic = btn.dataset.topic;
      renderExamples();
      renderSetup();
    });
    $("#examples").addEventListener("click", (e) => {
      const btn = e.target.closest("button");
      if (!btn) return;
      $("#question").value = btn.textContent;
      manualSpread = null;
      renderSetup();
    });
    $("#question").addEventListener("input", renderSetup);
    $("#allow-reversed").addEventListener("change", (e) => { wantReversed = e.target.checked; });
    renderExamples();
    renderSetup();

    $("#btn-draw").addEventListener("click", startRitual);
    $("#btn-reshuffle").addEventListener("click", startRitual);
    $("#btn-reveal").addEventListener("click", revealAll);
    $("#btn-auto").addEventListener("click", autoPick);
    $("#btn-skip").addEventListener("click", () => skipShuffle());
    $("#btn-reset").addEventListener("click", resetTable);
    $("#callout").addEventListener("click", (e) => { if (e.target.closest(".callout-close")) hideCallout(true); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#callout").hidden) hideCallout(true); });
    // 浮動的說明框位置是算出來的，視窗大小一變就收起；放在牌桌下方的不用（手機捲動時也會觸發 resize）
    window.addEventListener("resize", () => { if (!$("#callout").classList.contains("docked")) hideCallout(); });
    $("#fan").addEventListener("click", (e) => {
      if (phase === "shuffling") { skipShuffle(); return; }
      const btn = e.target.closest(".fan-card");
      if (btn) pickFromFan(btn);
    });

    const board = $("#board");
    const activate = (e) => {
      const slot = e.target.closest(".slot[data-index]");
      if (!slot || !slot.hasAttribute("tabindex")) return;
      if (e.type === "keydown") {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
      }
      onSlot(slot, Number(slot.dataset.index));
    };
    board.addEventListener("click", activate);
    board.addEventListener("keydown", activate);
  }

  function renderExamples() {
    $("#examples").innerHTML = window.TarotRecommend.EXAMPLES[topic]
      .map((q) => `<button type="button">${q}</button>`).join("");
  }

  function toggleSpreadList(open) {
    $("#spread-list").hidden = !open;
    $("#btn-spread").setAttribute("aria-expanded", String(open));
    $("#btn-spread").textContent = open ? "收起牌陣" : "更換牌陣";
  }

  // 目前表單會用到的牌陣
  function chosenSpread() {
    const id = manualSpread || window.TarotRecommend.recommend($("#question").value, topic).spreadId;
    return SPREADS.find((s) => s.id === id);
  }

  function renderSetup() {
    const s = chosenSpread();
    $$("#topic button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.topic === topic)));
    $$(".spread-btn").forEach((b) => {
      const on = b.dataset.id === (manualSpread || "");
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", String(on));
    });
    const why = manualSpread ? s.desc : window.TarotRecommend.recommend($("#question").value, topic).why;
    const html = `<strong>${manualSpread ? "你選的" : "推薦"}：${s.name}・${s.positions.length} 張</strong><small>${why}</small>`;
    // 內容沒變就不重寫，避免每打一個字螢幕報讀器就念一次
    const box = $("#spread-pick");
    if (box.dataset.key !== html) { box.innerHTML = html; box.dataset.key = html; }
    // 是非題用逆位代表「否」，沒有逆位就永遠不會出現否
    const rev = $("#allow-reversed");
    rev.disabled = !!s.yesNo;
    rev.checked = s.yesNo ? true : wantReversed;
    $("#reversed-note").hidden = !s.yesNo;
    const map = $("#spread-map");
    if (map.dataset.id !== s.id) { map.innerHTML = spreadMapHtml(s); map.dataset.id = s.id; }
    // 還沒洗牌時，牌桌先擺出這個牌陣的空位；洗牌後桌面就不再跟著表單變
    if (phase === "idle" && previewId !== s.id) {
      previewId = s.id;
      currentSpread = s;
      renderBoard();
      $("#codex-body").innerHTML = codexPlaceholderHtml();
    }
    syncControls();
  }

  // 牌陣縮圖：依 spreads.js 的格線位置畫小方塊，橫置的牌轉 90 度
  function spreadMapHtml(s) {
    return `<span class="spread-map-grid" style="--mc:${s.cols};--mr:${s.rows}" aria-hidden="true">${s.positions.map((p) =>
      `<i class="${p.cross ? "cross" : ""}" style="grid-column:${p.col};grid-row:${p.row}"></i>`).join("")}</span>`;
  }

  function setDrawLabel(text) {
    $("#btn-draw-label").textContent = text;
  }

  // 控制台按鈕依目前階段啟用或停用，並更新牌組張數
  function syncControls() {
    $("#btn-skip").disabled = phase !== "shuffling" || reduceMotion();
    $("#btn-auto").disabled = phase !== "picking" || autoRunning;
    $("#btn-reveal").disabled = phase !== "dealt" || dealing || revealRunning || currentDraw.every((d) => d && d.revealed);
    $("#btn-reset").disabled = phase === "idle";
    const drawn = phase === "idle" ? 0 : currentDraw.filter(Boolean).length;
    $("#deck-count").textContent = drawn ? `已抽 ${drawn} 張・牌組餘 ${CARDS.length - drawn} 張` : `牌組共 ${CARDS.length} 張`;
  }

  function renderBanner(s) {
    $("#table-title").textContent = `${s.name}・${s.positions.length} 張`;
    $("#table-sub").textContent = `${s.nameEn} · ${s.positions.length} ${s.positions.length > 1 ? "Cards" : "Card"}`;
  }

  // 回到還沒洗牌的狀態；已存進紀錄的占卜不受影響
  function resetTable() {
    ritualToken++;
    phase = "idle";
    currentDraw = [];
    autoRunning = revealRunning = dealing = false;
    previewId = null;
    $(".ritual").hidden = true;
    $("#fan").innerHTML = "";
    $("#result").innerHTML = "";
    $("#board-hint").hidden = true;
    $("#board-swipe").hidden = true;
    hideCallout();
    setDrawLabel("洗牌，開始占卜");
    renderSetup();
    $("#btn-draw").focus();
  }

  function setGuide(html) {
    $("#ritual-guide").innerHTML = html;
  }

  function posName(i) {
    return `第 ${i + 1} 張・${currentSpread.positions[i].name}`;
  }

  function renderBoard() {
    const s = currentSpread;
    const board = $("#board");
    board.className = "board spread-" + s.id;
    board.style.setProperty("--cols", s.cols);
    board.style.setProperty("--rows", s.rows);
    board.innerHTML = s.positions.map((p, i) => {
      const next = s.positions[i + 1];
      return `
        <div class="slot empty ${p.cross ? "cross" : ""}" style="grid-column:${p.col};grid-row:${p.row}" data-index="${i}">
          <div class="placeholder"><span class="ph-num">${i + 1}</span></div>
          <span class="pos-label">${i + 1}. ${p.name}${next && next.cross ? `<span class="pos-label-extra"> ／ ${i + 2}. ${next.name}</span>` : ""}</span>
        </div>`;
    }).join("");
    $("#board-swipe").textContent = `左右滑動，查看全部 ${s.positions.length} 個位置`;
    board.classList.toggle("preview", phase === "idle");
    renderBanner(s);
  }

  function slotEl(i) {
    return $(`#board .slot[data-index="${i}"]`);
  }

  function nextEmpty() {
    return currentDraw.findIndex((d) => !d);
  }

  function markNextSlot() {
    $$("#board .slot").forEach((sl) => sl.classList.remove("next"));
    const i = nextEmpty();
    if (i >= 0) slotEl(i).classList.add("next");
  }

  // 捲到元素位置；頁首是固定的，要扣掉它的高度才不會被擋住
  function scrollToEl(el, block = "start") {
    if (!el) return;
    const behavior = reduceMotion() ? "auto" : "smooth";
    if (block !== "start") { el.scrollIntoView({ behavior, block }); return; }
    const header = $(".site-header");
    const top = el.getBoundingClientRect().top + window.scrollY - (header ? header.offsetHeight : 0) - 12;
    window.scrollTo({ top: Math.max(0, top), behavior });
  }

  let skipShuffle = () => {}; // 洗牌動畫進行中時，呼叫它就直接進入選牌

  async function startRitual() {
    const token = ++ritualToken;
    currentSpread = chosenSpread();
    allowReversed = !!currentSpread.yesNo || wantReversed;
    deck = shuffle(CARDS);
    currentDraw = currentSpread.positions.map(() => null);
    currentMeta = { question: $("#question").value.trim(), topic, recordId: null };
    phase = "shuffling";
    renderBoard();
    $("#result").innerHTML = "";
    $("#board-hint").hidden = true;
    $("#board-swipe").hidden = true;
    autoRunning = revealRunning = dealing = false;
    previewId = null;
    hideCallout();
    setDrawLabel("重新洗牌");
    $("#codex-body").innerHTML = codexPlaceholderHtml();

    const ritual = $(".ritual");
    ritual.hidden = false;
    ritual.dataset.phase = "shuffling";
    const q = currentMeta.question;
    setGuide(`<span class="guide-main">閉上眼睛，在心裡默念你的問題</span>
      ${q ? `<span class="guide-q">「${escapeHtml(q)}」</span>` : `<span class="guide-sub">沒有具體問題也沒關係，專注在此刻最在意的事</span>`}`);
    $("#fan").innerHTML = `<div class="shuffle-stack" aria-hidden="true">${Array.from({ length: 5 }, () => cardHtml(null)).join("")}</div>`;
    scrollToEl(ritual);

    toggleSpreadList(false);
    const skip = $("#btn-skip");
    syncControls();
    await Promise.race([wait(1900), new Promise((r) => { skipShuffle = r; })]);
    if (token !== ritualToken) return;
    const hadFocus = document.activeElement === skip;
    renderFan();
    if (hadFocus) $(".fan-card").focus();
  }

  function renderFan() {
    phase = "picking";
    const ritual = $(".ritual");
    ritual.dataset.phase = "picking";
    $("#fan").innerHTML = Array.from({ length: FAN_SIZE }, (_, j) => `
      <button type="button" class="fan-card" data-deck="${j}" style="--i:${j}" aria-label="牌堆中的第 ${j + 1} 張牌">
        ${cardHtml(null)}
      </button>`).join("");
    $("#fan").style.setProperty("--n", FAN_SIZE);
    syncControls();
    updatePickGuide();
    markNextSlot();
  }

  function updatePickGuide() {
    const n = currentDraw.length;
    const k = currentDraw.filter(Boolean).length;
    const i = nextEmpty();
    setGuide(`<span class="guide-main">憑直覺，從牌中選出 ${n} 張</span>
      <span class="guide-sub">已選 ${k} / ${n}${i >= 0 ? `　下一張放在「${escapeHtml(currentSpread.positions[i].name)}」` : ""}</span>`);
  }

  function pickFromFan(btn) {
    if (phase !== "picking" || btn.disabled) return;
    const i = nextEmpty();
    if (i < 0) return;
    const card = deck[Number(btn.dataset.deck)];
    currentDraw[i] = { card, reversed: allowReversed && randomInt(2) === 1, revealed: false };
    preloadArt(card);
    btn.disabled = true;
    btn.classList.add("picked");
    const slot = slotEl(i);
    slot.classList.remove("empty", "next");
    slot.classList.add("dealt");
    $(".placeholder", slot).outerHTML = cardHtml(card, { reversed: currentDraw[i].reversed });
    flyCard(btn, slot, currentSpread.positions[i].cross);
    syncControls();

    if (nextEmpty() < 0) finishPicking();
    else {
      updatePickGuide();
      markNextSlot();
      // 焦點移到下一張可選的牌，鍵盤使用者不用從頭找
      const nextBtn = btn.nextElementSibling && !btn.nextElementSibling.disabled ? btn.nextElementSibling : $(".fan-card:not(:disabled)");
      if (document.activeElement === btn && nextBtn) nextBtn.focus();
    }
  }

  // 被選中的牌從扇形飛到牌陣上的位置（只是視覺效果，用複製的節點做）
  function flyCard(fromBtn, slot, cross) {
    const target = $(".tcard", slot);
    const land = () => { target.style.visibility = ""; target.classList.add("landed"); };
    if (reduceMotion() || !fromBtn.animate) { land(); return; }
    const carousel = slot.parentElement;
    if (carousel.scrollWidth > carousel.clientWidth + 4) {
      carousel.scrollTo({ left: slot.offsetLeft - (carousel.clientWidth - slot.offsetWidth) / 2, behavior: "auto" });
    }
    const fromCard = $(".tcard", fromBtn);
    const from = fromCard.getBoundingClientRect();
    const fromW = fromCard.offsetWidth;
    const to = target.getBoundingClientRect(); // 橫置的牌外框會轉 90 度，只拿中心點
    const ghost = document.createElement("div");
    ghost.className = "fly-ghost";
    ghost.setAttribute("aria-hidden", "true");
    ghost.innerHTML = cardHtml(null);
    ghost.style.left = from.left + from.width / 2 - fromW / 2 + "px";
    ghost.style.top = from.top + from.height / 2 - fromCard.offsetHeight / 2 + "px";
    ghost.firstElementChild.style.setProperty("--cw", fromW + "px");
    document.body.appendChild(ghost);
    const dx = to.left + to.width / 2 - (from.left + from.width / 2);
    const dy = to.top + to.height / 2 - (from.top + from.height / 2);
    const sc = target.offsetWidth / fromW;
    target.style.visibility = "hidden";
    const anim = ghost.animate([
      { transform: "translate(0, 0) scale(1) rotate(0deg)" },
      { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 50}px) scale(${(1 + sc) / 2}) rotate(${cross ? 45 : -8}deg)`, offset: 0.5 },
      { transform: `translate(${dx}px, ${dy}px) scale(${sc}) rotate(${cross ? 90 : 0}deg)` }
    ], { duration: 650, easing: "cubic-bezier(.3,.1,.2,1)" });
    const done = () => { ghost.remove(); land(); };
    anim.onfinish = done;
    anim.oncancel = done;
  }

  async function autoPick() {
    const token = ritualToken;
    autoRunning = true;
    syncControls();
    while (phase === "picking" && token === ritualToken) {
      const left = $$(".fan-card:not(:disabled)");
      if (!left.length) break;
      pickFromFan(left[randomInt(left.length)]);
      await wait(320);
    }
    if (token !== ritualToken) return;
    autoRunning = false;
    syncControls();
  }

  async function finishPicking() {
    const token = ritualToken;
    phase = "dealt";
    dealing = true;
    syncControls();
    renderResultSkeleton();
    currentDraw.forEach((_, i) => {
      const slot = slotEl(i);
      slot.setAttribute("role", "button");
      slot.setAttribute("tabindex", "0");
      slot.setAttribute("aria-label", `${posName(i)}，尚未翻開`);
    });
    setGuide(`<span class="guide-main">牌已就位</span>
      <span class="guide-sub">依序翻開每一張，聆聽它在這個位置想說的話</span>`);
    await wait(700);
    if (token !== ritualToken) return;
    $(".ritual").dataset.phase = "dealt";
    $("#fan").innerHTML = "";
    dealing = false;
    syncControls();
    $("#board-hint").hidden = false;
    $("#board-swipe").hidden = false;
    scrollToEl($("#board"), "start");
    const first = slotEl(0);
    // 焦點原本在扇形牌上（已被移除）時，移到第一張牌，鍵盤使用者可以直接按 Enter 翻牌
    if (first && (!document.activeElement || document.activeElement === document.body)) first.focus({ preventScroll: true });
  }

  function onSlot(slot, i) {
    if (phase !== "dealt" && phase !== "done") return;
    const d = currentDraw[i];
    if (!d) return;
    if (!d.revealed) flipSlot(slot, i);
    else selectSlot(i, true);
  }

  // 選定一張已翻開的牌：右側牌義面板顯示它，點牌時旁邊再浮出小說明框
  function selectSlot(i, withCallout) {
    $$("#board .slot").forEach((sl) => sl.classList.toggle("selected", Number(sl.dataset.index) === i));
    $("#codex-body").innerHTML = codexHtml(i);
    if (withCallout) showCallout(i);
  }

  function gotoEntry(i) {
    const entry = $(`#result [data-index="${i}"]`);
    if (!entry || entry.hidden) return;
    scrollToEl(entry, "center");
    entry.focus({ preventScroll: true });
  }

  function codexPlaceholderHtml() {
    const s = currentSpread;
    return `
      <p class="codex-hint muted">翻開牌桌上的牌，點一下就會在這裡看到它的牌義與啟示。</p>
      <h3 class="codex-sub">牌位說明<span class="en">Positions · ${escapeHtml(s.nameEn)}</span></h3>
      <ol class="pos-list">${s.positions.map((p) => `<li><b>${p.name}</b><span>${p.meaning}</span></li>`).join("")}</ol>`;
  }

  function verdictHtml(card, reversed) {
    if (!currentSpread.yesNo) return "";
    const v = MAYBE.has(card.id) ? ["maybe", "時機未明"] : reversed ? ["no", "否"] : ["yes", "是"];
    return `<p class="verdict ${v[0]}">答案傾向：${v[1]}</p>`;
  }

  function codexHtml(i) {
    const p = currentSpread.positions[i];
    const { card, reversed } = currentDraw[i];
    const key = reversed ? "reversed" : "upright";
    const meta = card.arcana === "major" ? `大阿爾克那 ${ROMAN[card.number]}` : `小阿爾克那・${SUITS[card.suit].name}`;
    const topics = currentMeta.topic === "career" ? ["career", "love"] : ["love", "career"]; // 問的類型排前面
    const done = phase === "done" && currentMeta.recordId;
    return `
      <p class="codex-now">當前選定：第 ${i + 1} 張・${p.name}<span class="en">${escapeHtml(card.nameEn)}</span></p>
      <div class="codex-card">${cardHtml(card, { reversed, faceUp: true })}</div>
      <p class="card-title">${card.name}　<span class="orient ${key}">${orientationText(reversed)}</span></p>
      <p class="codex-meta">${meta}・元素：${card.element}</p>
      ${verdictHtml(card, reversed)}
      ${keywordChips(card.keywords[key])}
      <h3 class="codex-sub">牌義<span class="en">${reversed ? "Reversed" : "Upright"} Meaning</span></h3>
      <p>${card[key]}</p>
      <h3 class="codex-sub">感情與事業<span class="en">Love &amp; Career</span></h3>
      ${topics.map((t) => `<p class="topic"><b>${TOPIC_LABEL[t]}：</b>${card[t][key]}</p>`).join("")}
      <h3 class="codex-sub">牌面象徵<span class="en">Symbolism</span></h3>
      <p class="image-desc">${card.image}</p>
      <div class="codex-actions">
        <button class="btn small" data-open-card="${card.id}">查看完整牌義<span class="en">View Meaning</span></button>
        <button class="btn small" data-goto-entry="${i}">這個位置的解讀<span class="en">Read Position</span></button>
      </div>
      ${done ? `
      <div class="codex-actions done">
        <button class="btn small" data-goto-result>解讀完整牌陣<span class="en">Interpret Entire Spread</span></button>
        <button class="btn small" data-goto-record="${currentMeta.recordId}">在紀錄中寫筆記<span class="en">Save to Journal</span></button>
      </div>` : ""}`;
  }

  // 浮動說明框：寬螢幕浮在牌旁邊；窄螢幕放在牌桌下方
  function showCallout(i) {
    const slot = slotEl(i);
    const { card, reversed } = currentDraw[i];
    const key = reversed ? "reversed" : "upright";
    const box = $("#callout");
    box.innerHTML = `
      <button class="callout-close" type="button" aria-label="關閉說明框">×</button>
      <p class="callout-pos">第 ${i + 1} 張・${currentSpread.positions[i].name}</p>
      <p class="callout-name">${card.name}<span class="en">${escapeHtml(card.nameEn)}</span><span class="orient ${key}">${orientationText(reversed)}</span></p>
      <p class="callout-kw">${card.keywords[key].join("、")}</p>
      <div class="callout-actions">
        <button class="link" data-card="${card.id}">查看完整牌義 →</button>
        <button class="link" data-goto-entry="${i}">看這張的解讀 →</button>
      </div>`;
    box.hidden = false;
    const velvet = box.parentElement;
    const narrow = window.matchMedia("(max-width: 899px)").matches || velvet.clientWidth < 560;
    box.classList.toggle("docked", narrow);
    if (narrow) { box.style.left = box.style.top = ""; return; }
    const v = velvet.getBoundingClientRect();
    const r = $(".tcard", slot).getBoundingClientRect();
    const w = box.offsetWidth;
    let left = r.right - v.left + 14;
    if (left + w > velvet.clientWidth - 8) left = r.left - v.left - w - 14;
    left = Math.max(8, Math.min(left, velvet.clientWidth - w - 8));
    const top = Math.max(8, Math.min(r.top - v.top, velvet.clientHeight - box.offsetHeight - 8));
    box.style.left = left + "px";
    box.style.top = top + "px";
  }

  function hideCallout(returnFocus) {
    const box = $("#callout");
    if (box.hidden) return;
    box.hidden = true;
    const sel = $("#board .slot.selected");
    if (returnFocus && sel) sel.focus({ preventScroll: true });
  }

  async function revealAll() {
    const token = ritualToken;
    revealRunning = true;
    syncControls();
    for (let i = 0; i < currentDraw.length; i++) {
      if (token !== ritualToken) return;
      if (currentDraw[i] && !currentDraw[i].revealed) {
        flipSlot(slotEl(i), i);
        await wait(520);
      }
    }
    revealRunning = false;
    syncControls();
  }

  function flipSlot(slot, i) {
    const d = currentDraw[i];
    if (!d || d.revealed || phase !== "dealt") return;
    d.revealed = true;
    revealCard($(".tcard", slot), d.card);
    slot.setAttribute("aria-label", `${posName(i)}：${d.card.name}（${orientationText(d.reversed)}），按下查看牌義`);
    $(".pos-label", slot).insertAdjacentHTML("afterend", `<span class="pos-card">${d.card.name}${d.reversed ? "（逆）" : ""}</span>`);
    const carousel = slot.parentElement;
    if (carousel.scrollWidth > carousel.clientWidth + 4) {
      carousel.scrollTo({ left: slot.offsetLeft - (carousel.clientWidth - slot.offsetWidth) / 2, behavior: reduceMotion() ? "auto" : "smooth" });
    }
    const entry = $(`#result [data-index="${i}"]`);
    entry.innerHTML = interpretationHtml(i);
    entry.hidden = false;
    entry.classList.add("shown");
    $("#result .result-waiting").hidden = true;
    if (currentDraw.every((x) => x.revealed)) {
      phase = "done";
      $("#board-hint").hidden = true;
      setGuide(`<span class="guide-main">牌面已全部揭示</span>
        <span class="guide-sub">往下閱讀每個位置的解讀，點牌面可以直接跳到那一段</span>`);
      const record = buildRecord();
      const saved = window.TarotJournal ? window.TarotJournal.add(record) : false;
      currentMeta.recordId = record.id;
      $("#result-summary").innerHTML = summaryHtml() + `
        <div class="result-actions">
          ${window.TarotShare ? `<button class="btn primary" data-share-record="${record.id}">分享結果圖片</button>` : ""}
          <button class="btn" data-goto-record="${record.id}">在紀錄中寫筆記</button>
          <span class="muted">${saved ? "已自動存入「我的紀錄」" : "無法儲存紀錄"}</span>
        </div>`;
    }
    selectSlot(i, false);
    syncControls();
  }

  function buildRecord() {
    return {
      id: "r" + Date.now().toString(36) + randomInt(1e6).toString(36),
      time: new Date().toISOString(),
      spreadId: currentSpread.id,
      spreadName: currentSpread.name,
      question: currentMeta.question,
      topic: currentMeta.topic,
      cards: currentDraw.map((d, i) => ({
        position: currentSpread.positions[i].name,
        cardId: d.card.id,
        reversed: d.reversed
      })),
      note: ""
    };
  }

  function renderResultSkeleton() {
    const q = currentMeta.question;
    $("#result").innerHTML = `
      <div class="panel ornate">
        <div class="panel-title"><h2>完整解讀</h2><span class="en">Full Reading</span></div>
        ${q ? `<p class="question">問題：「${escapeHtml(q)}」</p>` : ""}
        <p class="muted result-waiting">翻開牌後，解讀會依序出現在這裡。</p>
        <div class="entries">
          ${currentSpread.positions.map((p, i) => `
            <article class="entry" data-index="${i}" tabindex="-1" hidden></article>`).join("")}
        </div>
        <div id="result-summary"></div>
      </div>`;
  }

  function interpretationHtml(i) {
    const p = currentSpread.positions[i];
    const { card, reversed } = currentDraw[i];
    const key = reversed ? "reversed" : "upright";
    const topic = currentMeta.topic;
    let extra = "";
    if (Object.prototype.hasOwnProperty.call(TOPIC_LABEL, topic)) {
      extra = `<p class="topic"><b>${TOPIC_LABEL[topic]}：</b>${card[topic][key]}</p>`;
    }
    const verdict = verdictHtml(card, reversed);
    return `
      <h3>${i + 1}. ${p.name} <small class="muted">${p.meaning}</small></h3>
      <div class="entry-body">
        ${cardHtml(card, { reversed, faceUp: true, small: true })}
        <div>
          <p class="card-title">${card.name}　<span class="orient ${key}">${orientationText(reversed)}</span></p>
          ${verdict}
          ${keywordChips(card.keywords[key])}
          <p>${card[key]}</p>
          ${extra}
          <button class="link" data-card="${card.id}">查看完整牌義 →</button>
        </div>
      </div>`;
  }

  function summaryHtml() {
    if (currentDraw.length < 3) return "";
    const n = currentDraw.length;
    const majors = currentDraw.filter((d) => d.card.arcana === "major").length;
    const reversed = currentDraw.filter((d) => d.reversed).length;
    const suitCount = {};
    currentDraw.forEach((d) => { if (d.card.suit) suitCount[d.card.suit] = (suitCount[d.card.suit] || 0) + 1; });
    const notes = [];
    if (majors / n >= 0.5) notes.push("大阿爾克那佔了一半以上，這件事牽涉人生的重要課題或轉折。");
    else if (majors === 0) notes.push("沒有出現大阿爾克那，事情多半屬於日常層面，掌握在你自己手中。");
    if (reversed / n >= 0.5) notes.push("逆位牌較多，代表目前能量受阻，或需要向內調整。");
    const suitHints = {
      wands: "權杖較多：行動力與熱情是關鍵。",
      cups: "聖杯較多：情感與人際關係是重點。",
      swords: "寶劍較多：需要理性思考，也留意壓力與衝突。",
      pentacles: "錢幣較多：與金錢、工作或身體等現實層面有關。"
    };
    Object.entries(suitCount).forEach(([s, c]) => { if (c >= 2 && c / n >= 0.3) notes.push(suitHints[s]); });
    if (!notes.length) notes.push("各種能量分布平均，可以綜合每個位置的訊息來看整體方向。");
    return `
      <div class="summary">
        <h3>整體能量</h3>
        <p class="muted">大阿爾克那 ${majors} 張・逆位 ${reversed} 張・${Object.entries(SUITS).map(([k, v]) => `${v.name} ${suitCount[k] || 0}`).join("・")}</p>
        <ul>${notes.map((t) => `<li>${t}</li>`).join("")}</ul>
      </div>`;
  }

  // ---------- 每日一牌 ----------
  function initDaily() {
    const key = todayKey();
    const log = window.TarotStore.get("daily", {});
    const today = log[key] || dailyDraw(key);
    const card = getCard(today.cardId);
    const k = today.reversed ? "reversed" : "upright";
    const [y, m, d] = key.split("-").map(Number);
    $("#daily-date").textContent = `${y} 年 ${m} 月 ${d} 日`;
    const box = $("#daily-card");
    box.innerHTML = cardHtml(card, { reversed: today.reversed });

    function reveal(save) {
      revealCard($(".tcard", box), card);
      box.closest(".daily").classList.add("open");
      box.removeAttribute("role");
      box.tabIndex = -1;
      $("#daily-text").innerHTML = `
        <p class="card-title">${card.name}　<span class="orient ${k}">${orientationText(today.reversed)}</span></p>
        ${keywordChips(card.keywords[k])}
        <p>${card[k]}</p>
        <button class="link" data-card="${card.id}">查看完整牌義 →</button>`;
      if (save) {
        // 寫入每日紀錄，供「我的紀錄」共用
        const latest = window.TarotStore.get("daily", {});
        latest[key] = { cardId: card.id, reversed: today.reversed, revealedAt: new Date().toISOString() };
        window.TarotStore.set("daily", latest);
        document.dispatchEvent(new CustomEvent("tarot:daily", { detail: key }));
      }
    }

    if (log[key] && log[key].revealedAt) {
      box.innerHTML = cardHtml(card, { reversed: today.reversed, faceUp: true });
      reveal(false);
      return;
    }
    const onReveal = (e) => {
      if (e.type === "keydown" && e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      box.removeEventListener("click", onReveal);
      box.removeEventListener("keydown", onReveal);
      reveal(true);
    };
    box.addEventListener("click", onReveal);
    box.addEventListener("keydown", onReveal);
  }

  // ---------- 圖鑑 ----------
  let suitFilter = "all";

  function initLibrary() {
    $("#suit-filter").addEventListener("click", (e) => {
      const chip = e.target.closest(".chip");
      if (!chip) return;
      suitFilter = chip.dataset.suit;
      $$(".chip", $("#suit-filter")).forEach((c) => c.classList.toggle("active", c === chip));
      renderLibrary();
    });
    $("#search").addEventListener("input", renderLibrary);
    $("#library-grid").addEventListener("click", (e) => {
      const item = e.target.closest("[data-card]");
      if (item) openCard(item.dataset.card);
    });
    renderLibrary();
  }

  function renderLibrary() {
    const q = $("#search").value.trim().toLowerCase();
    const list = CARDS.filter((c) => {
      if (suitFilter === "major" && c.arcana !== "major") return false;
      if (suitFilter !== "all" && suitFilter !== "major" && c.suit !== suitFilter) return false;
      if (!q) return true;
      const hay = [c.name, c.nameEn, ...c.keywords.upright, ...c.keywords.reversed].join(" ").toLowerCase();
      return hay.includes(q);
    });
    $("#library-grid").innerHTML = list.length
      ? list.map((c) => `
        <button class="lib-item" data-card="${c.id}" aria-label="${escapeHtml(c.name)} ${escapeHtml(c.nameEn)}">
          ${cardHtml(c, { faceUp: true, small: true })}
          <span class="lib-name" aria-hidden="true">${escapeHtml(c.name)}</span>
        </button>`).join("")
      : `<p class="muted">找不到符合的牌。</p>`;
  }

  function getCard(id) {
    return CARDS.find((x) => x.id === id);
  }

  function openCard(id) {
    const c = getCard(id);
    if (!c) return;
    if (location.hash !== "#card/" + id) history.replaceState(null, "", "#card/" + id);
    const meta = c.arcana === "major" ? `大阿爾克那 ${ROMAN[c.number]}` : `小阿爾克那・${SUITS[c.suit].name}`;
    const side = (key) => `
      <section class="side ${key}">
        <h3><span class="orient ${key}">${key === "upright" ? "正位" : "逆位"}</span></h3>
        ${keywordChips(c.keywords[key])}
        <p>${c[key]}</p>
        <p class="topic"><b>感情：</b>${c.love[key]}</p>
        <p class="topic"><b>事業：</b>${c.career[key]}</p>
      </section>`;
    $("#dialog-body").innerHTML = `
      <div class="dialog-head">
        ${cardHtml(c, { faceUp: true })}
        <div>
          <h2>${c.name}</h2>
          <p class="muted">${c.nameEn}・${meta}・元素：${c.element}</p>
          <p class="image-desc">${c.image}</p>
        </div>
      </div>
      <div class="sides">${side("upright")}${side("reversed")}</div>`;
    const dlg = $("#card-dialog");
    if (!dlg.open) dlg.showModal();
    dlg.scrollTop = 0;
  }

  function initDialog() {
    const dlg = $("#card-dialog");
    $(".close", dlg).addEventListener("click", () => dlg.close());
    dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener("close", () => {
      if (location.hash.startsWith("#card/")) history.replaceState(null, "", location.pathname + location.search);
    });
    window.addEventListener("hashchange", routeFromHash);
    // 解讀區與每日一牌中的「查看完整牌義」
    document.addEventListener("click", (e) => {
      const link = e.target.closest("button.link[data-card], [data-open-card]");
      if (link) openCard(link.dataset.card || link.dataset.openCard);
      const entry = e.target.closest("[data-goto-entry]");
      if (entry) gotoEntry(Number(entry.dataset.gotoEntry));
      if (e.target.closest("[data-goto-result]")) scrollToEl($("#result"));
      const share = e.target.closest("[data-share-record]");
      if (share && window.TarotShare && window.TarotJournal) {
        const rec = window.TarotJournal.get(share.dataset.shareRecord);
        if (rec) {
          share.disabled = true;
          window.TarotShare.shareReading(rec).finally(() => { share.disabled = false; });
        }
      }
      const goto = e.target.closest("[data-goto-record]");
      if (goto && window.TarotJournal) {
        showView("journal");
        window.TarotJournal.show(goto.dataset.gotoRecord);
      }
    });
  }

  // ---------- 頁首搜尋：帶著關鍵字到牌義圖鑑 ----------
  function initGlobalSearch() {
    const g = $("#global-search");
    const sync = () => { $("#search").value = g.value; renderLibrary(); };
    g.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      sync();
      showView("library");
    });
    g.addEventListener("input", () => { if ($("#view-library").classList.contains("active")) sync(); });
  }

  // ---------- 主題 ----------
  // 預設深色（夜空才有神秘感）；選「跟隨系統」才看系統的淺色／深色設定
  const THEMES = { dark: "☾ 深色", light: "☀ 淺色", system: "◐ 跟隨系統" };

  function applyTheme(t) {
    if (t === "light" || t === "system") document.documentElement.setAttribute("data-theme", t);
    else document.documentElement.removeAttribute("data-theme");
    const btn = $("#theme-toggle");
    btn.textContent = THEMES[t];
    btn.title = "主題：" + THEMES[t].slice(2) + "（點擊切換）";
  }

  function initTheme() {
    let t = window.TarotStore.get("theme", "dark");
    if (!Object.prototype.hasOwnProperty.call(THEMES, t)) t = "dark"; // 只認自有鍵（"constructor" 等原型屬性不算）
    applyTheme(t);
    $("#theme-toggle").addEventListener("click", () => {
      const order = Object.keys(THEMES);
      t = order[(order.indexOf(t) + 1) % order.length];
      if (t === "dark") window.TarotStore.remove("theme");
      else window.TarotStore.set("theme", t);
      applyTheme(t);
    });
  }

  window.TarotUI = { cardHtml, openCard, getCard, escapeHtml, keywordChips, orientationText, showView, SUITS, ROMAN };

  initCardArt();
  initTheme();
  initTabs();
  initReading();
  initDaily();
  initLibrary();
  initGlobalSearch();
  initDialog();
  routeFromHash();
})();
