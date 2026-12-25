import type { GameState, HistoryEvent, PowerId, ScenarioId } from '../engine';
import { HISTORY, SCENARIOS } from '../engine';
import type { EventText } from './events-text';
import { setCalendar, setPowerNames } from './labels';

/** 歷史劇本的時代、強權名稱與史實結果。強權只換名字，規則不變。 */
export const HISTORY_META: Partial<Record<ScenarioId, { era: string; powers: Record<PowerId, string>; result: string }>> = {
  weimar1930: {
    era: '1930 年 3 月・德國', powers: { north: '蘇聯', ocean: '美國', east: '法國' },
    result: '1930 年 9 月改選後，極右政黨從 12 席暴增到 107 席。總理靠緊急命令撐到 1932 年 5 月被總統撤換；1933 年 1 月，極右政黨黨魁出任總理，距開局 34 個月。',
  },
  anpo1960: {
    era: '1960 年 1 月・日本', powers: { north: '蘇聯', ocean: '美國', east: '中國' },
    result: '眾議院在 5 月強行表決，6 月抗議學生死亡、美國總統取消訪問，條約在 6 月 19 日自動生效。總理隨即宣布辭職，繼任者推出所得倍增計畫，執政黨在 11 月的大選拿下 296 席。',
  },
  chile1970: {
    era: '1970 年 11 月・智利', powers: { north: '蘇聯', ocean: '美國', east: '中國' },
    result: '銅礦國有化在國會一致通過，之後外國信用中斷，1972 年物價上漲約 160%。1973 年 6 月一次政變失敗，8 月眾議院決議指政府違憲，9 月 11 日軍事政變推翻政府，距開局 34 個月。',
  },
  poland1989: {
    era: '1989 年 9 月・波蘭', powers: { north: '蘇聯', ocean: '美國', east: '西德' },
    result: '1990 年 1 月起實施休克療法，物價年增率從 1989 年的約 640% 降到 1990 年的約 250%，經濟萎縮約一成，失業率在年底升到約 6%。總理在 1990 年底的總統大選只拿第三名，外債在 1991 年減半。',
  },
  taiwan2000: {
    era: '2000 年 5 月・臺灣', powers: { north: '日本', ocean: '美國', east: '中國' },
    result: '跨黨派閣揆在 10 月為核四辭職，新閣揆宣布停建，在野黨發動罷免連署。大法官解釋後核四在 2001 年 2 月復工；2001 年經濟出現負成長，但年底立委改選，執政黨以 87 席成為最大黨，仍未過半。',
  },
};

/** 歷史劇本每月背景變化的名稱。 */
const BACKDROP: Partial<Record<ScenarioId, string>> = { weimar1930: '大蕭條', anpo1960: '經濟起飛', chile1970: '景氣、物價與群眾動員', poland1989: '經濟轉型', taiwan2000: '科技泡沫' };

/** 歷史劇本的開局年月換成第 month 個月的年月。 */
export function historyDate(id: ScenarioId, month: number): string | null {
  const date = SCENARIOS[id].date;
  if (!date) return null;
  const n = date.month - 1 + month - 1;
  return `${date.year + Math.floor(n / 12)} 年 ${(n % 12) + 1} 月`;
}

type Text = { title: string; text: string; scene: string; choices: { label: string; note?: string }[] };

export const HISTORY_TEXT: Record<string, Text> = {
  // ---- 1930 德國 ----
  'weimar1930-cabinet': {
    title: '總統內閣', scene: 'institution',
    text: '大聯合內閣為了失業保險費率吵到垮台。總統任命你組閣，答應必要時用憲法第 48 條的緊急命令支持你，所以國會沒有過半也不算共治；國會裡沒有任何一個多數願意替你背書。',
    choices: [
      { label: '靠總統的緊急命令治國', note: '馬上多 4 點政治資本，但權力制衡下降，國會之後可能反撲。' },
      { label: '爭取社會民主黨容忍', note: '最大黨答應不倒閣，代價是要照顧勞工。' },
      { label: '拉攏右派民族主義者', note: '軍方與農村滿意，勞工不滿。' },
    ],
  },
  'weimar1930-dissolve': {
    title: '國會要求撤回緊急命令', scene: 'vote',
    text: '國會以些微多數通過決議，要求撤回你用緊急命令頒布的財政措施。照憲法，你只能撤回，或請總統解散國會。',
    choices: [
      { label: '解散國會，提前改選', note: '兩個月後改選。經濟越差、信任越低，極左與極右拿得越多。' },
      { label: '撤回命令，回頭和社會民主黨談', note: '國會保住了，但要多花錢照顧失業者。' },
      { label: '不理會國會，繼續以命令施政', note: '不必改選，但權力制衡與自由明顯下降。' },
    ],
  },
  'weimar1930-election': {
    title: '九月改選', scene: 'vote',
    text: '開票結果出爐。失業的人越多，選票越往兩端跑：極右政黨與共產黨都大幅成長，中間政黨被掏空。新國會更難湊出多數。',
    choices: [
      { label: '請社會民主黨容忍你的政府', note: '最大黨答應不倒閣，但每張法案都要照顧勞工。' },
      { label: '繼續以緊急命令施政', note: '不必看國會臉色，權力制衡再降一截。' },
    ],
  },
  'weimar1930-bank': {
    title: '大銀行倒閉', scene: 'crash',
    text: '全國第二大銀行停止付款，民眾在各地分行外排隊擠兌，金融危機隨即爆發。外國債權人正在討論是否暫緩戰爭賠款。',
    choices: [
      { label: '宣布銀行假期，國家出資接管', note: '擠兌停住，國庫大失血。' },
      { label: '讓銀行倒閉，守住財政紀律', note: '國庫不動，經濟與穩定重挫。' },
      { label: '請強權延長賠款暫緩，換取緊急貸款', note: '美國關係改善，法國要你讓步。' },
    ],
  },
  'weimar1930-work': {
    title: '以工代賑計畫', scene: 'labor',
    text: '工會經濟學家提出以赤字支應公共工程、讓失業者回去上班的計畫。財政部警告，借錢會讓人想起 1923 年的惡性通膨。',
    choices: [
      { label: '採納計畫，以赤字支應公共工程', note: '國庫 −8，經濟不再隨大蕭條下滑。' },
      { label: '堅持平衡預算，等賠款取消', note: '國庫小補，失業者繼續失望。' },
    ],
  },
  'weimar1930-president': {
    title: '總統大選', scene: 'vote',
    text: '八十四歲的老總統要再選一任，極右政黨的黨魁也宣布參選。中間與左派政黨只能把票集中在老總統身上。',
    choices: [
      { label: '全力替老總統助選', note: '老總統連任，信任與穩定小升；民族主義的農村不滿。' },
      { label: '保持中立', note: '選戰期間社會更加動盪。' },
    ],
  },
  'weimar1930-ban': {
    title: '準軍事組織', scene: 'protest',
    text: '極右政黨的衝鋒隊和共產黨的赤色陣線每週在街頭鬥毆，人數已經比國防軍還多。內政部長要你決定要不要下禁令。',
    choices: [
      { label: '同時禁止左右兩邊的組織', note: '街頭安靜下來，但同情衝鋒隊的軍方很不滿。' },
      { label: '只禁止赤色陣線', note: '軍方滿意，勞工覺得你偏袒。' },
      { label: '不下禁令', note: '暴力持續，穩定再掉。' },
    ],
  },
  'weimar1930-dissolve2': {
    title: '總統要求再次解散國會', scene: 'institution',
    text: '經濟還沒好轉，總統身邊的顧問說服他：只要再選一次，就能湊出右派多數。總統要你副署解散令。',
    choices: [
      { label: '副署，再次改選', note: '經濟越差，極右政黨拿得越多，這次會比上次更多。' },
      { label: '以辭職相逼，勸阻總統', note: '不必改選，但總統從此不再替你撐腰，你得和他共治。' },
    ],
  },

  // ---- 1960 日本 ----
  'anpo1960-miike': {
    title: '三池煤礦大罷工', scene: 'labor',
    text: '礦業公司解僱一千兩百名工會幹部，礦工無限期罷工，各地工會派人前往聲援。煤礦正在被石油取代，這場罷工決定的是整個產業的命運。',
    choices: [
      { label: '支持資方，派警力維持礦區秩序', note: '企業主滿意，勞工憤怒。' },
      { label: '請中央勞動委員會調停', note: '花一點政治資本，兩邊都不太滿意。' },
      { label: '推動煤轉油，給礦工轉業補助', note: '國庫 −6，長期對經濟有利。' },
    ],
  },
  'anpo1960-treaty': {
    title: '新安保條約送國會', scene: 'trade',
    text: '你在華盛頓簽下的新安保條約要國會批准。在野黨說條約會把國家捲進強權的戰爭，學生與工會已經開始包圍國會。強權元首預定六月來訪。',
    choices: [
      { label: '延長會期，在眾議院強行表決', note: '請警察抬走在野黨議員。條約一個月後自動生效，但抗議會擴大。' },
      { label: '慢慢審議，等在野黨冷靜', note: '強權不太高興，兩個月後要表決。' },
      { label: '暫緩批准，要求強權修改條文', note: '學生滿意，強權關係大跌。' },
    ],
  },
  'anpo1960-siege': {
    title: '國會被包圍', scene: 'protest',
    text: '數十萬人包圍國會，一名女學生在衝突中死亡。強權元首的先遣人員在機場被示威者團團圍住。條約再過幾天就會自動生效。',
    choices: [
      { label: '請自衛隊出動維持秩序', note: '自由大跌，青年更憤怒。' },
      { label: '取消強權元首的訪問', note: '街頭稍微平靜，強權覺得丟臉。' },
      { label: '承諾條約生效後內閣總辭', note: '要 4 點政治資本，信任與穩定回升。' },
    ],
  },
  'anpo1960-vote': {
    title: '審議到期', scene: 'vote',
    text: '條約在國會審議了兩個月，在野黨的抗議沒有停，但執政黨仍然過半。強權在問什麼時候表決。',
    choices: [
      { label: '付諸表決', note: '條約通過，青年與勞工小幅不滿。' },
      { label: '再延長審議', note: '強權關係再降，三個月後會下最後通牒。' },
    ],
  },
  'anpo1960-ultimatum': {
    title: '強權的最後通牒', scene: 'trade',
    text: '強權的國務卿說，條約再不批准，駐軍與援助都要重新檢討。在野黨說這正好證明條約是不平等的。',
    choices: [
      { label: '批准條約', note: '強權關係回升，青年與勞工不滿。' },
      { label: '放棄這份條約', note: '強權關係大跌，北方強權趁機示好，企業主與軍公教不安。' },
    ],
  },
  'anpo1960-asanuma': {
    title: '在野黨委員長遇刺', scene: 'media',
    text: '最大在野黨的委員長在電視轉播的政見會上，被一名十七歲的右翼少年刺殺。全國在電視機前看著他倒下。',
    choices: [
      { label: '嚴辦右翼團體', note: '穩定小升，軍公教有人不滿。' },
      { label: '國會停會默哀，邀在野黨共商', note: '花 2 點政治資本，信任與穩定回升。' },
      { label: '低調處理', note: '信任下降，勞工與青年覺得政府冷漠。' },
    ],
  },
  'anpo1960-snap': {
    title: '要不要解散眾議院', scene: 'vote',
    text: '條約風暴過去，經濟正在起飛。黨內有人主張趁現在解散眾議院，讓選民替政府重新背書。',
    choices: [
      { label: '解散眾議院改選', note: '執政黨的席次跟著目前的支持度變化，可能多也可能少。' },
      { label: '等任期屆滿', note: '席次不變。' },
    ],
  },
  'anpo1960-income': {
    title: '所得倍增計畫', scene: 'economy',
    text: '經濟官僚提出十年內讓國民所得加倍的計畫：減稅、公共投資、低利貸款給出口產業。把政治的焦點從安保轉到薪水上。',
    choices: [
      { label: '採納所得倍增計畫', note: '國庫 −5，之後經濟每月小幅成長。' },
      { label: '維持財政紀律', note: '國庫小補，勞工有點失望。' },
    ],
  },

  // ---- 1970 智利 ----
  'chile1970-army': {
    title: '軍隊的憲政派', scene: 'army',
    text: '就職前，堅持軍隊不干政的陸軍總司令遭極右派綁架身亡。繼任的總司令也是憲政派，但軍官團裡有不少人不信任你的政府。',
    choices: [
      { label: '尊重軍中人事，保證不干涉', note: '軍人支持度上升。' },
      { label: '調走可疑的將領', note: '軍人支持度大跌，日後政變風險更高。' },
      { label: '替軍人加薪', note: '國庫 −4，軍人支持度上升。' },
    ],
  },
  'chile1970-land': {
    title: '農民占領莊園', scene: 'environment',
    text: '前任政府開始的土地改革太慢，南部農民開始自行占領大莊園。地主組織自衛隊，要求政府派警察。',
    choices: [
      { label: '加快土地改革', note: '農村滿意，企業主不安，經濟與穩定小跌。' },
      { label: '依法徵收，按程序補償', note: '國庫 −4，進度比較慢。' },
      { label: '派警察驅離占領者', note: '穩定小升，農村與勞工憤怒。' },
    ],
  },
  'chile1970-copper': {
    title: '銅礦國有化', scene: 'trade',
    text: '國會一致通過修憲，把外國公司的大銅礦收歸國有。剩下的問題是補償：外國公司過去十幾年的獲利遠超過正常水準。',
    choices: [
      { label: '扣除超額利潤，幾乎不補償', note: '國庫 +6，勞工高興，海洋強權關係大跌，可能招來信用封鎖。' },
      { label: '依國際仲裁補償外國公司', note: '國庫 −8，強權關係幾乎不變。' },
      { label: '和外國公司合資經營', note: '勞工失望，強權關係小升。' },
    ],
  },
  'chile1970-blockade': {
    title: '看不見的封鎖', scene: 'crash',
    text: '國際銀行與開發機構一家家停止放款，進口的零件與糧食開始短缺。強權不承認封鎖，但每一筆信用都卡住了。',
    choices: [
      { label: '向北方強權求援', note: '北方強權給一點錢，海洋強權更不高興。' },
      { label: '印鈔支應赤字', note: '國庫 +6，物價年增率馬上多 20%。' },
      { label: '削減支出', note: '經濟與勞工支持度大跌。' },
    ],
  },
  'chile1970-pots': {
    title: '空鍋遊行', scene: 'protest',
    text: '首都的中產階級婦女敲著空鍋子上街，抗議買不到雞蛋和食用油。在野黨的青年組織在遊行隊伍旁和左派青年打成一團。',
    choices: [
      { label: '實施物價管制與配給', note: '物價年增率 −8%，但黑市出現，經濟每月小幅流失。' },
      { label: '邀遊行代表到總統府對話', note: '花 2 點政治資本，中產稍微緩和。' },
      { label: '不予理會', note: '中產更憤怒，穩定下降。' },
    ],
  },
  'chile1970-strike': {
    title: '卡車司機大罷工', scene: 'transport',
    text: '卡車司機公會抗議運輸業要被收歸國營，全國罷工，商店老闆與醫師公會也跟著罷工。全國的物資運送幾乎停擺。',
    choices: [
      { label: '宣布緊急狀態，徵用卡車', note: '物資恢復，但企業主與中產憤怒。' },
      { label: '請軍方將領入閣', note: '軍人與穩定大升，權力制衡下降。' },
      { label: '答應不把運輸業收歸國營', note: '罷工結束，勞工覺得被出賣。' },
    ],
  },
  'chile1970-midterm': {
    title: '國會改選', scene: 'vote',
    text: '在野黨希望拿到三分之二，好彈劾你。開票結果，執政陣營的席次跟著你的支持度變化。',
    choices: [
      { label: '和基督教民主黨談判', note: '花 4 點政治資本，中產緩和，勞工不滿。' },
      { label: '拒絕妥協，加快改革', note: '勞工滿意，中產與企業主更憤怒。' },
    ],
  },
  'chile1970-tank': {
    title: '坦克政變', scene: 'army',
    text: '一個裝甲團開著坦克包圍總統府，幾個小時後被效忠憲法的部隊包圍投降。所有人都知道，這只是一次預演。',
    choices: [
      { label: '靠憲政派將領平定', note: '軍人支持度小升。' },
      { label: '號召工人占領工廠保衛政府', note: '勞工高興，軍人與企業主憤怒。' },
      { label: '宣布舉行公投決定政府去留', note: '要 5 點政治資本，信任與穩定回升。' },
    ],
  },
  'chile1970-illegal': {
    title: '眾議院指政府違憲', scene: 'court',
    text: '眾議院以 81 票對 47 票通過決議，指控政府一再違憲，呼籲軍方「讓法治恢復」。這幾乎是在邀請政變。',
    choices: [
      { label: '和反對派組聯合政府', note: '要 4 點政治資本，軍人與中產緩和，勞工不滿。' },
      { label: '不理會決議', note: '軍人支持度大跌。' },
      { label: '提早舉行總統大選', note: '信任與穩定小升。' },
    ],
  },

  // ---- 1989 波蘭 ----
  'poland1989-line': {
    title: '和過去劃一條粗線', scene: 'court',
    text: '你是四十年來第一位不屬於共黨的總理。秘密警察的檔案還鎖在部裡，內政部長與國防部長仍是舊執政黨的人。你要決定怎麼面對過去。',
    choices: [
      { label: '劃下粗線，不追究過去', note: '穩定上升，青年覺得太便宜舊政權。' },
      { label: '清查秘密警察與舊官僚', note: '權力制衡上升，軍公教大為不安。' },
      { label: '只解散秘密警察', note: '自由與制衡上升，軍公教有些不滿。' },
    ],
  },
  'poland1989-shock': {
    title: '休克療法', scene: 'economy',
    text: '財政部長提出計畫：1 月 1 日一次放開物價、凍結工資、讓貨幣可以兌換、開放進口。他說只有這樣才能在一年內止住惡性通膨。',
    choices: [
      { label: '一次放開物價、凍結工資、開放進口', note: '物價每月明顯下降，但第一年經濟萎縮、勞工與農民受苦。' },
      { label: '分三年慢慢放開', note: '痛苦比較少，物價降得很慢。' },
      { label: '先保住工資，補貼國營企業', note: '勞工滿意，物價繼續飛漲。' },
    ],
  },
  'poland1989-party': {
    title: '舊執政黨解散', scene: 'vote',
    text: '舊執政黨在最後一次黨代表大會上宣布解散，改組成社會民主黨。它留下的黨產、報社與房地產還在它手上。',
    choices: [
      { label: '收回舊黨國資產', note: '國庫 +4，權力制衡上升，軍公教不安。' },
      { label: '不追究', note: '穩定小升。' },
    ],
  },
  'poland1989-strikes': {
    title: '國營企業罷工潮', scene: 'labor',
    text: '工資凍結半年後，鐵路工人與礦工開始罷工，口號是「我們不是為了這個才推翻共產黨」。農民也開著拖拉機封路。',
    choices: [
      { label: '不讓步', note: '企業主滿意，勞工不滿，穩定下降。' },
      { label: '加薪', note: '勞工緩和，物價年增率多 8%。' },
      { label: '讓員工持股民營化', note: '經濟與國庫小升，勞工稍微滿意。' },
    ],
  },
  'poland1989-top': {
    title: '高層戰爭', scene: 'vote',
    text: '舊政權的總統同意提前下台，總統改由人民直選。團結工聯的領袖要參選，指責你改革太慢、對舊政權太軟。運動從裡面裂開了。',
    choices: [
      { label: '讓工會領袖去選總統', note: '自由與制衡上升，勞工滿意，中產有疑慮。' },
      { label: '總理親自參選', note: '自由與制衡上升。全國支持度 46 以上時信任 +5，不到時信任 −6、穩定 −3。' },
      { label: '主張先修憲再選', note: '要 3 點政治資本，勞工不滿。' },
    ],
  },
  'poland1989-debt': {
    title: '外債減半談判', scene: 'trade',
    text: '債權國俱樂部願意把官方外債減掉一半，條件是繼續執行國際貨幣基金的計畫。',
    choices: [
      { label: '接受計畫，換取外債減半', note: '國庫 +15，勞工小幅不滿。' },
      { label: '拒絕附帶條件', note: '國庫小跌，海洋強權關係下降。' },
    ],
  },

  // ---- 2000 臺灣 ----
  'taiwan2000-cabinet': {
    title: '全民政府', scene: 'institution',
    text: '你以 39% 的得票率當選，立法院裡執政黨只有 70 席。你請前朝執政黨的國防部長出任閣揆，號稱全民政府。',
    choices: [
      { label: '讓跨黨派閣揆放手做', note: '穩定上升，多 2 點政治資本。' },
      { label: '主要部會換上自己人', note: '要 3 點政治資本，中產有疑慮，青年支持。' },
    ],
  },
  'taiwan2000-nuclear': {
    title: '核四去留', scene: 'energy',
    text: '停建核四是黨的老承諾，核四已經蓋了三成。閣揆反對停建，說要停他就辭職；在野黨說停建要先經過立法院。',
    choices: [
      { label: '宣布停建，兌現競選承諾', note: '青年支持，企業主與中產不滿，在野黨可能發動罷免。' },
      { label: '續建', note: '企業主放心，青年覺得被背叛。' },
      { label: '交給再評估委員會', note: '要 3 點政治資本，先拖一陣子。' },
    ],
  },
  'taiwan2000-recall': {
    title: '罷免連署', scene: 'vote',
    text: '停建宣布的同一天，在野黨主席剛和你會面。在野黨覺得被羞辱，立委開始連署罷免總統，股市連跌好幾天。',
    choices: [
      { label: '道歉，和在野黨主席會面', note: '要 2 點政治資本，穩定回升，青年失望。' },
      { label: '不讓步', note: '穩定下降。' },
      { label: '聲請大法官解釋', note: '要 2 點政治資本，權力制衡上升。' },
    ],
  },
  'taiwan2000-ruling': {
    title: '大法官解釋', scene: 'court',
    text: '大法官解釋：停建本身不是違憲，但程序有瑕疵，行政院應該向立法院報告並取得同意。立法院隨即通過要求復工。',
    choices: [
      { label: '核四復工', note: '穩定上升，企業主放心，青年失望。' },
      { label: '堅持停建', note: '朝野全面對立，穩定與權力制衡下降。' },
    ],
  },
  'taiwan2000-bubble': {
    title: '網路泡沫破滅', scene: 'crash',
    text: '海外科技股崩盤，電子業訂單大減，失業率創新高。經濟出現負成長，在野黨說是政權輪替害的。',
    choices: [
      { label: '召開經濟發展諮詢會議', note: '要 2 點政治資本，企業主支持。' },
      { label: '擴大公共建設', note: '國庫 −8，經濟跌得比較少，勞工支持。' },
      { label: '把戒急用忍改成積極開放', note: '企業主支持，東方強權關係改善，青年有疑慮。' },
    ],
  },
  'taiwan2000-election': {
    title: '立委改選', scene: 'vote',
    text: '前總統支持的新政黨成立，從另一邊和你合作；在野陣營分裂成兩個政黨。開票結果跟著你的支持度變化。',
    choices: [
      { label: '和新成立的台灣團結聯盟合作', note: '青年支持，中產有疑慮。' },
      { label: '獨自選戰，主打拚經濟', note: '中產小幅支持。' },
    ],
  },
  'taiwan2000-wto': {
    title: '加入世界貿易組織', scene: 'trade',
    text: '等了十二年，國家終於以單獨關稅區的身分加入世界貿易組織。進口稻米與水果會衝擊農民。',
    choices: [
      { label: '設立農業救助基金', note: '國庫 −5，農村緩和。' },
      { label: '不另外補貼', note: '企業主支持，農村不滿。' },
    ],
  },
};

/** 史實事件的標題、內文與選項文字。 */
export function historyEventText(_state: GameState, event: HistoryEvent): EventText {
  const t = HISTORY_TEXT[event.id];
  return t ? { title: t.title, text: t.text, scene: t.scene, choices: t.choices } : { title: '史實事件', text: '', scene: 'institution', choices: [] };
}

/** 事件標題上方的小字。 */
export const historyKicker = (state: GameState) => `史實${state.scenario ? `・${historyDate(state.scenario.id, state.month) ?? ''}` : ''}`;

/** 影響圖與月報裡，史實事件造成的變化叫什麼。 */
export function historySource(source: string): string | null {
  const id = source.slice('history-'.length);
  const key = Object.keys(HISTORY_TEXT).find((k) => id === k || id.startsWith(`${k}-`));
  if (key) {
    const choice = id.slice(key.length + 1);
    const t = HISTORY_TEXT[key];
    return choice ? `${t.title}：${t.choices[choiceIndex(key, choice)]?.label ?? t.title}` : t.title;
  }
  return BACKDROP[id as ScenarioId] ?? null;
}

const choiceIndex = (key: string, choice: string) => {
  const def = HISTORY[key];
  if (!def) return -1;
  // 選項的 id 和數量不隨狀態改變，用空的狀態取 id 就好。
  try { return def.choices({} as GameState).findIndex((c) => c.id === choice); } catch { return -1; }
};

/** 換局或讀檔時，依劇本換上強權的名字與真實年月；state 是 null 時還原。 */
export function useScenarioLabels(state: GameState | null): void {
  const id = state?.scenario?.id;
  setPowerNames(id ? HISTORY_META[id]?.powers ?? null : null);
  setCalendar(id ? SCENARIOS[id].date ?? null : null);
}
