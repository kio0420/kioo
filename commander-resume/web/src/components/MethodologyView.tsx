import React from "react";
import type { BundleMeta } from "../types/bundle";

interface MethodologyViewProps {
  meta: BundleMeta;
}

export const MethodologyView: React.FC<MethodologyViewProps> = ({ meta }) => (
  <article className="dossier-card">
    <h2 style={{ margin: "0 0 6px", fontFamily: "var(--font-serif)" }}>
      方法說明與誠實限制（高中生也看得懂）
    </h2>
    <p style={{ margin: "0 0 18px", color: "#525951", fontSize: "0.92rem" }}>
      本網站完全不使用任何 AI 或大語言模型打分，所有數字皆來自公開歷史戰役資料集（CDB90 / CDB13 v10.8.0）與傳統統計迴歸。
    </p>

    <div className="dossier-section" style={{ marginTop: 0, paddingTop: 0, borderTop: "none" }}>
      <h3 className="section-heading">一、為什麼不能直接比「勝率」？</h3>
      <p>
        如果你帶 22 萬人打 10 萬人（例如第二次阿拉曼戰役），贏了其實是「照理說本來就會贏」；反過來說，如果你只有 2.7 萬人卻守住 6.35 萬人的進攻（例如奧爾施泰特戰役），這場勝仗的含金量高得多。
      </p>
      <p>
        因此我們先用全部 <strong>621 場頂層陸戰</strong>建立一條「一般人基準線」：在這種兵力比、攻守、工事、地形與年代下，普通將領的<strong>期望得分</strong>是多少（勝＝1.0、不分＝0.5、敗＝0.0）。接著才算每一位將領每一場的「<strong>超出期望＝實際結果 − 期望得分</strong>」。
      </p>
    </div>

    <div className="dossier-section">
      <h3 className="section-heading">二、只打過 3 場全勝，算不算史上最強？</h3>
      <p>
        不算。拿一枚普通硬幣連丟 3 次，全部正面的機率就有 1/8（12.5%）。為了避免「打得少卻一戰封神」，我們採用統計學的<strong>向平均拉回（Empirical Bayes Shrinkage）</strong>公式：
      </p>
      <div className="kv-box mono" style={{ margin: "10px 0", fontSize: "0.9rem" }}>
        修正後分數 = (n ÷ (n + k)) × 個人平均 + (k ÷ (n + k)) × 全體平均(0)
      </div>
      <p>
        白話來說，就是先替每個人塞進 <span className="mono">k</span> 場表現普通的假想戰役（本資料集實測 <span className="mono">k = {meta.shrinkage.k.toFixed(2)}</span>）。打 25 場的人主要看自己實績；只打 1–3 場的人會被強力拉回 0%，而且他的 <strong>95% 不確定範圍橫線會非常長</strong>。
      </p>
      <p>
        <strong>唯一鐵則：只要兩位將領的橫線有重疊，我們就判定「資料不足以區分誰比較強」</strong>，絕不做單一總排行榜。
      </p>
    </div>

    <div className="dossier-section">
      <h3 className="section-heading">三、我們誠實承認的四個限制（T06 與 T12 實測）</h3>
      <ol style={{ paddingLeft: 20 }}>
        <li style={{ marginBottom: 8 }}>
          <strong>加入工事與地形，並沒有穩定比「只看兵力比」更準</strong>：在 5-fold 交叉驗證與 1940 年後的時間切分中，只看兵力比的簡單模型校準度反而更好（斜率 0.96 vs. 0.75），且整體 ROC-AUC 僅約 0.58–0.59。原因之一是戰前選擇偏差——攻方遇到堅固工事或險地時，本來就會先集結更多兵力或繞道不打。
        </li>
        <li style={{ marginBottom: 8 }}>
          <strong>資料嚴重偏重歐美與近代</strong>：CDB90 共 {meta.dataset_summary.total_battles} 場陸戰中，<strong>{meta.dataset_summary.western_theater_pct}% 發生在歐美戰場</strong>、<strong>{meta.dataset_summary.ww1_ww2_pct}% 集中在一戰與二戰</strong>。因此系統預設關閉跨文化直接比較，並阻擋相差超過 100 年的跨世代類比。
        </li>
        <li style={{ marginBottom: 8 }}>
          <strong>資料顆粒度不均與倖存者偏差</strong>：CDB90 在二戰義大利與沖繩記錄了大量師級交戰，導致部分二戰師長場次比格蘭特還多；同時，打輸前兩場就被撤換的將領在資料中場次極少，因此凡 <span className="mono">n &lt; 5</span> 一律標示低樣本警示。
        </li>
        <li style={{ marginBottom: 8 }}>
          <strong>哪些結論換個假設就會翻轉（T12 穩健性測試）</strong>：
          <ul style={{ marginTop: 4 }}>
            <li>排除勝負判準不明確的戰役（<span className="mono">crit = 2</span>）後，<strong>威靈頓公爵</strong>會從「顯著大於 0」退回「跨過 0」；<strong>大山巖</strong>從跨過 0 升為大於 0；<strong>卡多爾納</strong>從跨過 0 落入小於 0。</li>
            <li>改用「只看兵力比」模型或將縮減參數調保守（<span className="mono">k = 8</span>）後，<strong>西蒙·玻利瓦爾 vs. 桑塔·安納</strong>原本不重疊的兩條橫線會轉為重疊。</li>
            <li>相對穩定的結論：<strong>拿破崙</strong>與<strong>腓特烈大帝</strong>在全部 5 種測試規格下皆大於 0，且兩人橫線始終重疊；<strong>羅伯特·李 vs. 格蘭特</strong>始終跨過 0 且重疊。</li>
          </ul>
        </li>
      </ol>
    </div>

    <div className="dossier-section">
      <h3 className="section-heading">四、為什麼要把戰爭罪行與回憶錄寫得這麼顯眼？</h3>
      <p>
        歷史上許多名將同時是自己戰史的主要作者（例如拿破崙、格蘭特、魯登道夫、蒙哥馬利、朱可夫），回憶錄常放大個人功績並把敗仗推給下屬或盟友，因此本履歷一律以印章標示「寫過回憶錄」。
      </p>
      <p>
        同樣地，戰場上的勝敗數字不能抵銷對平民、戰俘或被佔領區造成的暴行。所有 30 份履歷的「戰爭罪行或爭議」欄均為必填，與戰績同等顯眼呈現，並附上公開來源與史料矛盾紀錄；查無紀錄者亦誠實寫明查無紀錄。
      </p>
    </div>
  </article>
);
