// 牌陣推薦與範例問題：只用簡單的文字規則，不連網；使用者永遠可以自己更換牌陣
(function () {
  "use strict";

  // 由上往下比對，第一個符合的就採用。q 是去掉頭尾空白的問題，t 是問題類型
  const RULES = [
    { spread: "choice", why: "比較兩個選項的發展",
      test: (q) => /(該|要|選|先).*(還是|或是)|二選一|哪個/.test(q) },
    { spread: "yesno", why: "問題可以用是或否回答",
      test: (q) => /嗎|會不會|能不能|可不可以|該不該|要不要|是不是|有沒有/.test(q) },
    { spread: "mind", why: "分開看身體、心理和靈性",
      test: (q) => /身心|壓力|疲倦|好累|睡/.test(q) },
    { spread: "relationship", why: "同時看你、對方和這段關係",
      test: (q, t) => t === "love" },
    { spread: "cross", why: "找出阻礙、根源和建議",
      test: (q, t) => t === "career" },
    { spread: "three", why: "看過去、現在和未來",
      test: (q) => q !== "" },
    { spread: "single", why: "沒有特定問題，一張就夠",
      test: () => true }
  ];

  const EXAMPLES = {
    love: ["他現在對我是什麼想法？", "這段關係接下來會怎麼走？", "我該主動聯絡他嗎？"],
    career: ["最近工作卡關，問題出在哪？", "我該留下還是換工作？", "這份工作適合我嗎？"],
    general: ["這個月我需要注意什麼？", "年底要存錢還是出國？", "最近的身心狀態如何？"]
  };

  function recommend(question, topic) {
    const q = String(question || "").trim();
    const rule = RULES.find((r) => r.test(q, topic));
    return { spreadId: rule.spread, why: rule.why };
  }

  window.TarotRecommend = { recommend, EXAMPLES };
})();
