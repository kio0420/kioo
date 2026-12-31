// 不碰畫面的計算與文字。狀態一律由 status() 決定。
import { MODES, type AtlasSegment, type Mode, type Point } from './data';
import { orderedEvents, status, type EventType, type Precision, type SegmentEvent, type Status } from './status';

export const FIRST_YEAR = 1887;
// 資料收錄到 2026 年底；延長時要先補當年的事件。
export const LAST_YEAR = 2026;

export const MODE_LABEL: Record<Mode, string> = { rail: '鐵路', hsr: '高鐵', metro: '捷運與輕軌' };

/** 同一運具內：主要幹線在前，支線在後，大致由北到南。 */
export const LINES: readonly { id: string; name: string; mode: Mode }[] = (
  [
    ['rail', {
      'trunk-qing': '清代鐵路', trunk: '縱貫線', coast: '海線', chengzhui: '成追線', yilan: '宜蘭線', northlink: '北迴線', taitung: '臺東線',
      southlink: '南迴線', pingtung: '屏東線', tamsui: '淡水線', xinbeitou: '新北投支線（臺鐵）', xindian: '新店線（臺鐵）', zhonghe: '中和線', linkou: '林口線',
      pingxi: '平溪線', shenao: '深澳線', neiwan: '內灣線', liujia: '六家線', dongshi: '東勢線', shengang: '神岡線',
      'taichung-port': '臺中港線', jiji: '集集線', shalun: '沙崙線', donggang: '東港線', 'keelung-harbor': '基隆臨港線', 'kaohsiung-harbor': '高雄臨港線', 'hualien-harbor': '花蓮臨港線', 'taitung-coast': '臺東海岸線',
    }],
    ['hsr', { hsr: '台灣高鐵' }],
    ['metro', {
      wenhu: '文湖線', tamsuixinyi: '淡水信義線', xinbeitoumrt: '新北投支線', songshanxindian: '松山新店線', xiaobitan: '小碧潭支線',
      zhonghexinlu: '中和新蘆線', bannan: '板南線', circular: '環狀線', wanda: '萬大中和樹林線', xidong: '汐止東湖線', sanying: '三鶯線',
      danhai: '淡海輕軌', ankeng: '安坑輕軌', 'taoyuan-airport': '桃園機場捷運', 'taoyuan-green': '桃園捷運綠線', 'taichung-green': '臺中捷運綠線',
      'taichung-blue': '臺中捷運藍線', 'kaohsiung-red': '高雄捷運紅線', 'kaohsiung-orange': '高雄捷運橘線', 'kaohsiung-lrt': '高雄環狀輕軌',
    }],
  ] as [Mode, Record<string, string>][]
).flatMap(([mode, names]) => Object.entries(names).map(([id, name]) => ({ id, name, mode })));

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

const PLACE: Record<string, string> = {
  keelung: '基隆', badu: '八堵', shuifanjiao: '水返腳（汐止）', xizhi: '汐止', xikou: '錫口（松山）', dadaocheng: '大稻埕', daleikeng: '打類坑（迴龍）', taipei: '臺北', taoyuan: '桃園', zhongli: '中壢', puxin: '埔心', yangmei: '楊梅', zhubei: '竹北', yingge: '鶯歌',
  hsinchu: '新竹', xiangshan: '香山', zhonggang: '中港（竹南）', miaoli: '苗栗', sanchahe: '三叉河（三義）', sanyi: '三義', huludun: '葫蘆墩（豐原）', fengyuan: '豐原', changhua: '彰化', douliu: '斗六', chiayi: '嘉義', shinei: '新營', tainan: '臺南', takao: '打狗（高雄）', zhunan: '竹南', qingshui: '清水', zhuifen: '追分', chenggong: '成功',
  zhudong: '竹東', hexing: '合興', neiwan: '內灣', zhuzhong: '竹中', liujia: '六家', ershui: '二水', zhuoshui: '濁水', jiji: '集集', checheng: '車埕', dongshi: '東勢', tanzi: '潭子', shengang: '神岡', zhongzhou: '中洲', shalun: '沙崙', jianan: '甲南', taichungport: '臺中港',
  tamsui: '淡水', xinbeitou: '新北投', beitou: '北投', wanhua: '萬華', gongguan: '公館', xindian: '新店', banqiao: '板橋', zhonghe: '中和', linkou: '林口',
  ruifang: '瑞芳', houtong: '猴硐', sandiaoling: '三貂嶺', mudan: '牡丹', shuangxi: '雙溪', fulong: '福隆', shicheng: '石城', dali: '大里', toucheng: '頭城', jiaoxi: '礁溪', yilan: '宜蘭', suao: '蘇澳', jingtong: '菁桐', haikeguan: '海科館', badouzi: '八斗子', shenao: '深澳', haibin: '海濱', liandong: '濂洞',
  suaoxin: '蘇澳新', wuta: '武塔', hanben: '漢本', heping: '和平', xincheng: '新城', beipu: '北埔', hualien: '花蓮', nanbin: '南濱', hualiengang: '花蓮港',
  tianpu: '田浦', shoufeng: '壽豐', nanping: '南平', fenglin: '鳳林', wanrong: '萬榮', guangfu: '光復', ruisui: '瑞穗', sanmin: '三民', yuli: '玉里', dongli: '東里', chishang: '池上', guanshan: '關山', ruihe: '瑞和', shanli: '山里', taitung: '臺東', taitungold: '臺東舊站', taitungcoast: '臺東海岸',
  xi4: '西4碼頭', xiandong: '仙洞', niuchougang: '牛稠港', waigang: '基隆外港', qianzhenyard: '前鎮車場', kaohsiunggang: '高雄港', qianzhen: '前鎮', chenggongroad: '成功路口', container3: '第三貨櫃中心',
  kaohsiung: '高雄', fengshan: '鳳山', jiuqutang: '九曲堂', pingtung: '屏東', chaozhou: '潮州', nanzhou: '南州', zhenan: '鎮安', linbian: '林邊', fangliao: '枋寮', donggang: '東港', taimali: '太麻里', zhiben: '知本',
  nangang: '南港', zuoying: '左營', zhongshanjuniorhighschool: '中山國中', taipeizoo: '動物園', taipeinangangexhibitioncenter: '南港展覽館', zhongshan: '中山', taipeimainstation: '台北車站', chiangkaishekmemorialhall: '中正紀念堂', guangcifengtiantemple: '廣慈／奉天宮', guting: '古亭', ximen: '西門', songshan: '松山', qizhang: '七張', xiaobitan: '小碧潭', nanshijiao: '南勢角', luzhou: '蘆洲', zhongxiaoxinsheng: '忠孝新生', daqiaotou: '大橋頭', fujenuniversity: '輔大', huilong: '迴龍', longshantemple: '龍山寺', taipeicityhall: '市政府', xinpu: '新埔', kunyang: '昆陽', yongning: '永寧', dingpu: '頂埔', newtaipeiindustrialpark: '新北產業園區', dapinglin: '大坪林', jiannanroad: '劍南路', juguang: '莒光', donghu: '東湖', kanding: '崁頂', hongshulin: '紅樹林', tamsuifishermanswharf: '淡水漁人碼頭', binhaishalun: '濱海沙崙', shuangcheng: '雙城', shisizhang: '十四張', yingtaofude: '鶯桃福德',
  taipeimain: '台北車站', huanbei: '環北', laojieriver: '老街溪', jiandexingfeng: '八德（建德路）', kengkou: '坑口', beitunmain: '北屯總站', hsrtaichung: '高鐵臺中站', xinjianguomarket: '新建國市場', ciaotoustation: '橋頭火車站', siaogang: '小港', sizihwan: '西子灣', daliao: '大寮', gangshansouth: '岡山高醫（南岡山）', gangshan: '岡山車站', southluzhu: '路竹', linyuanindustrialpark: '林園',
  lizihnei: '籬仔內', kaisyuanjhonghua: '凱旋中華', exhibitioncenter: '高雄展覽館', dayipier2: '駁二大義', hamasen: '哈瑪星', gushandistrictoffice: '鼓山區公所', tramuseumoffinearts: '臺鐵美術館', heartofloveriver: '愛河之心', kaisyuanpark: '凱旋公園',
};

const VARIANT: Record<string, string> = { ng: '（窄軌）', old: '（舊線）', old2: '（第二代舊線）' };

export function segmentLabel(id: string): string {
  const parts = id.split('-');
  const name = (p: string) => (p === 'xiangshan' && parts[0] === 'metro' ? '象山' : (PLACE[p] ?? p)); // 香山與象山拼音相同
  return parts.slice(-2).map(name).join('—') + (VARIANT[parts.at(-3) ?? ''] ?? '');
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
}

/** 各年底營運中的里程（由圖上線段量得，為約數）。 */
export function yearlyKm(segments: readonly AtlasSegment[]): YearRow[] {
  const lengths = segments.map((s) => lengthKm(s.coords));
  return Array.from({ length: LAST_YEAR - FIRST_YEAR + 1 }, (_, i) => {
    const year = FIRST_YEAR + i;
    return { year, km: segments.reduce((sum, s, j) => sum + (status(s, year).status === 'operating' ? lengths[j]! : 0), 0) };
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
  modes: readonly Mode[];
  line: string | null;
  seg: string | null;
}

export function parseHash(hash: string, segments: readonly AtlasSegment[]): View {
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  const raw = Number(q.get('year') || NaN);
  const year = Number.isFinite(raw) ? Math.min(LAST_YEAR, Math.max(FIRST_YEAR, Math.round(raw))) : LAST_YEAR;
  const seg = segments.find((s) => s.id === q.get('seg'));
  const line = LINES.find((l) => l.id === (seg?.line_id ?? q.get('line')));
  const asked = q.get('modes')?.split(',');
  // 網址指定的路線一定要看得到
  const modes = MODES.filter((m) => !asked || asked.includes(m) || m === line?.mode);
  return { year, modes: modes.length ? modes : MODES, line: line?.id ?? null, seg: seg?.id ?? null };
}

export function formatHash(view: View): string {
  const q = new URLSearchParams({ year: String(view.year) });
  if (view.modes.length < MODES.length) q.set('modes', view.modes.join(','));
  if (view.line) q.set('line', view.line);
  if (view.seg) q.set('seg', view.seg);
  return `#${q}`;
}
