// 不碰畫面的計算與文字。狀態一律由 status() 決定。
import type { AtlasSegment, Point } from './data';
import { orderedEvents, status, type EventType, type Precision, type SegmentEvent, type Status } from './status';

export const FIRST_YEAR = 1887;
// 資料查到 2026-12-28。跨年後要重查新通車路線，再改這個年份。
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
];
export const LINES = LINE_GROUPS.flatMap((g) => g.lines);

export const STATUS_LABEL: Record<Status, string> = {
  not_yet: '尚未興建',
  planned: '規劃中',
  under_construction: '施工中',
  operating: '營運中',
  suspended: '停駛',
  gone: '已消失',
  cancelled: '未興建',
};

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

/** 停駛後再通車寫「恢復行駛」。 */
export function eventLabel(segment: AtlasSegment, event: SegmentEvent): string {
  const before = event.date === null ? [] : orderedEvents(segment.events);
  const resumed = event.type === 'opened' && before.slice(0, before.indexOf(event)).some((e) => e.type === 'suspended');
  return resumed ? '恢復行駛' : EVENT_LABEL[event.type];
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
};

// 同起訖的新舊線位，用 id 的最後一節或整個 id 區分
const VARIANT: Record<string, string> = {
  'trunk-north-taipei-taoyuan': '舊線', 'trunk-north-yangmei-hsinchu': '舊線',
  old: '舊線', 1067: '1067 公釐軌距', 1997: '1997 年新線', 2013: '2013 年改線', ziqiang: '自強隧道',
};

export function segmentLabel(id: string): string {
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

export interface YearRow {
  year: number;
  km: number;
  rail: number;
  hsr: number;
  /** 捷運與輕軌 */
  metro: number;
}

/** 各年底營運中的里程（由圖上線段量得，為約數）。 */
export function yearlyKm(segments: readonly AtlasSegment[]): YearRow[] {
  const lengths = segments.map((s) => lengthKm(s.coords));
  return Array.from({ length: LAST_YEAR - FIRST_YEAR + 1 }, (_, i) => {
    const row: YearRow = { year: FIRST_YEAR + i, km: 0, rail: 0, hsr: 0, metro: 0 };
    segments.forEach((s, j) => {
      if (status(s, row.year).status !== 'operating') return;
      row[s.mode === 'light_rail' ? 'metro' : s.mode] += lengths[j]!;
      row.km += lengths[j]!;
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
}

export function parseHash(hash: string, segments: readonly AtlasSegment[]): View {
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  const raw = Number(q.get('year') || NaN);
  const year = Number.isFinite(raw) ? Math.min(LAST_YEAR, Math.max(FIRST_YEAR, Math.round(raw))) : LAST_YEAR;
  const seg = segments.find((s) => s.id === q.get('seg'));
  if (seg) return { year, line: seg.line_id, seg: seg.id };
  const line = LINES.find((l) => l.id === q.get('line'));
  return { year, line: line?.id ?? null, seg: null };
}

export function formatHash(view: View): string {
  const q = new URLSearchParams({ year: String(view.year) });
  if (view.line) q.set('line', view.line);
  if (view.seg) q.set('seg', view.seg);
  return `#${q}`;
}
