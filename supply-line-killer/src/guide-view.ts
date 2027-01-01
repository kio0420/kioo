interface SourceRecord {
  id: string;
  title: string;
  author: string;
  year: number | null;
  type: string;
  url: string;
  accessedDate: string;
  location: string;
  notes: string;
}

function esc(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * T12: Dedicated methodology, non-logistics causes, human cost, calibration errors,
 * and full source registry view.
 */
export function renderGuideView(sources: readonly SourceRecord[]): string {
  const sourceRows = sources
    .map(
      (s) => `
      <tr>
        <td><code>${esc(s.id)}</code></td>
        <td><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a></td>
        <td>${esc(s.author)}${s.year ? ` (${s.year})` : ''}</td>
        <td>${esc(s.location)}</td>
        <td>${esc(s.accessedDate)}</td>
      </tr>
    `,
    )
    .join('');

  return `
    <section class="card" aria-label="反後勤決定論：後勤以外的關鍵因素">
      <div class="card-header">
        <div>
          <h2 class="card-title">一、本專案不宣稱「後勤是唯一敗因」</h2>
          <p class="subtitle" style="margin-top:4px;font-size:13px;">後勤決定了一支軍隊「能不能活著走到戰場」，但歷史戰役的勝負同時取決於戰略、政治、情報、制空權與作戰決策。</p>
        </div>
      </div>

      <div class="history-grid">
        <div class="history-box">
          <h3>1812 征俄：後勤以外的因素</h3>
          <ul>
            <li><strong>政治誤判</strong>：拿破崙預期攻占莫斯科會迫使亞歷山大一世議和，但沙皇拒絕談判，使法軍在廢墟中白白耗掉 35 天。</li>
            <li><strong>俄軍戰略與焦土</strong>：巴克萊與庫圖佐夫刻意避戰後撤、清空沿途物資，並在博羅季諾給予法軍沉重消耗。</li>
            <li><strong>天候與疫病</strong>：夏季酷暑與斑疹傷寒在進入俄境初期即造成大量非戰鬥減員，深秋驟降的氣溫與降雪放大了撤退崩潰。</li>
          </ul>
        </div>
        <div class="history-box">
          <h3>1941–42 北非：後勤以外的因素</h3>
          <ul>
            <li><strong>制海與制空權</strong>：英國守住馬爾他島並掌握北非空中優勢，使軸心國地中海商船與陸上車隊承受持續打擊。</li>
            <li><strong>情報優勢（Ultra）</strong>：盟軍破譯德軍與義大利密碼，精準掌握油輪航期與前線部署。</li>
            <li><strong>戰略資源分配</strong>：德國絕大多數軍力投入東線（蘇德戰場），北非始終是次要戰區，無法獲得足夠增援。</li>
          </ul>
        </div>
        <div class="history-box">
          <h3>1944 英帕爾：後勤以外的因素</h3>
          <ul>
            <li><strong>盟軍空投補給（Operation Stamina）</strong>：英印第 14 軍在被包圍期間獲空運近 19,000 噸物資與增援，徹底打破了日軍「包圍即斷糧」的假設。</li>
            <li><strong>指揮體系與戰術誤判</strong>：第 15 軍司令牟田口廉也無視下屬師團長對補給的警告，堅持只帶三週口糧強攻，並押注「奪取英軍糧庫（丘吉爾給養）」。</li>
            <li><strong>盟軍頑強防禦</strong>：科希馬與英帕爾守軍頂住攻勢並掌握制空權，使日軍無法在雨季前達成戰術突破。</li>
          </ul>
        </div>
      </div>
    </section>

    <section class="card" aria-label="人命代價如實呈現">
      <div class="card-header">
        <div>
          <h2 class="card-title">二、人命代價（平實呈現，不計分）</h2>
          <p class="subtitle" style="margin-top:4px;font-size:13px;">補給線數字背後是真實的飢餓、疫病與死亡。本模擬器不對人員傷亡打分數，也不將飢餓作為笑料。</p>
        </div>
      </div>
      <div class="history-grid">
        <div class="history-box">
          <h3>1812 征俄</h3>
          <p>初期渡過涅曼河的大軍估計約 45 萬至 60 萬餘人（視是否計入後續增援與後勤部隊而異）。全役約 <strong>38 萬人死亡、失蹤或被俘</strong>，其中約半數死於疾病與飢寒交迫；俄軍與沿途平民同樣承受慘重死傷。</p>
        </div>
        <div class="history-box">
          <h3>1941–42 北非</h3>
          <p>在沙漠極端環境下，供水、醫療後送與燃料短缺使雙方官兵承受嚴重消耗，最終阿拉曼會戰與突尼西亞戰役導致軸心國北非部隊全線瓦解、逾二十萬名德義官兵陣亡、負傷或被俘。</p>
        </div>
        <div class="history-box">
          <h3>1944 英帕爾與科希馬</h3>
          <p>1944 年 3 月約 <strong>85,000 名日軍</strong>渡過欽敦江進攻，最終不到三分之一返回。各方統計日軍傷亡約 <strong>53,000 至 54,879 人</strong>，其中死亡估計約 <strong>13,376 人至 30,000 人以上</strong>，絕大多數死於飢餓、痢疾、瘧疾與雨季撤退途中的耗竭。英印聯軍亦承受約 12,603 至 16,500 人傷亡。</p>
        </div>
      </div>
    </section>

    <section class="card" aria-label="模型邊界與公開誤差">
      <div class="card-header">
        <div>
          <h2 class="card-title">三、三場共同檢驗與公開誤差（T09）</h2>
          <p class="subtitle" style="margin-top:4px;font-size:13px;">三場戰役共用同一套純 TypeScript 後勤引擎（核心程式禁止出現任何戰役名稱），以下如實公開基準模擬與史料的誤差。</p>
        </div>
      </div>
      <table class="data-table">
        <thead>
          <tr>
            <th>戰役</th>
            <th>模擬天數</th>
            <th>模型總損失</th>
            <th>史料參考</th>
            <th>主要誤差原因</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>1812 征俄</td>
            <td>172 天</td>
            <td>357,177 人</td>
            <td>約 380,000 人（-6%）</td>
            <td style="text-align:left;font-family:var(--font-sans);">未單獨模擬博羅季諾與渡河火力傷亡</td>
          </tr>
          <tr>
            <td>1941–42 北非</td>
            <td>120 天</td>
            <td>42,289 人（缺口 62%）</td>
            <td>長期燃料斷供、車輛耗損</td>
            <td style="text-align:left;font-family:var(--font-sans);">未模擬托布魯克繳獲物資與沿岸小船接駁</td>
          </tr>
          <tr>
            <td>1944 英帕爾</td>
            <td>120 天</td>
            <td>65,073 人</td>
            <td>53,000–54,879 人（+18–23%）</td>
            <td style="text-align:left;font-family:var(--font-sans);">未計入進攻初期零星繳獲與個人野外採集</td>
          </tr>
        </tbody>
      </table>
    </section>

    <section class="card" aria-label="完整史料與參考來源">
      <div class="card-header">
        <h2 class="card-title">四、史料與參考來源清單（${sources.length} 筆）</h2>
      </div>
      <div style="overflow-x:auto;">
        <table class="data-table">
          <thead>
            <tr>
              <th>source_id</th>
              <th style="text-align:left;">文獻／檔案</th>
              <th style="text-align:left;">作者／機構</th>
              <th style="text-align:left;">位置</th>
              <th>查閱日期</th>
            </tr>
          </thead>
          <tbody>
            ${sourceRows}
          </tbody>
        </table>
      </div>
    </section>
  `;
}
