// 不碰畫面的計算與文字。狀態一律由 status() 決定。
import type { AtlasSegment, Point, Story, StoryStep } from './data';
import { OLD_MAPS } from './oldmaps';
import { orderedEvents, status, type EventType, type Precision, type SegmentEvent, type Status } from './status';

export const FIRST_YEAR = 1887;
// 資料查到 2026-12-31。2027 年第一條新路線通車後才改，見 docs/DECISIONS.md 第七節。
export const LAST_YEAR = 2026;

/** 路線清單，依類別由北到南。 */
export const LINE_GROUPS: readonly { name: string; lines: readonly { id: string; name: string }[] }[] = [
  {
    name: '臺鐵幹線',
    lines: [
      { id: 'trunk-qing', name: '清代鐵路' },
      { id: 'trunk', name: '縱貫線' },
      { id: 'coast', name: '海線' },
      { id: 'chengzhui', name: '成追線' },
      { id: 'yilan', name: '宜蘭線' },
      { id: 'beihui', name: '北迴線' },
      { id: 'taitung', name: '臺東線' },
      { id: 'nanhui', name: '南迴線' },
      { id: 'pingtung', name: '屏東線' },
    ],
  },
  {
    name: '臺鐵支線與已停駛的鐵路',
    lines: [
      { id: 'tamsui', name: '淡水線' },
      { id: 'xinbeitou', name: '新北投支線' },
      { id: 'xindian', name: '新店線' },
      { id: 'zhonghe', name: '中和線' },
      { id: 'linkou', name: '林口線' },
      { id: 'pingxi', name: '平溪線' },
      { id: 'shenao', name: '深澳線' },
      { id: 'neiwan', name: '內灣線' },
      { id: 'liujia', name: '六家線' },
      { id: 'shengang', name: '神岡線' },
      { id: 'dongshi', name: '東勢線' },
      { id: 'taichung-port', name: '臺中港線' },
      { id: 'jiji', name: '集集線' },
      { id: 'shalun', name: '沙崙線' },
      { id: 'donggang', name: '東港線' },
      { id: 'hualien-port', name: '花蓮港線' },
      { id: 'keelung-port', name: '基隆臨港線' },
      { id: 'kaohsiung-port', name: '高雄臨港線' },
    ],
  },
  {
    name: '糖鐵客運營業線',
    lines: [
      { id: 'sugar-hukou', name: '糖鐵湖口線' },
      { id: 'sugar-xiashan', name: '糖鐵下山線' },
      { id: 'sugar-juxing', name: '糖鐵聚興線' },
      { id: 'sugar-houjia', name: '糖鐵后甲線' },
      { id: 'sugar-zhongnan', name: '糖鐵中南線' },
      { id: 'sugar-zhuoshui', name: '糖鐵濁水線' },
      { id: 'sugar-zhongliao', name: '糖鐵中寮線' },
      { id: 'sugar-xiaopu', name: '糖鐵小埔線' },
      { id: 'sugar-xianxilugang', name: '糖鐵線西鹿港線' },
      { id: 'sugar-yuanlinlugang', name: '糖鐵員林鹿港線' },
      { id: 'sugar-tianlin', name: '糖鐵田林線' },
      { id: 'sugar-xiluo', name: '糖鐵西螺線' },
      { id: 'sugar-citong', name: '糖鐵莿桐線' },
      { id: 'sugar-beigang', name: '糖鐵北港線' },
      { id: 'sugar-longyan', name: '糖鐵龍岩線' },
      { id: 'sugar-maoergan', name: '糖鐵貓兒干線' },
      { id: 'sugar-lunbei', name: '糖鐵崙背線' },
      { id: 'sugar-dounan', name: '糖鐵斗南線' },
      { id: 'sugar-kantoucuo', name: '糖鐵崁頭厝線' },
      { id: 'sugar-dalin', name: '糖鐵大林線' },
      { id: 'sugar-xiaomei', name: '糖鐵小梅線' },
      { id: 'sugar-xingang', name: '糖鐵新港線' },
      { id: 'sugar-jiayi', name: '糖鐵嘉義線' },
      { id: 'sugar-kouhu', name: '糖鐵口湖線' },
      { id: 'sugar-puzi', name: '糖鐵朴子線' },
      { id: 'sugar-nanjing', name: '糖鐵南靖線' },
      { id: 'sugar-budai', name: '糖鐵布袋線' },
      { id: 'sugar-xuejia', name: '糖鐵學甲線' },
      { id: 'sugar-wushulin', name: '糖鐵烏樹林線' },
      { id: 'sugar-baihe', name: '糖鐵白河線' },
      { id: 'sugar-longtian', name: '糖鐵隆田線' },
      { id: 'sugar-shanhua', name: '糖鐵善化線' },
      { id: 'sugar-yushan', name: '糖鐵玉善線' },
      { id: 'sugar-guanmiao', name: '糖鐵關廟線' },
      { id: 'sugar-qiwei', name: '糖鐵旗尾線' },
      { id: 'sugar-ligang', name: '糖鐵里港線' },
      { id: 'sugar-donggang', name: '糖鐵東港線' },
      { id: 'sugar-beishizi', name: '糖鐵北勢子—潮州' },
      { id: 'sugar-linyuan', name: '糖鐵林園線' },
      { id: 'sugar-xiaogang', name: '糖鐵小港線' },
    ],
  },
  {
    name: '高鐵',
    lines: [
      { id: 'hsr', name: '台灣高鐵' },
    ],
  },
  {
    name: '捷運與輕軌',
    lines: [
      { id: 'trtc-br', name: '臺北捷運文湖線' },
      { id: 'trtc-r', name: '臺北捷運淡水信義線' },
      { id: 'trtc-xbt', name: '臺北捷運新北投支線' },
      { id: 'trtc-g', name: '臺北捷運松山新店線' },
      { id: 'trtc-xbl', name: '臺北捷運小碧潭支線' },
      { id: 'trtc-o', name: '臺北捷運中和新蘆線' },
      { id: 'trtc-bl', name: '臺北捷運板南線' },
      { id: 'ntmc-y', name: '新北捷運環狀線' },
      { id: 'ntmc-lb', name: '新北捷運三鶯線' },
      { id: 'ntmc-v', name: '淡海輕軌' },
      { id: 'ntmc-k', name: '安坑輕軌' },
      { id: 'tymc-a', name: '桃園機場捷運' },
      { id: 'tmrt-g', name: '臺中捷運綠線' },
      { id: 'krtc-r', name: '高雄捷運紅線' },
      { id: 'krtc-o', name: '高雄捷運橘線' },
      { id: 'krtc-c', name: '高雄環狀輕軌' },
    ],
  },
  {
    name: '國道',
    lines: [
      { id: 'freeway-1', name: '國道1號' },
      { id: 'freeway-1h', name: '國道1號高架（汐止—楊梅）' },
      { id: 'freeway-2', name: '國道2號' },
      { id: 'freeway-2a', name: '國道2號甲線' },
      { id: 'freeway-3', name: '國道3號' },
      { id: 'freeway-3a', name: '國道3號甲線' },
      { id: 'freeway-4', name: '國道4號' },
      { id: 'freeway-5', name: '國道5號' },
      { id: 'freeway-6', name: '國道6號' },
      { id: 'freeway-8', name: '國道8號' },
      { id: 'freeway-10', name: '國道10號' },
    ],
  },
  {
    name: '快速公路',
    lines: [
      { id: 'expwy-61', name: '台61線（西濱）' },
      { id: 'expwy-61b', name: '台61乙線' },
      { id: 'expwy-62', name: '台62線' },
      { id: 'expwy-62a', name: '台62甲線' },
      { id: 'expwy-63', name: '台63線（中投）' },
      { id: 'expwy-63a', name: '台63甲線' },
      { id: 'expwy-64', name: '台64線' },
      { id: 'expwy-65', name: '台65線' },
      { id: 'expwy-66', name: '台66線' },
      { id: 'expwy-68', name: '台68線' },
      { id: 'expwy-72', name: '台72線' },
      { id: 'expwy-74', name: '台74線' },
      { id: 'expwy-74a', name: '台74甲線' },
      { id: 'expwy-76', name: '台76線' },
      { id: 'expwy-78', name: '台78線' },
      { id: 'expwy-82', name: '台82線' },
      { id: 'expwy-84', name: '台84線' },
      { id: 'expwy-86', name: '台86線' },
      { id: 'expwy-88', name: '台88線' },
    ],
  },
  {
    name: '縱貫、橫貫與東部公路',
    lines: [
      { id: 'prov-1', name: '縱貫公路（台1線）' },
      { id: 'prov-7', name: '北橫公路（台7線）' },
      { id: 'prov-7a', name: '中橫宜蘭支線（台7甲線）' },
      { id: 'prov-8', name: '中橫公路（台8線）' },
      { id: 'prov-14a', name: '中橫霧社支線（台14甲線）' },
      { id: 'prov-20', name: '南橫公路（台20線）' },
      { id: 'prov-9-suhua', name: '蘇花公路（台9線、台9丁線）' },
      { id: 'prov-9-nanhui', name: '南迴公路（台9線、台9戊線）' },
    ],
  },
];
export const LINES = LINE_GROUPS.flatMap((g) => g.lines);

const STATUS_LABEL: Record<Status, string> = {
  not_yet: '尚未興建',
  planned: '規劃中',
  under_construction: '施工中',
  operating: '營運中',
  suspended: '停駛',
  gone: '已消失',
  cancelled: '未興建',
};

const isSugar = (segment: AtlasSegment) => segment.line_id.startsWith('sugar-');

export function statusLabel(segment: AtlasSegment, value: Status): string {
  if (segment.mode === 'road') {
    if (value === 'operating') return '通車中';
    if (value === 'suspended') return '中斷';
  }
  // 停辦客運後，鐵軌可能仍運甘蔗
  if (value === 'gone' && isSugar(segment)) return '客運已停辦';
  return STATUS_LABEL[value];
}

export const EVENT_LABEL: Record<EventType, string> = {
  planned: '規劃',
  approved: '核准',
  construction_start: '開工',
  opened: '通車',
  rerouted: '改線',
  replaced: '被新線取代',
  electrified: '電氣化',
  double_tracked: '雙軌化',
  underground: '地下化',
  suspended: '停駛',
  closed: '廢止',
  cancelled: '取消',
};

/** 停駛後再通車寫「恢復行駛」；公路用「中斷」與「恢復通行」。 */
export function eventLabel(segment: AtlasSegment, event: SegmentEvent): string {
  const before = event.date === null ? [] : orderedEvents(segment.events);
  const resumed = event.type === 'opened' && before.slice(0, before.indexOf(event)).some((e) => e.type === 'suspended');
  const road = segment.mode === 'road';
  if (resumed) return road ? '恢復通行' : '恢復行駛';
  if (event.type === 'closed' && isSugar(segment)) return '停辦客運';
  return road && event.type === 'suspended' ? '中斷' : EVENT_LABEL[event.type];
}

const PLACE: Record<string, string> = {
  keelung: '基隆', badu: '八堵', shuifanjiao: '水返腳（汐止）', xizhi: '汐止', xikou: '錫口（松山）',
  dadaocheng: '大稻埕', daleikeng: '打類坑（迴龍）', taipei: '臺北', taoyuan: '桃園', zhongli: '中壢', yangmei: '楊梅',
  hsinchu: '新竹', zhonggang: '中港（竹南）', miaoli: '苗栗', sanchahe: '三叉河（三義）', huludun: '葫蘆墩（豐原）',
  changhua: '彰化', douliu: '斗六', chiayi: '嘉義', shinei: '新營', tainan: '臺南', takao: '打狗（高雄）',
  zhunan: '竹南', qingshui: '清水', zhuifen: '追分', chenggong: '成功',
  suao: '蘇澳', suaoxin: '蘇澳新', sijiaoting: '四腳亭', ruifang: '瑞芳', houtong: '猴硐', sandiaoling: '三貂嶺', mudan: '牡丹',
  shuangxi: '雙溪', fulong: '福隆', shicheng: '石城', dali: '大里', toucheng: '頭城', jiaoxi: '礁溪', yilan: '宜蘭', wuta: '武塔',
  hanben: '漢本', heping: '和平', xincheng: '新城', beipu: '北埔', hualiangang: '花蓮港', hualien: '花蓮', jingtong: '菁桐',
  haikeguan: '海科館', badouzi: '八斗子', shenao: '深澳', haibin: '海濱', liandong: '濂洞',
  hualienjiu: '花蓮舊站', hualienport: '花蓮港', nanbin: '花蓮港海岸（南濱）', shoufeng: '壽豐', fenglin: '鳳林', guangfu: '光復', fuyuan: '富源',
  ruisui: '瑞穗', sanmin: '三民', yuli: '玉里', guanshan: '關山', taitung: '臺東', taitungjiu: '臺東舊站', taitunghaian: '臺東海岸',
  zhiben: '知本', taimali: '太麻里', fangliao: '枋寮', kaohsiung: '高雄', jiuqutang: '九曲堂', pingtung: '屏東', chaozhou: '潮州',
  nanzhou: '南州', linbian: '林邊', jiadong: '佳冬', zhenan: '鎮安', donggang: '東港',
  sanyi: '三義', fengyuan: '豐原', gaoxiong: '高雄', tamsui: '淡水', beitou: '北投', xinbeitou: '新北投', wanhua: '萬華', gongguan: '公館',
  xindian: '新店', banqiao: '板橋', zhonghe: '中和', linkou: '林口', xinzhu: '新竹', zhudong: '竹東', hexing: '合興', neiwan: '內灣',
  zhuzhong: '竹中', liujia: '六家', ershui: '二水', zhuoshui: '濁水', jiji: '集集', checheng: '車埕', tanzi: '潭子', shengang: '神岡',
  dongshi: '東勢', jianan: '甲南（今臺中港站）', taichunggang: '臺中港', zhongzhou: '中洲', shalun: '沙崙',
  nangang: '南港', zuoying: '左營', dongwuyuan: '動物園', zhongshanguozhong: '中山國中', nangangzhanlanguan: '南港展覽館', danshui: '淡水',
  zhongshan: '中山', taibeichezhan: '臺北車站', zhongzhengjiniantang: '中正紀念堂', xiangshan: '象山', guangcifengtiangong: '廣慈/奉天宮',
  guting: '古亭', ximen: '西門', songshan: '松山', qizhang: '七張', xiaobitan: '小碧潭', nanshijiao: '南勢角',
  zhongxiaoxinsheng: '忠孝新生', luzhou: '蘆洲', daqiaotou: '大橋頭', fuda: '輔大', huilong: '迴龍', longshansi: '龍山寺',
  shizhengfu: '市政府', xinpu: '新埔', yongning: '永寧', kunyang: '昆陽', dingpu: '頂埔',
  dapinglin: '大坪林', xinbeichanyeyuanqu: '新北產業園區', yingtaofude: '鶯桃福德', huanbei: '環北', laojiexi: '老街溪', hongshulin: '紅樹林',
  kanding: '崁頂', binhaishalun: '濱海沙崙', danshuiyurenmatou: '淡水漁人碼頭', shuangcheng: '雙城', shisizhang: '十四張',
  xiaogang: '小港', qiaotouhuochezhan: '橋頭火車站', nangangshan: '南岡山（岡山高醫）', gangshanchezhan: '岡山車站', xiziwan: '西子灣（哈瑪星）',
  daliao: '大寮', lizinei: '籬仔內', kaixuanzhonghua: '凱旋中華', gaoxiongzhanlanguan: '高雄展覽館', boerdayi: '駁二大義', hamaxing: '哈瑪星',
  gushanqugongsuo: '鼓山區公所', taitiemeishuguan: '臺鐵美術館', aihezhixin: '愛河之心', kaixuangongyuan: '凱旋公園',
  beitunzongzhan: '北屯總站', gaotietaizhongzhan: '高鐵臺中站',
  xi4: '西4碼頭', xiandong: '仙洞', niuchougang: '牛稠港', waigang: '基隆外港',
  kaohsiunggang: '高雄港', chenggongroad: '成功路口', qianzhenyard: '前鎮車場', qianzhen: '前鎮', container3: '第三貨櫃中心',
  // 公路
  neihu: '內湖', yuanshan: '圓山', sanchong: '三重', taichung: '臺中', wangtian: '王田', dingti: '堤頂', wugu: '五股', jichang: '機場', jichangxitong: '機場系統',
  yingge: '鶯歌', zhentou: '圳頭', dayuan: '大園', jijin: '基金', muzha: '木柵', tucheng: '土城', sanying: '三鶯', houlong: '後龍', longjing: '龍井',
  kuaiguan: '快官', caotun: '草屯', xinhua: '新化', guanmiao: '關廟', yanchao: '燕巢', jiuru: '九如', linluo: '麟洛', dapengwan: '大鵬灣', taibei: '臺北',
  shenkeng: '深坑', houfeng: '后豐', fengshi: '豐勢', tanzixitong: '潭子系統', shiding: '石碇', wufeng: '霧峰', dongcaotun: '東草屯', ailan: '愛蘭', puli: '埔里',
  qishan: '旗山', bali: '八里', luzhu: '蘆竹', guanyin: '觀音', yongan: '永安', xinfeng: '新豐', fengbi: '鳳鼻隧道', jinshuiqiao: '浸水橋', baishatun: '白沙屯',
  tongxiao: '通霄', fangli: '房裡', xianxi: '線西', fuxing: '福興', wanggong: '王功', fangyuan: '芳苑', dacheng: '大城', xibinbei: '西濱大橋北端', xibinnan: '西濱大橋南端',
  qiaotou: '橋頭', huzinei: '湖仔內', wutiaogang: '五條港', kouhu: '口湖', shuijing: '水井', budaiyi: '布袋一', budaier: '布袋二', nankunshen: '南鯤鯓', beimen: '北門',
  jiangjun: '將軍', qigu: '七股', shifen: '十份', hemei: '和美', anle: '安樂', ruibin: '瑞濱', xiaodong: '孝東', zhongtou: '中投公路', xiulang: '秀朗橋',
  xinzhuang: '新莊', daxi: '大溪', nanliao: '南寮', rongbin: '榮濱路', shitan: '獅潭', zhongqing: '中清', songzhu: '松竹', zhanghua: '彰化', huatan: '花壇',
  wenjin: '文津', xizhuang: '西庄', puyan: '埔鹽', linchu: '林厝', zhongxing: '中興系統', taixi: '台西', gukeng: '古坑', puzi: '朴子', shuishang: '水上',
  xuejia: '學甲', xiaying: '下營系統', madou: '麻豆', taiyixian: '台1線', yujing: '玉井', wanli: '灣裡', wujia: '五甲', zhutian: '竹田', qilan: '棲蘭',
  lishan: '梨山', guguan: '谷關', deji: '德基', taroko: '太魯閣', wushe: '霧社', dayuling: '大禹嶺', meishankou: '梅山口', tianchi: '天池', xiangyang: '向陽',
  haiduan: '海端', heren: '和仁', daqingshui: '大清水', suaogai: '蘇澳', dongaogai: '東澳', nanaogai: '南澳', hepinggai: '和平', hezhonggai: '和中', daqingshuigai: '大清水',
  fenggang: '楓港', caopu: '草埔', anshuo: '安朔', dawu: '大武', caopugai: '草埔', anshuogai: '安朔', xizhou: '溪州', xiluo: '西螺', xiluoxin: '西螺',
  // 糖鐵
  juxing: '聚興', xinzhuangzi: '新庄子', boluowen: '波羅紋', xiashan: '下山', wandouliu: '萬斗六', nantou: '南投', mingjian: '名間', xiangqinliao: '鄉親寮', lugang: '鹿港',
  yuanlin: '員林', xihu: '溪湖', erlin: '二林', tianzhong: '田中', wailuzhu: '外蘆竹', houli: '后里', dajia: '大甲', songzijiao: '松子腳', daangang: '大安港',
  huwei: '虎尾', tianwei: '田尾', beigang: '北港', dalao: '大荖（土庫分歧）', baozhong: '褒忠', longyan: '龍岩', wukuailiao: '五塊寮', haikou: '海口（臺西）', wukuaicuo: '五塊厝',
  shicuo: '施厝', sanxing: '三姓（三盛）', xinghuacuo: '興化厝', mailiao: '麥寮', dounan: '斗南', dalun: '大崙', kantoucuo: '崁頭厝（永光）', dalin: '大林', xiaomei: '小梅（梅山）',
  xingang: '新港', jiayi: '嘉義', wumayuan: '烏麻園', gangqian: '港墘', suantou: '蒜頭', nanjing: '南靖', xinying: '新營', yanshui: '鹽水', budai: '布袋',
  liuying: '柳營', fanshe: '番社（東山）', wushulin: '烏樹林', baihe: '白河', fanzitian: '番子田（隆田）', jiali: '佳里', jialixing: '佳里興', erchonggang: '二重港', shanhua: '善化',
  shenshe: '神社前（公誠村）', zuozhen: '左鎮', xipu: '溪埔', qiwei: '旗尾', zhutoujiao: '竹頭角', fengshan: '鳳山', linyuan: '林園（林子邊）', gongchang: '工場（小港）', pingzhong: '屏中',
  ligang: '里港', zhuanzaidi: '磚仔地', jiuliao: '舊寮', gantangmen: '甘棠門（仙公廟）', xinyuan: '新園', beishizi: '北勢子', mayuan: '麻園', xiaopushe: '小埔社',
};

// 同起訖的新舊線位，用 id 的最後一節或整個 id 區分
const VARIANT: Record<string, string> = {
  'trunk-north-taipei-taoyuan': '舊線', 'trunk-north-yangmei-hsinchu': '舊線',
  old: '舊線', 1067: '1067 公釐軌距', 1997: '1997 年新線', 2013: '2013 年改線', ziqiang: '自強隧道',
  'prov-9-suhua-suaogai-dongaogai': '蘇花改', 'prov-9-suhua-nanaogai-hepinggai': '蘇花改', 'prov-9-suhua-hezhonggai-daqingshuigai': '蘇花改',
  'prov-9-nanhui-caopugai-anshuogai': '南迴改', 'prov-1-xizhou-xiluo': '西螺大橋', 'prov-1-xizhou-xiluoxin': '溪州大橋',
};

/** 拼音和鐵路站名撞在一起的線段。 */
const LABEL: Record<string, string> = {
  'freeway-3-xinzhu-xiangshan': '新竹系統—香山', 'freeway-3-xiangshan-zhunan': '香山—竹南',
  'freeway-3-houlong-zhonggang': '後龍—中港系統', 'freeway-3-zhonggang-longjing': '中港系統—龍井',
  'expwy-61-jinshuiqiao-xiangshan': '浸水橋—香山', 'expwy-61-xiangshan-baishatun': '香山—白沙屯',
  'expwy-61b-shengang-hemei': '伸港—和美', 'expwy-82-dongshi-puzi': '東石—朴子',
};

export function segmentLabel(id: string): string {
  if (LABEL[id]) return LABEL[id];
  const parts = id.split('-');
  const variant = VARIANT[parts.at(-1)!];
  if (variant) parts.pop();
  const note = variant ?? VARIANT[id];
  return parts.slice(-2).map((p) => PLACE[p] ?? p).join('—') + (note ? `（${note}）` : '');
}

export function dateLabel(date: string | null, precision: Precision): string {
  if (date === null) return '日期不明';
  const [y, m, d] = date.split('-');
  if (precision === 'day') return `${y}年${Number(m)}月${Number(d)}日`;
  return precision === 'approx' ? `約${y}年` : `${y}年`;
}

/** 該年的名稱（from 含當年，to 不含）；沒有符合的就用第一個。 */
export function nameAt(segment: AtlasSegment, year: number): string {
  const hit = segment.names.find((n) => (n.from === null || Number(n.from.slice(0, 4)) <= year) && (n.to === null || year < Number(n.to.slice(0, 4))));
  return (hit ?? segment.names[0])!.name;
}

export function lengthKm(coords: readonly Point[]): number {
  let km = 0;
  for (let i = 1; i < coords.length; i++) {
    const [x1, y1] = coords[i - 1]!;
    const [x2, y2] = coords[i]!;
    const rad = Math.PI / 180;
    const h =
      Math.sin(((y2 - y1) * rad) / 2) ** 2 +
      Math.cos(y1 * rad) * Math.cos(y2 * rad) * Math.sin(((x2 - x1) * rad) / 2) ** 2;
    km += 2 * 6371 * Math.asin(Math.sqrt(h));
  }
  return km;
}

export const LAYERS = [
  { id: 'rail', name: '鐵路' }, { id: 'sugar', name: '糖鐵' }, { id: 'hsr', name: '高鐵' }, { id: 'metro', name: '捷運、輕軌' }, { id: 'road', name: '公路' },
] as const;
export type Layer = (typeof LAYERS)[number]['id'];

export const layerOf = (s: AtlasSegment): Layer => (isSugar(s) ? 'sugar' : s.mode === 'light_rail' ? 'metro' : s.mode);

export interface YearRow {
  year: number;
  /** 軌道合計，不含公路（D20） */
  km: number;
  rail: number;
  /** 糖鐵客運營業線 */
  sugar: number;
  hsr: number;
  /** 捷運與輕軌 */
  metro: number;
  road: number;
}

/** 各年底營運中的里程（由圖上線段量得，為約數）。 */
export function yearlyKm(segments: readonly AtlasSegment[]): YearRow[] {
  const lengths = segments.map((s) => lengthKm(s.coords));
  return Array.from({ length: LAST_YEAR - FIRST_YEAR + 1 }, (_, i) => {
    const row: YearRow = { year: FIRST_YEAR + i, km: 0, rail: 0, sugar: 0, hsr: 0, metro: 0, road: 0 };
    segments.forEach((s, j) => {
      if (status(s, row.year).status !== 'operating') return;
      row[layerOf(s)] += lengths[j]!;
      if (s.mode !== 'road') row.km += lengths[j]!;
    });
    return row;
  });
}

export interface YearEvent {
  segment: AtlasSegment;
  event: SegmentEvent;
}

export function eventsIn(segments: readonly AtlasSegment[], year: number): YearEvent[] {
  return segments.flatMap((segment) =>
    orderedEvents(segment.events)
      .filter((event) => Number(event.date!.slice(0, 4)) === year)
      .map((event) => ({ segment, event })),
  );
}

export interface View {
  year: number;
  line: string | null;
  seg: string | null;
  /** 不顯示的運具 */
  hide: readonly Layer[];
  /** 疊上的老地圖 id */
  map: string | null;
  /** 老地圖不透明度 0–100 */
  alpha: number;
  /** 比較模式左邊的年份 */
  compare: number | null;
  /** 主題故事 id */
  story: string | null;
  /** 故事的第幾段，從 0 起（網址從 1 起） */
  step: number;
}

/** 故事某一段要套用的畫面狀態。 */
export function stepView(step: StoryStep, segments: readonly AtlasSegment[]) {
  const seg = segments.find((s) => s.id === step.seg);
  return { year: step.year, line: seg?.line_id ?? step.line ?? null, seg: seg?.id ?? null, compare: step.compare ?? null };
}

export const DEFAULT_ALPHA = 70;

export function parseHash(hash: string, segments: readonly AtlasSegment[], stories: readonly Story[] = []): View {
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  const num = (key: string, min: number, max: number) => {
    const raw = Number(q.get(key) || NaN);
    return Number.isFinite(raw) ? Math.min(max, Math.max(min, Math.round(raw))) : null;
  };
  const story = stories.find((s) => s.id === q.get('story'));
  const step = story ? (num('step', 1, story.steps.length) ?? 1) - 1 : 0;
  // 故事網址沒寫的值，用該段的值
  const base = story ? stepView(story.steps[step]!, segments) : null;
  const year = num('year', FIRST_YEAR, LAST_YEAR) ?? base?.year ?? LAST_YEAR;
  const rest = {
    map: OLD_MAPS.find((m) => m.id === q.get('map'))?.id ?? null,
    alpha: num('alpha', 0, 100) ?? DEFAULT_ALPHA,
    compare: q.has('compare') ? num('compare', FIRST_YEAR, LAST_YEAR) : (base?.compare ?? null),
    story: story?.id ?? null,
    step,
  };
  const off = (q.get('hide') ?? '').split(',');
  const hide = LAYERS.map((l) => l.id).filter((id) => off.includes(id));
  const seg = segments.find((s) => s.id === q.get('seg'));
  if (seg) return { year, line: seg.line_id, seg: seg.id, hide, ...rest };
  const line = LINES.find((l) => l.id === q.get('line'))?.id;
  if (line) return { year, line, seg: null, hide, ...rest };
  return { year, line: base?.line ?? null, seg: base?.seg ?? null, hide, ...rest };
}

export function formatHash(view: View): string {
  const q = new URLSearchParams({ year: String(view.year) });
  if (view.story) q.set('story', view.story);
  if (view.story && view.step) q.set('step', String(view.step + 1));
  if (view.line) q.set('line', view.line);
  if (view.seg) q.set('seg', view.seg);
  if (view.hide.length) q.set('hide', view.hide.join(','));
  if (view.map) q.set('map', view.map);
  if (view.map && view.alpha !== DEFAULT_ALPHA) q.set('alpha', String(view.alpha));
  if (view.compare !== null) q.set('compare', String(view.compare));
  else if (view.story) q.set('compare', 'off'); // 否則重新整理會套回該段的比較
  return `#${q}`;
}

export interface SearchHit {
  kind: 'line' | 'story' | 'seg';
  id: string;
  label: string;
}

const fold = (text: string) => text.replace(/臺/g, '台').trim().toLowerCase();

/** 路線、故事、路段（含歷年名稱）；故事排在路段前，才不會被大量路段擠掉。 */
export function search(query: string, segments: readonly AtlasSegment[], stories: readonly Story[]): SearchHit[] {
  const q = fold(query);
  if (!q) return [];
  const has = (text: string) => fold(text).includes(q);
  return [
    ...LINES.filter((l) => has(l.name)).map((l): SearchHit => ({ kind: 'line', id: l.id, label: l.name })),
    ...stories.filter((s) => has(s.title)).map((s): SearchHit => ({ kind: 'story', id: s.id, label: s.title })),
    ...segments
      .filter((s) => has(segmentLabel(s.id)) || s.names.some((n) => has(n.name)))
      .map((s): SearchHit => ({ kind: 'seg', id: s.id, label: segmentLabel(s.id) })),
  ];
}
