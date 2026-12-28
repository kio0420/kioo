// 所有插圖都是這裡寫死的 SVG，不含使用者資料，所以可以用 innerHTML 產生。
import { toneOf } from '../engine';
import type { DlcId, GameState, GroupId, MinisterId, PartyId, Policy, StatId, Tone } from '../engine';

function svg(width: number, height: number, body: string, cls: string, label?: string): SVGSVGElement {
  const box = document.createElement('div');
  const name = label ? 'role="img"' : 'aria-hidden="true"';
  box.innerHTML = `<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid slice" class="${cls}" ${name}>${body}</svg>`;
  const el = box.firstElementChild as SVGSVGElement;
  if (label) el.setAttribute('aria-label', label);
  return el;
}

// ---- 人物 ----

type Hair = 'short' | 'bob' | 'updo' | 'bald' | 'swept';
interface Look { bg: string; skin: string; shade: string; hair: string; style: Hair; body: string; over?: string }

const HAIR_BACK: Partial<Record<Hair, string>> = {
  bob: 'M27 64C22 26 34 17 50 17s28 9 23 47c-8 5-38 5-46 0Z',
  updo: 'M50 5a11 11 0 1 0 .1 0ZM29 50C27 26 36 18 50 18s23 8 21 32Z',
};
const HAIR_FRONT: Record<Hair, string> = {
  short: 'M31 44c-3-19 7-26 19-26s22 7 19 26c-2-8-5-12-9-13-9 3-18 2-23-1-3 3-5 8-6 14Z',
  bob: 'M31 44c0-16 8-23 19-23s19 7 19 23c-5-4-9-8-11-12-7 5-17 8-27 12Z',
  updo: 'M31 42c0-15 8-21 19-21s19 6 19 21c-4-8-10-12-19-12s-15 4-19 12Z',
  bald: 'M31 50c-4-8-3-17 2-22 0 8 0 14 1 22ZM69 50c4-8 3-17-2-22 0 8 0 14-1 22Z',
  swept: 'M31 43c-5-17 6-27 20-26 13 0 21 9 18 26-1-7-3-10-6-12-8-1-19 0-25-4-4 4-6 9-7 16Z',
};
const FACES: Record<Tone, string> = {
  support: '<path d="M39 46q3.5-4 7 0M54 46q3.5-4 7 0"/><path d="M41 55q9 9 18 0Z" fill="#fff"/>',
  wait: '<path d="M43 45v2M57 45v2" stroke-width="4"/><path d="M39 39h7M54 39h7M44 57h12"/>',
  unhappy: '<path d="M43 46v2M57 46v2" stroke-width="4"/><path d="M39 42l7-3M61 42l-7-3M43 59q7-6 14 0"/>',
  angry: '<path d="M43 46v2M57 46v2" stroke-width="4"/><path d="M38 38l9 4M62 38l-9 4M42 60q8-8 16 0Z" fill="#7a1f1a"/>',
};

function person(look: Look, tone: Tone): string {
  const back = HAIR_BACK[look.style];
  return `<rect width="100" height="100" fill="${look.bg}"/><circle cx="50" cy="46" r="38" fill="#fff" opacity=".1"/>
${back ? `<path d="${back}" fill="${look.hair}"/>` : ''}
<path d="M43 58h14v18H43Z" fill="${look.shade}"/>${look.body}
<ellipse cx="31" cy="47" rx="4" ry="5" fill="${look.shade}"/><ellipse cx="69" cy="47" rx="4" ry="5" fill="${look.shade}"/>
<path d="M32 40c0-13 7-19 18-19s18 6 18 19c0 16-7 26-18 26S32 56 32 40Z" fill="${look.skin}"/>
<path d="M50 48l-2 5h4" fill="none" stroke="${look.shade}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
<g fill="none" stroke="#2a1c18" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${FACES[tone]}</g>
<path d="${HAIR_FRONT[look.style]}" fill="${look.hair}"/>${look.over ?? ''}`;
}

const torso = (fill: string) => `<path d="M12 100c0-20 14-27 31-29l7 6 7-6c17 2 31 9 31 29Z" fill="${fill}"/>`;
const suit = (fill: string, tie: string) => `${torso(fill)}<path d="M41 71l9 23 9-23-9 5Z" fill="#fff"/><path d="M47 78h6l2 16-5 6-5-6Z" fill="${tie}"/><path d="M41 71l-6 8 15 21M59 71l6 8-15 21" fill="none" stroke="#000" stroke-opacity=".3" stroke-width="2"/>`;
const GLASSES = '<g fill="none" stroke="#1c2433" stroke-width="2"><circle cx="42" cy="47" r="6.5"/><circle cx="58" cy="47" r="6.5"/><path d="M48.5 46h3"/></g>';

const GROUP_LOOKS: Record<GroupId, Look> = {
  labor: {
    bg: '#3d5f8f', skin: '#d99a6c', shade: '#b97a4e', hair: '#2b1d17', style: 'short',
    body: `${torso('#2f4a75')}<path d="M24 77l14-5v28H22ZM76 77l-14-5v28h16Z" fill="#f08a24"/><path d="M23 88h15M62 88h15" stroke="#ffe9a8" stroke-width="4"/>`,
    over: '<path d="M29 34c0-14 9-21 21-21s21 7 21 21Z" fill="#f6c431"/><path d="M45 13h10v17H45Z" fill="#e0a91c"/><path d="M24 33h52v5H24Z" fill="#ffd95a"/>',
  },
  middle: {
    bg: '#2f7a78', skin: '#f0c09a', shade: '#d39a72', hair: '#3a2a22', style: 'swept', body: suit('#33415e', '#3f8fc4'), over: GLASSES,
  },
  youth: {
    bg: '#6a4fa3', skin: '#f4c7a3', shade: '#d8a07a', hair: '#1f1a2b', style: 'bob',
    body: `${torso('#3cb59a')}<path d="M36 73q14 14 28 0" fill="none" stroke="#2a8b76" stroke-width="5"/><path d="M27 78l4 22M73 78l-4 22" stroke="#e8663d" stroke-width="6"/>`,
    over: '<path d="M27 47C25 8 75 8 73 47" fill="none" stroke="#f2f4f8" stroke-width="4"/><rect x="23" y="41" width="9" height="15" rx="4" fill="#e8663d"/><rect x="68" y="41" width="9" height="15" rx="4" fill="#e8663d"/>',
  },
  rural: {
    bg: '#5f8a45', skin: '#c98d62', shade: '#a86f47', hair: '#d9d5cc', style: 'bald',
    body: `${torso('#e9e2cf')}<path d="M31 74l-3 26M69 74l3 26" stroke="#4a6fa0" stroke-width="9"/><path d="M37 71q13 14 26 0l3 7q-16 14-32 0Z" fill="#d9573f"/>`,
    over: '<path d="M50 7L88 35q-38 8-76 0Z" fill="#e3bd6a"/><path d="M50 7l-12 30M50 7l12 30M50 7v31" stroke="#b98f3e" stroke-width="1.5"/>',
  },
  public: {
    bg: '#8a6a3a', skin: '#e3ab80', shade: '#c0845a', hair: '#241b18', style: 'short',
    body: `${suit('#2c4a3d', '#18261f')}<path d="M16 82l16-6M84 82l-16-6" stroke="#e8c063" stroke-width="5"/><path d="M69 86l2 4 4 .5-3 3 1 4-4-2-4 2 1-4-3-3 4-.5Z" fill="#e8c063"/>`,
    over: '<path d="M27 25q23-18 46 0l-4 10H31Z" fill="#2c4a3d"/><path d="M30 33h40v5H30Z" fill="#18261f"/><path d="M31 38q19 8 38 0Z" fill="#0f1814"/><circle cx="50" cy="26" r="5" fill="#e8c063"/>',
  },
  business: {
    bg: '#9c4358', skin: '#f3c9a8', shade: '#d5a07c', hair: '#6b3a2a', style: 'updo',
    body: `${torso('#1d2236')}<path d="M40 71l10 18 10-18-10 5Z" fill="#f3e9dc"/><path d="M40 71l-5 9 15 20 15-20-5-9" fill="none" stroke="#e8c063" stroke-width="1.5"/><path d="M41 68q9 9 18 0" fill="none" stroke="#fff" stroke-width="3" stroke-dasharray="0 4.2" stroke-linecap="round"/>`,
    over: '<circle cx="31" cy="54" r="2.5" fill="#e8c063"/><circle cx="69" cy="54" r="2.5" fill="#e8c063"/>',
  },
  military: {
    bg: '#4f6440', skin: '#cf9468', shade: '#ab724a', hair: '#1d1714', style: 'short',
    body: `${torso('#556b3a')}<path d="M30 80l6 20M70 80l-6 20" stroke="#3e5029" stroke-width="5"/><path d="M60 82h12v4H60ZM60 88h12v4H60Z" fill="#e0b64d"/>`,
    over: '<path d="M26 34q24-22 48 0v6H26Z" fill="#556b3a"/><path d="M24 38h52v5H24Z" fill="#3e5029"/><circle cx="50" cy="27" r="4" fill="#e0b64d"/>',
  },
  civil: { bg: '#4b6b8f', skin: '#f0c19c', shade: '#cf9a73', hair: '#3a2a22', style: 'bob', body: suit('#2e3f57', '#9ec3e6'), over: GLASSES },
  elderly: {
    bg: '#8a6f9c', skin: '#e9b892', shade: '#c9936b', hair: '#e3e0da', style: 'swept',
    body: `${torso('#a3584c')}<path d="M44 72v28M56 72v28" stroke="#e8d7c0" stroke-width="3"/><circle cx="50" cy="82" r="2" fill="#e8d7c0"/><circle cx="50" cy="92" r="2" fill="#e8d7c0"/>`,
    over: GLASSES,
  },
  migrant: {
    bg: '#c0703a', skin: '#b97b52', shade: '#9a6038', hair: '#1a1412', style: 'updo',
    body: `${torso('#2f7f8c')}<path d="M30 76q20 14 40 0v8q-20 14-40 0Z" fill="#f2c14e"/>`,
    over: '<path d="M30 30q20-16 40 0" fill="none" stroke="#f2c14e" stroke-width="4"/>',
  },
  indigenous: {
    bg: '#2f6f5e', skin: '#c08458', shade: '#9e6a42', hair: '#16110f', style: 'bob',
    body: `${torso('#1b2a3a')}<path d="M22 84h56M22 92h56" stroke="#d9473b" stroke-width="4"/><path d="M26 88l6-4 6 4 6-4 6 4 6-4 6 4 6-4 6 4" fill="none" stroke="#f2d36b" stroke-width="2"/>`,
    over: '<path d="M30 28h40" stroke="#d9473b" stroke-width="5"/><path d="M34 28l4-4 4 4 4-4 4 4 4-4 4 4 4-4 4 4" fill="none" stroke="#f2d36b" stroke-width="2"/>',
  },
  faith: {
    bg: '#6d5b8f', skin: '#efc4a0', shade: '#d09d78', hair: '#2a2220', style: 'bald',
    body: `${torso('#c9a24a')}<path d="M36 72l14 28 14-28" fill="#8e3a3a"/><circle cx="50" cy="86" r="3" fill="#fff3d6"/>`,
    over: '<circle cx="50" cy="30" r="22" fill="none" stroke="#ffe7a3" stroke-width="2" opacity=".6"/>',
  },
  smallbiz: {
    bg: '#9c6a3a', skin: '#f0c09a', shade: '#d39a72', hair: '#4a3022', style: 'short',
    body: `${torso('#efe6d2')}<path d="M34 76h32v24H34Z" fill="#c9463d"/><path d="M38 76l-4-6M62 76l4-6" stroke="#c9463d" stroke-width="3"/><path d="M42 86h16" stroke="#fff" stroke-width="2"/>`,
  },
  tech: {
    bg: '#2b3a67', skin: '#f3c8a6', shade: '#d6a07c', hair: '#2b2438', style: 'swept',
    body: `${torso('#3d4a5c')}<path d="M36 72q14 10 28 0" fill="none" stroke="#2b3442" stroke-width="5"/><rect x="30" y="86" width="40" height="14" rx="2" fill="#c9d1df"/><circle cx="50" cy="93" r="2.5" fill="#6fb3ff"/>`,
    over: GLASSES,
  },
  medical: {
    bg: '#3d8f9c', skin: '#f2c6a2', shade: '#d49f79', hair: '#2a1b1a', style: 'updo',
    body: `${torso('#e9f4f6')}<path d="M40 70q-6 16 4 22M60 70q6 16-4 22" fill="none" stroke="#33414f" stroke-width="2.5"/><circle cx="44" cy="93" r="3" fill="#33414f"/><path d="M60 84h8v-4h4v4h4v4h-4v4h-4v-4h-8Z" fill="#d8483a" transform="translate(-4 0)"/>`,
  },
  fisher: {
    bg: '#2d6f9a', skin: '#c98d62', shade: '#a86f47', hair: '#3a2a22', style: 'short',
    body: `${torso('#f2b632')}<path d="M40 72v28M60 72v28" stroke="#c98d1c" stroke-width="4"/>`,
    over: '<path d="M22 38q28-30 56 0l-6 2q-22-18-44 0Z" fill="#f2b632"/><path d="M28 38h44" stroke="#c98d1c" stroke-width="3"/>',
  },
};

const MINISTER_LOOKS: Record<MinisterId, Look> = {
  finance: { bg: '#2b5a86', skin: '#edbd96', shade: '#cf9870', hair: '#8f949c', style: 'swept', body: suit('#27324a', '#c8a03c'), over: GLASSES },
  interior: { bg: '#7a4a78', skin: '#f3c8a6', shade: '#d6a07c', hair: '#2a1b1a', style: 'bob', body: suit('#5a2f55', '#e4c7d9') },
  defense: { bg: '#4f6440', skin: '#cf9468', shade: '#ab724a', hair: '#1d1714', style: 'short', body: `${suit('#4a5434', '#23291a')}<path d="M64 84h12v4H64ZM64 90h12v4H64Z" fill="#e0b64d"/>` },
  welfare: { bg: '#b0683a', skin: '#f0c19c', shade: '#cf9a73', hair: '#5a3524', style: 'updo', body: suit('#8c3f34', '#f0d9b0') },
  education: { bg: '#3f7d6a', skin: '#e4ae84', shade: '#c18760', hair: '#4a4038', style: 'bald', body: suit('#6b5236', '#2f6f5d'), over: GLASSES },
  justice: { bg: '#4a4a63', skin: '#f2c6a2', shade: '#d49f79', hair: '#17151c', style: 'short', body: `${torso('#15161f')}<path d="M43 71h14l3 24-10-6-10 6Z" fill="#fff"/>` },
};

const LEADER_LOOKS: Record<PartyId, Look> = {
  ruling: { bg: '#3c6cc0', skin: '#efbf98', shade: '#cf9a72', hair: '#2a2220', style: 'swept', body: suit('#1f2d4d', '#5b8def') },
  ally: { bg: '#2f927c', skin: '#f3c8a6', shade: '#d6a07c', hair: '#3d261c', style: 'bob', body: suit('#1f4c44', '#8fe0cb') },
  opposition: { bg: '#c07f25', skin: '#dda276', shade: '#ba7d52', hair: '#a7a39b', style: 'short', body: suit('#43321f', '#f0b24a') },
  minor: { bg: '#6d778c', skin: '#eab88f', shade: '#c9936b', hair: '#1d1a20', style: 'updo', body: suit('#343b4a', '#dfe4ee') },
};

export const groupPortrait = (group: GroupId, support: number) => svg(100, 100, person(GROUP_LOOKS[group], toneOf(support)), 'portrait');
const HAIRS: Hair[] = ['short', 'bob', 'updo', 'bald', 'swept'];
const HAIR_COLORS = ['#1f1a1c', '#3a2a22', '#5a3524', '#8f949c', '#c9c5bd', '#2b2438'];
const SKINS = [['#f3c8a6', '#d6a07c'], ['#e4ae84', '#c18760'], ['#cf9468', '#ab724a'], ['#edbd96', '#cf9870']];
/** 部長的服裝看職位，長相由 face 決定；省略 face 時用職位的預設長相。 */
export function ministerPortrait(id: MinisterId, face?: number): SVGSVGElement {
  const base = MINISTER_LOOKS[id];
  if (face === undefined) return svg(100, 100, person(base, 'wait'), 'portrait');
  const [skin, shade] = SKINS[face % SKINS.length];
  const look = { ...base, skin, shade, style: HAIRS[Math.floor(face / 4) % 5], hair: HAIR_COLORS[Math.floor(face / 20) % 6], over: Math.floor(face / 120) % 3 === 0 ? GLASSES : '' };
  return svg(100, 100, person(look, 'wait'), 'portrait');
}
export const leaderPortrait = (id: PartyId, happy: boolean) => svg(100, 100, person(LEADER_LOOKS[id], happy ? 'support' : 'wait'), 'portrait');
/** 給政治座標圖用：畫在另一張 SVG 裡的人物，左上角在原點、邊長 100。 */
export const groupFigure = (group: GroupId) => person(GROUP_LOOKS[group], 'wait');

// ---- 國家場景 ----

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/**
 * 封面圖層：開局第四步每勾選一個 DLC，首都全景就多一樣東西。動態都是 CSS 動畫（style.css 的 .cover-*），
 * 系統設定減少動畫時全部停住。內容是寫死的 SVG。
 */
const COVER: Record<DlcId, string> = {
  // 1 外交強化：國會前一排各國國旗，隨風飄
  diplomacy: ['#d9473b', '#3c6cc0', '#f2c14e', '#2f927c', '#f4f1ea', '#8e3a9a'].map((c, i) => {
    const x = 128 + i * 27;
    return `<path d="M${x} 158v-30" stroke="#d9d2c0" stroke-width="1.6"/><path class="cover-flag" style="animation-delay:-${i * 0.3}s;transform-origin:${x}px 129px" d="M${x} 129h13v8h-13Z" fill="${c}"/>`;
  }).join(''),
  // 2 對外戰爭：遠方天空的探照燈光束，慢慢左右掃
  war: '<g class="cover-beam" style="transform-origin:40px 160px"><path d="M37 160L10 0h40Z" fill="#fff6cf" opacity=".16"/></g><g class="cover-beam" style="transform-origin:352px 160px;animation-delay:-3s"><path d="M349 160L330 0h44Z" fill="#fff6cf" opacity=".14"/></g>',
  // 3 軍備擴張：天上飛過的戰機編隊，每幾秒飛過一次
  arms: `<g class="cover-jets">${[[0, 0], [-18, -8], [-18, 8]].map(([dx, dy]) => `<path transform="translate(${dx} ${36 + dy})" d="M0 0l-12-3-3-6h-3l2 7-9 1-3-3h-2l1 4-1 4h2l3-3 9 1-2 7h3l3-6 12-3Z" fill="#c9d1df"/>`).join('')}</g>`,
  // 4 國內文化設計工程：煙火與紀念碑，間歇綻放
  culture: `<path d="M84 160l4-56 4 56Z" fill="#e6dabf"/><path d="M82 160h12v-4H82Z" fill="#cbbd9d"/>${[[110, 40, '#ff8fb1', 0], [292, 30, '#9fe3ff', 1.3], [250, 62, '#ffe27a', 2.4]].map(([x, y, c, d]) =>
    `<g class="cover-firework" style="animation-delay:${d}s;transform-origin:${x}px ${y}px">${range(10).map((k) => { const a = (k / 10) * Math.PI * 2; return `<path d="M${x} ${y}l${(Math.cos(a) * 16).toFixed(1)} ${(Math.sin(a) * 16).toFixed(1)}" stroke="${c}" stroke-width="2" stroke-linecap="round"/>`; }).join('')}</g>`).join('')}`,
  // 5 政黨對決：大樓頂的競選看板，輪流換政黨顏色
  rivalry: '<path d="M281 56v6M299 56v6" stroke="#9aa3b8" stroke-width="2"/><rect class="cover-board" x="271" y="37" width="38" height="20" rx="2"/><path d="M277 47h26" stroke="#fff" stroke-width="3" opacity=".8"/>',
  // 6 情報及調查局：屋頂雷達與天線，雷達轉動、天線閃燈
  intel: '<path d="M82 54v-22M82 32l-6 10M82 32l6 10" stroke="#9aa3b8" stroke-width="2"/><circle class="cover-blink" cx="82" cy="30" r="2.6" fill="#ff5647"/><path d="M28 70v-6h4v6Z" fill="#9aa3b8"/><g class="cover-radar" style="transform-origin:30px 62px"><path d="M18 62q12-14 24 0Z" fill="#cbd3e6"/><path d="M30 62v-8" stroke="#cbd3e6" stroke-width="2"/></g>',
  // 7 總統／總理府秘書室：國會前的黑色車隊與一扇亮著的辦公室窗，窗燈偶爾暗一下
  // 8 地方分權：左邊山丘上一面雙色的地方旗，隨風飄
  local: '<path d="M16 160v-36" stroke="#d9d2c0" stroke-width="1.6"/><g class="cover-flag" style="animation-delay:-.8s;transform-origin:16px 125px"><path d="M16 125h16v5H16Z" fill="#e0b13a"/><path d="M16 130h16v5H16Z" fill="#2f7d5b"/><circle cx="21" cy="130" r="1.8" fill="#fff6e2"/></g>',
  office: `${[0, 1, 2].map((i) => `<g transform="translate(${226 + i * 30} 168)"><path d="M0 8v-6l6-6h14l6 6v6Z" fill="#0b0f19"/><circle cx="6" cy="9" r="3" fill="#2a2f3b"/><circle cx="20" cy="9" r="3" fill="#2a2f3b"/></g>`).join('')}<rect class="cover-window" x="335" y="82" width="9" height="10" fill="#fff1b8"/>`,
  // 9 中央銀行與貨幣：大樓牆上的匯率看板，紅綠數字輪流閃，旁邊一枚金幣
  bank: `<rect x="170" y="86" width="46" height="16" rx="2" fill="#10151f" stroke="#9aa3b8" stroke-width="1"/>${[0, 1, 2].map((i) => `<rect class="cover-blink" style="animation-delay:-${i * 0.45}s" x="${174 + i * 13}" y="91" width="10" height="6" rx="1" fill="${i === 1 ? '#ff5647' : '#5fd38d'}"/>`).join('')}<circle cx="226" cy="94" r="6" fill="#e0b13a" stroke="#b8871f" stroke-width="1.4"/><path d="M226 90v8" stroke="#b8871f" stroke-width="1.4"/>`,
  // 10 能源轉型：遠方山上兩座風車，葉片一直轉
  energy: [[356, 98, 0], [376, 106, -1.1]].map(([x, y, d]) => `<path d="M${x - 1} ${y + 32}l1-32 1 32Z" fill="#dfe5ef"/><g class="cover-turbine" style="animation-delay:${d}s;transform-origin:${x}px ${y}px">${[0, 120, 240].map((a) => `<path transform="rotate(${a} ${x} ${y})" d="M${x} ${y}l-1.6-13h3.2Z" fill="#f4f6fa"/>`).join('')}</g><circle cx="${x}" cy="${y}" r="1.6" fill="#9aa3b8"/>`).join(''),
  // 11 人口與移民：廣場上推著嬰兒車的一家人，牽著孩子慢慢走來走去
  census: '<g class="cover-stroll"><circle cx="44" cy="162" r="3.2" fill="#f0c19c"/><path d="M40 178v-9q0-4 4-4t4 4v9Z" fill="#c05a4a"/><path d="M48 168l7 3" stroke="#f0c19c" stroke-width="1.6"/><path d="M55 171h9v5h-9Z" fill="#e8d6b4"/><path d="M55 171q4-6 9 0" fill="#7fb0c9"/><circle cx="57" cy="178" r="1.6" fill="#2a2f3b"/><circle cx="63" cy="178" r="1.6" fill="#2a2f3b"/><circle cx="34" cy="168" r="2.2" fill="#f0c19c"/><path d="M31.5 178v-6q0-2.6 2.5-2.6t2.5 2.6v6Z" fill="#e8c063"/><path d="M36.5 172l3.5-2" stroke="#f0c19c" stroke-width="1.2"/></g>',
  // 12 司法與憲政：右邊一座有柱子的法院，屋頂上的天平慢慢左右擺
  court: `<path d="M310 160v-4h40v4Z" fill="#cbbd9d"/><path d="M308 142l22-11 22 11Z" fill="#e6dabf"/><path d="M310 142h40v2h-40Z" fill="#cbbd9d"/>${[314, 322, 330, 338, 346].map((x) => `<rect x="${x - 1.5}" y="144" width="3" height="12" fill="#efe6cf"/>`).join('')}<path d="M330 131v-9" stroke="#e0b13a" stroke-width="1.4"/><g class="cover-balance" style="transform-origin:330px 122px"><path d="M320 122h20" stroke="#e0b13a" stroke-width="1.4"/><path d="M320 122l-3.5 6h7ZM340 122l-3.5 6h7Z" fill="#e0b13a"/></g>`,
  // 13 內戰與和平進程：一隻白鴿慢慢飛過天空，翅膀上下拍
  rebels: '<g class="cover-dove"><g class="cover-flap" style="transform-origin:0 18px"><path d="M0 18q-4-9-11-10q4 6 3 11Z" fill="#f4f6fa"/></g><path d="M-9 18q6-4 14-1q3 1 6-1l2 1-3 2q-7 4-15 2Z" fill="#ffffff"/><path d="M11 17l3 0-3 1.4Z" fill="#e0b13a"/><path d="M-9 18l-5-2 1 3Z" fill="#e8ecf3"/></g>',
  // 14 發展型國家：左邊一座工廠，兩根煙囪輪流冒出一團團白煙
  develop: `<path d="M96 160v-18l10 6v-6l10 6v-6l10 6v12Z" fill="#8c96aa"/><rect x="100" y="124" width="4" height="20" fill="#a8b0c0"/><rect x="110" y="130" width="4" height="14" fill="#a8b0c0"/>${[[102, 122, 0], [112, 128, 1.4]].map(([x, y, d]) => `<circle class="cover-puff" style="animation-delay:-${d}s;transform-origin:${x}px ${y}px" cx="${x}" cy="${y}" r="3.4" fill="#eef1f6"/>`).join('')}<path d="M99 154h4v3h-4ZM109 154h4v3h-4ZM119 154h4v3h-4Z" fill="#ffd777"/>`,
  // 15 治安與黑金：街上一輛警車，車頂的紅藍警示燈輪流閃
  crime: '<g transform="translate(170 170)"><path d="M0 8v-6l6-6h14l6 6v6Z" fill="#eef1f6"/><path d="M0 4h26v2H0Z" fill="#2f5fb3"/><path d="M8 0l2-4h6l2 4Z" fill="#9fb8e0"/><circle cx="6" cy="9" r="3" fill="#2a2f3b"/><circle cx="20" cy="9" r="3" fill="#2a2f3b"/><rect class="cover-blink" x="9" y="-7" width="4" height="3" fill="#ff4a3d"/><rect class="cover-blink" style="animation-delay:-.7s" x="13" y="-7" width="4" height="3" fill="#3d7bff"/></g>',
};

/** 依勾選的 DLC 疊上封面圖層，順序固定。 */
export const coverLayers = (dlc: readonly DlcId[]) =>
  (Object.keys(COVER) as DlcId[]).filter((id) => dlc.includes(id)).map((id) => `<g class="cover cover-${id}">${COVER[id]}</g>`).join('');

/** 首都全景：天氣反映信任，窗戶燈光反映經濟，群眾與煙霧反映民心和穩定。dlc 是要疊上的 DLC 圖層，畫在最上層，不被大樓和群眾擋住。 */
export function nationScene(state: GameState, label: string, dlc: readonly DlcId[] = []): SVGSVGElement {
  const { trust, economy, stability, liberty } = state.stats;
  const sky = trust >= 55 ? ['#1f4d8f', '#e9a860'] : trust >= 40 ? ['#1c335f', '#7f7fa6'] : ['#141a2c', '#5a3a48'];
  const heights = [62, 88, 50, 104, 74, 58, 0, 0, 0, 0, 66, 96, 54, 112, 80, 60];
  const towers = heights.map((h, i) => {
    if (h === 0) return '';
    const [x, tall] = [i * 26 - 8, h * (0.7 + economy / 160)];
    const windows = range(Math.floor(tall / 13)).flatMap((r) => [0, 1].map((c) => {
      const lit = (i * 7 + r * 5 + c * 3) % 10 < economy / 10;
      return `<rect x="${x + 5 + c * 9}" y="${(158 - tall + 7 + r * 13).toFixed(1)}" width="5" height="7" fill="${lit ? '#ffd777' : '#1a2747'}"/>`;
    }));
    return `<rect x="${x}" y="${(158 - tall).toFixed(1)}" width="24" height="${tall.toFixed(1)}" fill="${i % 2 ? '#24365f' : '#2c4170'}"/>${windows.join('')}`;
  }).join('');
  const weather = trust >= 55
    ? '<circle cx="318" cy="52" r="20" fill="#ffe2a0"/><circle cx="318" cy="52" r="32" fill="#ffe2a0" opacity=".22"/>'
    : `<g fill="${trust >= 40 ? '#8e99b8' : '#3a3f55'}">${[[60, 40], [170, 26], [305, 44]].map(([x, y]) => `<path d="M${x - 40} ${y + 14}a14 14 0 0 1 14-20 22 22 0 0 1 40-4 16 16 0 0 1 24 24Z"/>`).join('')}</g>`;
  const rain = trust < 40 ? `<path d="${range(26).map((i) => `M${i * 16} ${60 + (i * 37) % 60}l-5 14`).join('')}" stroke="#a9b8d8" stroke-width="1.5" opacity=".55"/>` : '';
  const smoke = stability < 40
    ? '<g fill="#2b2430" opacity=".8"><circle cx="52" cy="84" r="16"/><circle cx="66" cy="62" r="20"/><circle cx="50" cy="38" r="24"/></g><path d="M40 118q4-22 13-30 0 12 8 14 2-8 8-10 6 14-2 26Z" fill="#ff7a3d"/>' : '';
  const cameras = liberty < 40 ? '<g fill="#cbd3e6"><path d="M96 158v-46h4v46Z"/><path d="M84 104l22 5-3 10-22-5Z"/><path d="M294 158v-46h4v46Z"/><path d="M286 109l22-5 3 10-22 5Z"/></g><circle cx="86" cy="109" r="3" fill="#ff5647"/><circle cx="306" cy="109" r="3" fill="#ff5647"/>' : '';
  const angry = trust < 40;
  const crowd = range(17).map((i) => {
    const [x, y] = [i * 25 - 2, 196 + ((i * 11) % 9)];
    const sign = i % 3 !== 1 ? '' : angry
      ? `<path d="M${x} ${y}v-34" stroke="#d9c7a4" stroke-width="2.5"/><rect x="${x - 12}" y="${y - 48}" width="24" height="16" fill="#e2503c"/><path d="M${x - 7} ${y - 40}h14" stroke="#fff" stroke-width="3"/>`
      : trust >= 55 ? `<path d="M${x} ${y}v-32" stroke="#d9c7a4" stroke-width="2"/><path d="M${x} ${y - 32}q8-4 18 0v11q-10-4-18 0Z" fill="#e8c063"/>` : '';
    return `${sign}<circle cx="${x}" cy="${y}" r="8" fill="#0d1730"/><path d="M${x - 14} 222q0-20 14-20t14 20Z" fill="#0d1730"/>`;
  }).join('');
  const columns = range(7).map((i) => `<rect x="${147 + i * 15.5}" y="116" width="6" height="34" fill="#f3ead6"/>`).join('');
  return svg(390, 212, `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient></defs>
<rect width="390" height="212" fill="url(#sky)"/>${weather}<path d="M0 130q50-40 105-14t110-20 90 14 85-16v80H0Z" fill="#1b2c55" opacity=".7"/>${towers}${smoke}${cameras}
<path d="M197 42v-28" stroke="#f3ead6" stroke-width="2.5"/><path d="M198 14q11-5 24 0v13q-12-5-24 0Z" fill="#e8c063"/>
<path d="M163 88c0-30 15-44 34-44s34 14 34 44Z" fill="#6fa3a0"/><path d="M197 44c19 0 34 14 34 44h-22c0-24-4-38-12-44Z" fill="#4f827f"/>
<rect x="158" y="86" width="78" height="14" fill="#e6dabf"/><path d="M134 114l63-20 63 20Z" fill="#fff6e2"/><rect x="138" y="112" width="118" height="40" fill="#cbbd9d"/>${columns}
<path d="M130 150h134v5H130ZM122 155h150v6H122Z" fill="#fff6e2"/><path d="M0 160h390v52H0Z" fill="#17264a"/><path d="M172 161h50l44 51H128Z" fill="#2c3f6c"/>${rain}${crowd}${coverLayers(dlc)}`, 'scene', label);
}

// ---- 政策插圖 ----

const ground = (fill: string) => `<path d="M0 98h320v32H0Z" fill="${fill}"/>`;
/** 政策卡的 scene 欄位可以用的插圖；沒指定時用類別的插圖。 */
export const SCENES: Record<string, string> = {
  economy: `<rect width="320" height="130" fill="#1f5a66"/><path d="M0 92l50-14 46 8 50-34 48 12 60-40 66-14" fill="none" stroke="#7fd6c2" stroke-width="4" opacity=".6"/>${ground('#163f49')}<path d="M60 50l50-22 50 22Z" fill="#f4e6c4"/><path d="M66 50h88v8H66ZM60 94h100v8H60Z" fill="#dcc99b"/><path d="M72 58h10v36H72ZM94 58h10v36H94ZM116 58h10v36h-10ZM138 58h10v36h-10Z" fill="#f4e6c4"/><g fill="#e8b93e" stroke="#a87b16" stroke-width="2"><ellipse cx="206" cy="98" rx="20" ry="7"/><ellipse cx="206" cy="89" rx="20" ry="7"/><ellipse cx="206" cy="80" rx="20" ry="7"/><ellipse cx="250" cy="98" rx="20" ry="7"/><ellipse cx="250" cy="89" rx="20" ry="7"/><ellipse cx="250" cy="80" rx="20" ry="7"/><ellipse cx="250" cy="71" rx="20" ry="7"/><ellipse cx="250" cy="62" rx="20" ry="7"/></g>`,
  labor: `<rect width="320" height="130" fill="#c4693a"/><circle cx="240" cy="54" r="26" fill="#ffd08a"/>${ground('#6e3524')}<g fill="#f2dcc2" opacity=".7"><circle cx="84" cy="22" r="10"/><circle cx="98" cy="13" r="13"/><circle cx="118" cy="10" r="9"/></g><path d="M70 98V32h14v66ZM96 98V44h14v54Z" fill="#4a2a2c"/><path d="M56 102V70l32-18v18l32-18v18l32-18v50Z" fill="#7c3d32"/><path d="M68 78h14v12H68ZM98 78h14v12H98ZM128 78h14v12h-14Z" fill="#ffd777"/><g transform="translate(226 82)"><path d="M-6-32H6l2 9 8 4 9-5 8 9-5 8 3 8 9 2V9l-9 2-4 8 5 8-9 8-8-5-8 4-2 9H-6l-2-9-8-4-8 5-9-8 5-8-4-8-9-2V3l9-2 4-8-5-8 8-9 9 5 7-4Z" fill="#f0c55a" transform="scale(.86)"/><circle r="11" fill="#6e3524"/></g>`,
  health: `<rect width="320" height="130" fill="#3a93a3"/>${ground('#23626f')}<path d="M0 60h46l9-22 13 44 11-32 7 10h40" fill="none" stroke="#fff" stroke-width="4" opacity=".6"/><rect x="118" y="26" width="96" height="76" fill="#f5f2ea"/><rect x="96" y="54" width="140" height="48" fill="#e2ddd0"/><path d="M158 34h16v11h11v14h-11v11h-16V59h-11V45h11Z" fill="#d8483a"/><path d="M106 64h12v12h-12ZM126 78h12v12h-12ZM194 78h12v12h-12ZM214 64h12v12h-12Z" fill="#7cc4d2"/><rect x="156" y="82" width="20" height="20" fill="#3a93a3"/><path d="M244 82h32l14 12v14h-46Z" fill="#fff"/><path d="M276 86l10 8h-10Z" fill="#7cc4d2"/><path d="M256 86h6v5h5v6h-5v5h-6v-5h-5v-6h5Z" fill="#d8483a"/><circle cx="256" cy="109" r="6" fill="#1b2540"/><circle cx="281" cy="109" r="6" fill="#1b2540"/>`,
  education: `<rect width="320" height="130" fill="#5a4a94"/>${ground('#3a2f69')}<path d="M66 34l54-18 54 18-54 18Z" fill="#23203f"/><path d="M92 46v20q28 14 56 0V46l-28 9Z" fill="#322d57"/><path d="M168 36v26" stroke="#e8c063" stroke-width="3"/><circle cx="168" cy="66" r="5" fill="#e8c063"/><path d="M160 104V62q34-16 64 2 30-18 66-2v42q-36-14-66 2-30-16-64-2Z" fill="#fbf4e2"/><path d="M224 64v42" stroke="#c8b890" stroke-width="3"/><path d="M174 72q20-7 38 2M174 84q20-7 38 2M236 74q20-9 40-2M236 86q20-9 40-2" fill="none" stroke="#a99c7c" stroke-width="3"/>`,
  security: `<rect width="320" height="130" fill="#18264d"/><path d="M0 98V44h36v54ZM44 98V28h40v70ZM230 98V36h40v62ZM278 98V52h42v46Z" fill="#24386b"/><path d="M52 38h8v9h-8ZM68 54h8v9h-8ZM240 48h8v9h-8ZM256 66h8v9h-8ZM10 56h8v9h-8Z" fill="#ffd777"/>${ground('#101a36')}<path d="M112 100V22h22" fill="none" stroke="#8190b8" stroke-width="4"/><path d="M128 24h20l26 78H96Z" fill="#ffe7a3" opacity=".22"/><path d="M146 84l14-20h50l18 20 18 4v18H134V88Z" fill="#f4f6fb"/><path d="M164 68h18v15h-28ZM188 68h19l13 15h-32Z" fill="#35518e"/><path d="M134 92h112v7H134Z" fill="#35518e"/><rect x="172" y="56" width="13" height="8" fill="#ff4d43"/><rect x="185" y="56" width="13" height="8" fill="#4d8dff"/><circle cx="162" cy="107" r="9" fill="#0a1022"/><circle cx="222" cy="107" r="9" fill="#0a1022"/>`,
  defense: `<rect width="320" height="130" fill="#3b6378"/><g fill="none" stroke="#b7e0d4" stroke-width="2" opacity=".6"><circle cx="66" cy="46" r="14"/><circle cx="66" cy="46" r="28"/><path d="M66 46l22-18"/></g><path d="M0 92q20-8 40 0t40 0 40 0 40 0 40 0 40 0 40 0 40 0v38H0Z" fill="#1c3d52"/><path d="M96 82h190l-22 24H116Z" fill="#96a6b2"/><path d="M150 82V62h70v20Z" fill="#b9c5cd"/><path d="M172 62V42h26v20Z" fill="#d3dbe0"/><path d="M185 42V20M174 28h22" stroke="#d3dbe0" stroke-width="3"/><path d="M118 82v-8h20v8ZM106 72h16v4h-16Z" fill="#75858f"/>`,
  environment: `<rect width="320" height="130" fill="#79b8c9"/><circle cx="262" cy="32" r="18" fill="#ffe08a"/><path d="M0 88q80-46 170-12t150-18v72H0Z" fill="#5f9a4c"/><path d="M0 104q100-24 320-6v32H0Z" fill="#c9a545"/><path d="M20 130l40-28M80 130l24-30M140 130l8-32M200 130l-8-32M260 130l-26-30M316 130l-42-28" stroke="#94762a" stroke-width="3"/><path d="M92 92V66l22-16 22 16v26Z" fill="#f4e6c4"/><path d="M86 68l28-22 28 22Z" fill="#b8452f"/><rect x="107" y="74" width="14" height="18" fill="#7a4a2c"/><path d="M212 92l5-50h4l5 50Z" fill="#fff"/><g fill="#fff"><path d="M217 44l-4-34h8Z"/><path d="M217 40l31 14-4 7Z"/><path d="M221 44l-31 14-3-7Z"/></g>`,
  institution: `<rect width="320" height="130" fill="#6e3b55"/>${ground('#472438')}<g opacity=".35" fill="#f4e6c4"><path d="M20 30h22v68H20ZM60 30h22v68H60ZM238 30h22v68h-22ZM278 30h22v68h-22ZM10 20h84v10H10ZM228 20h84v10h-84Z"/></g><path d="M160 20v78M134 102h52" stroke="#e8c063" stroke-width="7" stroke-linecap="round"/><path d="M112 38h96" stroke="#e8c063" stroke-width="5" stroke-linecap="round"/><circle cx="160" cy="20" r="7" fill="#e8c063"/><path d="M112 38L96 72h32ZM208 38l-16 34h32Z" fill="none" stroke="#e8c063" stroke-width="2"/><path d="M92 72h40q-4 15-20 15T92 72ZM188 72h40q-4 15-20 15t-20-15Z" fill="#e8c063"/>`,
  housing: `<rect width="320" height="130" fill="#e0925a"/><path d="M0 98V60h50V44h44v54ZM240 98V50h38v-14h42v62Z" fill="#c07043"/>${ground('#7a4530')}<rect x="112" y="18" width="78" height="84" fill="#fff1d8"/><path d="M106 18h90v8h-90Z" fill="#a5563a"/><path d="M122 34h16v14h-16ZM164 34h16v14h-16ZM122 56h16v14h-16ZM164 56h16v14h-16ZM122 78h16v14h-16Z" fill="#4f89a8"/><rect x="162" y="78" width="18" height="24" fill="#a5563a"/><g fill="none" stroke="#ffe08a" stroke-width="7"><circle cx="222" cy="68" r="13"/><path d="M234 76l32 22M254 90l-6 9M264 97l-6 9"/></g>`,
  media: `<rect width="320" height="130" fill="#2a3f78"/><g fill="#4664b0"><path d="M24 24h70v30H48l-10 10V54H24ZM226 62h72v30h-12v10l-10-10h-50Z"/></g><path d="M36 36h44M238 76h44" stroke="#a9c0f2" stroke-width="4"/>${ground('#1a2850')}<rect x="126" y="8" width="68" height="112" rx="9" fill="#0e152c"/><rect x="132" y="18" width="56" height="90" fill="#f2f5fb"/><path d="M139 28h42M139 38h30M139 80h42M139 90h34" stroke="#a7b1c6" stroke-width="4"/><circle cx="160" cy="59" r="20" fill="#d8483a"/><path d="M147 59h26" stroke="#fff" stroke-width="7"/>`,
  tax: `<rect width="320" height="130" fill="#3f6b57"/>${ground('#28493b')}<path d="M110 10h96v106l-12-8-12 8-12-8-12 8-12-8-12 8-12-8-12 8Z" fill="#fbf4e2"/><path d="M124 30h68M124 46h48M124 60h56" stroke="#a99c7c" stroke-width="4"/><path d="M124 82h68" stroke="#2c3b35" stroke-width="6"/><path d="M228 28h52v72h-52Z" fill="#26364f"/><path d="M234 34h40v16h-40Z" fill="#9fd6b8"/><path d="M235 58h10v8h-10ZM249 58h10v8h-10ZM263 58h10v8h-10ZM235 72h10v8h-10ZM249 72h10v8h-10ZM263 72h10v8h-10ZM235 86h10v8h-10ZM249 86h10v8h-10Z" fill="#dfe6f2"/><path d="M263 86h10v8h-10Z" fill="#e8b93e"/><g fill="#e8b93e" stroke="#a87b16" stroke-width="2"><ellipse cx="68" cy="100" rx="20" ry="7"/><ellipse cx="68" cy="91" rx="20" ry="7"/><ellipse cx="68" cy="82" rx="20" ry="7"/></g>`,
  trade: `<rect width="320" height="130" fill="#e3a06a"/><circle cx="60" cy="44" r="22" fill="#ffe0a3"/><path d="M0 94h320v36H0Z" fill="#1f4f6b"/><path d="M70 88h206l-18 26H92Z" fill="#8f2f33"/><path d="M92 62h34v26H92Z" fill="#3f8fc4"/><path d="M128 62h34v26h-34Z" fill="#e8b93e"/><path d="M164 62h34v26h-34Z" fill="#4aa37c"/><path d="M110 36h34v24h-34Z" fill="#d9573f"/><path d="M146 36h34v24h-34Z" fill="#6a78b8"/><path d="M222 46h34v42h-34Z" fill="#f5f2ea"/><path d="M227 53h24v9h-24Z" fill="#26364f"/><path d="M232 28h12v18h-12Z" fill="#8f2f33"/><path d="M284 94V20M284 24h-58M246 24v14" stroke="#4a2a2c" stroke-width="5" fill="none"/><path d="M0 108q20-6 40 0t40 0M180 122q20-6 40 0t40 0 40 0" stroke="#79b8c9" stroke-width="3" fill="none"/>`,
  transport: `<rect width="320" height="130" fill="#86b9d6"/><path d="M0 78q70-40 150-10t170-22v60H0Z" fill="#5c8f63"/>${ground('#39465c')}<path d="M0 94h320v6H0Z" fill="#c9cfda"/><path d="M36 92V54q0-8 8-8h170q34 0 56 38l4 8Z" fill="#f5f7fb"/><path d="M36 74h228l6 10H36Z" fill="#3f74dd"/><path d="M50 54h22v14H50ZM80 54h22v14H80ZM110 54h22v14h-22ZM140 54h22v14h-22ZM170 54h22v14h-22ZM206 52h12q16 4 26 16h-38Z" fill="#26364f"/><path d="M60 46V30h150" stroke="#26364f" stroke-width="3" fill="none"/><path d="M0 30h320" stroke="#26364f" stroke-width="2"/><path d="M0 118h40M70 118h40M140 118h40M210 118h40M280 118h40" stroke="#e8c063" stroke-width="4"/>`,
  energy: `<rect width="320" height="130" fill="#2b3a6b"/><circle cx="258" cy="34" r="16" fill="#ffe2a0"/>${ground('#1a2547')}<g fill="none" stroke="#aeb9d8" stroke-width="3"><path d="M44 100L62 18l18 82M36 40h52M42 58h40M52 72l22-14M70 72L50 58"/><path d="M126 100l14-66 14 66M120 52h40M126 66h28"/></g><path d="M36 40q50 34 84 12M88 40q40 26 72 12M160 52q60 30 160 0" fill="none" stroke="#e8c063" stroke-width="2"/><path d="M186 98l14-40h72l14 40Z" fill="#2f6fb0"/><path d="M193 78h86M218 58l-6 40M244 58v40M262 58l10 40" stroke="#9cc6ee" stroke-width="2"/><path d="M214 12l-22 32h14l-8 24 26-34h-14l10-22Z" fill="#ffd24d"/>`,
  court: `<rect width="320" height="130" fill="#5b3b2e"/>${ground('#38221a')}<path d="M20 98V26h50v72ZM250 98V26h50v72Z" fill="#7a5241"/><path d="M32 38h26v46H32ZM262 38h26v46h-26Z" fill="#462b21"/><path d="M104 102h104v12H104Z" fill="#c98d4e"/><path d="M118 92h76v10h-76Z" fill="#e0aa66"/><g transform="rotate(-32 160 56)"><path d="M134 34h52v36h-52Z" fill="#c98d4e"/><path d="M126 30h12v44h-12ZM182 30h12v44h-12Z" fill="#e8c063"/><path d="M194 48h76v9h-76Z" fill="#e0aa66"/></g><path d="M112 72l-14-8M108 86H92M120 60l-8-14" stroke="#ffe9a8" stroke-width="4" stroke-linecap="round"/>`,
  vote: `<rect width="320" height="130" fill="#355a9a"/>${ground('#22396a')}<path d="M100 58h120v52H100Z" fill="#f5f2ea"/><path d="M92 50h136v14H92Z" fill="#d3dbe0"/><path d="M130 54h60v6h-60Z" fill="#26364f"/><path d="M138 10h44v46h-44Z" fill="#fff6e2"/><path d="M146 20l8 8 18-16" fill="none" stroke="#d2402e" stroke-width="5"/><path d="M146 38h28M146 46h20" stroke="#a99c7c" stroke-width="3"/><path d="M146 78l10 11 20-22" fill="none" stroke="#3f74dd" stroke-width="7"/><g fill="#16264d"><circle cx="40" cy="72" r="12"/><path d="M18 118q0-32 22-32t22 32Z"/><circle cx="276" cy="72" r="12"/><path d="M254 118q0-32 22-32t22 32Z"/></g>`,
  culture: `<rect width="320" height="130" fill="#7a2338"/><path d="M0 0h320v26q-20 14-40 0-20 14-40 0-20 14-40 0-20 14-40 0-20 14-40 0-20 14-40 0-20 14-40 0-20 14-40 0Z" fill="#c23a4b"/><path d="M0 0h42q8 60-18 104H0ZM320 0h-42q-8 60 18 104h24Z" fill="#a62d40"/><path d="M96 102L136 0h48l40 102Z" fill="#ffe9a8" opacity=".2"/><path d="M0 100h320v30H0Z" fill="#4a2a2c"/><path d="M112 40q28 12 50 0v26q-4 26-25 30-21-4-25-30Z" fill="#fff6e2"/><path d="M122 58q5-5 10 0M142 58q5-5 10 0M124 72q13 14 26 0" stroke="#4a2a2c" stroke-width="3" fill="none"/><path d="M172 48q24 10 44 0v24q-4 22-22 26-18-4-22-26Z" fill="#6fa3c8"/><path d="M180 64l10 3M208 64l-10 3M184 86q10-9 20 0" stroke="#1b2540" stroke-width="3" fill="none"/>`,
  care: `<rect width="320" height="130" fill="#e9b48a"/><path d="M196 14h78v56h-78Z" fill="#bfe3ee"/><path d="M196 14h78v56h-78ZM235 14v56M196 42h78" fill="none" stroke="#fff6e2" stroke-width="5"/>${ground('#a8674a')}<circle cx="104" cy="42" r="15" fill="#f0c19c"/><path d="M88 42q0-20 16-20t16 20q-8-8-16-8t-16 8Z" fill="#5a3524"/><path d="M80 104q0-44 24-44t24 44Z" fill="#c4504a"/><circle cx="154" cy="58" r="12" fill="#e0aa80"/><path d="M142 56q0-14 12-14t12 14Z" fill="#d9d5cc"/><path d="M134 104q0-32 20-32t20 32Z" fill="#4f7f8f"/><path d="M178 104V66" stroke="#6b4a32" stroke-width="4"/><circle cx="64" cy="76" r="10" fill="#f4c7a3"/><path d="M54 74q0-12 10-12t10 12Z" fill="#2b1d17"/><path d="M50 106q0-20 14-20t14 20Z" fill="#3cb59a"/><path d="M214 92h54q0 18-22 18h-12q-20 0-20-18Z" fill="#3f74a8"/><path d="M242 92V70q24 0 26 22Z" fill="#5b97cb"/><path d="M214 92l-12-18" stroke="#26364f" stroke-width="4"/><circle cx="226" cy="114" r="6" fill="#26364f"/><circle cx="256" cy="114" r="6" fill="#26364f"/>`,
  army: `<rect width="320" height="130" fill="#93a06a"/><path d="M0 80l60-34 54 26 70-44 60 36 76-24v66H0Z" fill="#6d7d4c"/>${ground('#4c5a35')}<path d="M44 98V14" stroke="#e6dabf" stroke-width="4"/><path d="M46 14q22-8 48 0v28q-26-8-48 0Z" fill="#d2402e"/><path d="M126 74h52l10-18h42l10 18h26l10 16-12 18H134l-14-18Z" fill="#3e4a2c"/><path d="M230 60h66v7h-66Z" fill="#2c3620"/><path d="M188 56h42l4 12h-52Z" fill="#55643c"/><path d="M130 92h138" stroke="#222a18" stroke-width="16" stroke-linecap="round"/><g fill="#7c8a58"><circle cx="136" cy="92" r="5"/><circle cx="162" cy="92" r="5"/><circle cx="188" cy="92" r="5"/><circle cx="214" cy="92" r="5"/><circle cx="240" cy="92" r="5"/><circle cx="264" cy="92" r="5"/></g>`,
  surveillance: `<rect width="320" height="130" fill="#15233f"/><g fill="#1f3563"><path d="M10 16h92v44H10ZM10 68h92v44H10ZM112 68h92v44h-92Z"/></g><path d="M18 50l20-18 16 10 24-16 16 14" fill="none" stroke="#6fdcb0" stroke-width="3"/><g fill="#6d86c4"><circle cx="40" cy="84" r="7"/><path d="M28 106q0-14 12-14t12 14Z"/><circle cx="74" cy="84" r="7"/><path d="M62 106q0-14 12-14t12 14Z"/><path d="M122 78h50v5h-50ZM122 88h70v5h-70ZM122 98h36v5h-36Z"/></g><path d="M66 76h16v32H60V76Z" fill="none" stroke="#ff7a5c" stroke-width="2"/><path d="M306 12v52h-34" fill="none" stroke="#aeb9d8" stroke-width="7"/><path d="M182 34l80-14 8 34-80 14Z" fill="#e6ebf5"/><path d="M174 36l14-3 6 34-14 3Z" fill="#26364f"/><circle cx="184" cy="52" r="7" fill="#ff4d43"/><path d="M174 54L120 66" stroke="#ff4d43" stroke-width="2" stroke-dasharray="4 4"/>`,
  classroom: `<rect width="320" height="130" fill="#d9b98a"/><path d="M50 10h220v66H50Z" fill="#8a5a35"/><path d="M57 16h206v54H57Z" fill="#2f5f4f"/><path d="M72 34h46M72 46h30M150 54l18-28 18 28ZM206 30h40M206 42h28" fill="none" stroke="#e6f0ea" stroke-width="3"/>${ground('#a87848')}<g fill="#7a4a2c"><path d="M40 98h62v8H40ZM130 98h62v8h-62ZM220 98h62v8h-62Z"/><path d="M46 106h6v24h-6ZM90 106h6v24h-6ZM136 106h6v24h-6ZM180 106h6v24h-6ZM226 106h6v24h-6ZM270 106h6v24h-6Z"/></g><g fill="#2b1d17"><circle cx="71" cy="76" r="11"/><circle cx="161" cy="76" r="11"/><circle cx="251" cy="76" r="11"/></g><path d="M55 98q0-14 16-14t16 14Z" fill="#3f74dd"/><path d="M145 98q0-14 16-14t16 14Z" fill="#d9573f"/><path d="M235 98q0-14 16-14t16 14Z" fill="#e8b93e"/>`,
  welfare: `<rect width="320" height="130" fill="#b8567a"/>${ground('#7a3352')}<path d="M160 66S126 46 126 26a17 17 0 0 1 34-7 17 17 0 0 1 34 7c0 20-34 40-34 40Z" fill="#ffd9c4"/><path d="M40 90h54l34-10h50q10 0 8 10l-6 4 66-22q14 0 8 12l-72 32H40Z" fill="#f0c19c"/><path d="M24 82h28v40H24Z" fill="#26364f"/><path d="M130 96h50" stroke="#cf9a73" stroke-width="3"/><g fill="#e8b93e" stroke="#a87b16" stroke-width="2"><circle cx="232" cy="34" r="13"/><circle cx="262" cy="52" r="10"/><circle cx="82" cy="40" r="11"/></g>`,
  scandal: `<rect width="320" height="130" fill="#4a2438"/>${ground('#2f1626')}<g transform="rotate(-6 110 70)"><rect x="44" y="20" width="132" height="96" fill="#f5efe0"/><path d="M54 32h112v14H54Z" fill="#26252e"/><rect x="54" y="54" width="50" height="40" fill="#8d8a86"/><circle cx="79" cy="68" r="9" fill="#d9c3a8"/><path d="M62 94q0-16 17-16t17 16Z" fill="#33343f"/><path d="M112 58h54M112 68h54M112 78h40M54 104h112" stroke="#a39c8c" stroke-width="4"/></g><g transform="rotate(8 240 74)"><path d="M190 52h96v56h-96Z" fill="#c99a5b"/><path d="M190 52l48 32 48-32" fill="#dcb274" stroke="#a87b3e" stroke-width="2"/><g fill="#6fae7f" stroke="#3f7a52" stroke-width="2"><path d="M204 34h62v22h-62ZM212 24h62v24h-62Z"/></g><circle cx="243" cy="36" r="7" fill="#3f7a52"/></g><path d="M150 16l10 12M172 8l2 15M194 14l-7 13" stroke="#ff9a8a" stroke-width="4" stroke-linecap="round"/>`,
  crash: `<rect width="320" height="130" fill="#321c2c"/><path d="M0 30h320M0 60h320M0 90h320M60 0v130M120 0v130M180 0v130M240 0v130M300 0v130" stroke="#533247" stroke-width="1.5"/><path d="M18 30l38 14 30-12 36 30 34-8 40 38 34-6 44 30" fill="none" stroke="#ff6a5a" stroke-width="7" stroke-linejoin="round"/><path d="M294 122l-26-4 16-20Z" fill="#ff6a5a"/><g fill="#8a4a55"><path d="M40 70h14v40H40ZM76 80h14v30H76ZM112 92h14v18h-14Z"/></g><path d="M226 14h70v34h-70Z" fill="#f5efe0"/><path d="M236 26h28M236 37h44" stroke="#d2402e" stroke-width="5"/>`,
  quake: `<rect width="320" height="130" fill="#7c6a66"/>${ground('#4a3d3b')}<g transform="rotate(-7 90 98)"><path d="M56 26h66v74H56Z" fill="#d8c4a4"/><path d="M66 36h14v13H66ZM96 36h14v13H96ZM66 60h14v13H66ZM96 60h14v13H96Z" fill="#3a4a63"/><path d="M92 26l-10 22 12 14-14 38" stroke="#4a3d3b" stroke-width="4" fill="none"/></g><g transform="rotate(12 230 98)"><path d="M200 44h70v56h-70Z" fill="#b98d6c"/><path d="M210 54h16v13h-16ZM240 54h16v13h-16ZM210 76h16v13h-16Z" fill="#3a4a63"/></g><path d="M130 130l14-24-12-8 26-12-6-14 20 16-4 12 22 8-14 22Z" fill="#241c1b"/><path d="M20 106l22-10 16 12ZM270 112l26-14 18 16Z" fill="#94807a"/><path d="M20 20l10-10 10 10 10-10 10 10M260 20l10-10 10 10 10-10 10 10" fill="none" stroke="#ffd777" stroke-width="4"/>`,
  virus: `<rect width="320" height="130" fill="#24504f"/><g stroke="#8fd18a" stroke-width="6" stroke-linecap="round"><path d="M160 16v98M111 65h98M125 30l70 70M195 30l-70 70"/></g><circle cx="160" cy="65" r="32" fill="#5fae62"/><g fill="#3d8246"><circle cx="150" cy="56" r="7"/><circle cx="172" cy="62" r="5"/><circle cx="158" cy="78" r="6"/></g><g fill="#d9f0d2"><circle cx="160" cy="16" r="6"/><circle cx="160" cy="114" r="6"/><circle cx="111" cy="65" r="6"/><circle cx="209" cy="65" r="6"/><circle cx="125" cy="30" r="6"/><circle cx="195" cy="100" r="6"/><circle cx="195" cy="30" r="6"/><circle cx="125" cy="100" r="6"/></g><path d="M22 48h58v34q-29 20-58 0Z" fill="#eaf4f6"/><path d="M22 56l-14-6M80 56l14-6M30 60h42M30 70h42" stroke="#9fc4cc" stroke-width="3"/><path d="M246 30h22v58h-22Z" fill="#eaf4f6"/><path d="M246 54h22v34h-22Z" fill="#e0665a"/><path d="M240 24h34v8h-34ZM254 10h6v16h-6ZM255 88h4v26h-4Z" fill="#9fc4cc"/>`,
  tents: `<rect width="320" height="130" fill="#c98f5f"/><circle cx="262" cy="34" r="20" fill="#ffd9a0"/><path d="M0 84l60-26 70 20 80-28 110 30v50H0Z" fill="#a96f45"/>${ground('#7a4d30')}<path d="M30 104l44-48 44 48Z" fill="#f2ebdd"/><path d="M62 104l12-34 12 34Z" fill="#6b4a32"/><path d="M128 108l40-44 40 44Z" fill="#dfe6ee"/><path d="M158 108l10-30 10 30Z" fill="#4a5568"/><g fill="#2f2230"><circle cx="232" cy="78" r="7"/><path d="M220 112q0-26 12-26t12 26Z"/><circle cx="256" cy="84" r="6"/><path d="M246 112q0-21 10-21t10 21Z"/><circle cx="280" cy="76" r="7"/><path d="M268 112q0-28 12-28t12 28Z"/><circle cx="302" cy="92" r="5"/><path d="M294 112q0-15 8-15t8 15Z"/></g><path d="M0 116h320" stroke="#4a2f1f" stroke-width="3"/>`,
  protest: `<rect width="320" height="130" fill="#4a5d8c"/><path d="M0 98V40h40v58ZM280 98V34h40v64Z" fill="#344570"/>${ground('#2a3658')}<g stroke="#d9c7a4" stroke-width="4"><path d="M62 90V44M160 90V34M250 90V48"/></g><path d="M34 18h58v32H34ZM222 24h56v30h-56Z" fill="#f5f2ea"/><path d="M126 8h70v34h-70Z" fill="#e2503c"/><path d="M44 30h38M44 40h26M232 36h36M232 45h24" stroke="#26364f" stroke-width="4"/><path d="M138 20h46M138 31h32" stroke="#fff" stroke-width="4"/><g fill="#141d38"><circle cx="30" cy="86" r="11"/><circle cx="62" cy="80" r="12"/><circle cx="98" cy="88" r="11"/><circle cx="130" cy="82" r="12"/><circle cx="160" cy="76" r="12"/><circle cx="192" cy="86" r="11"/><circle cx="222" cy="82" r="12"/><circle cx="250" cy="78" r="12"/><circle cx="288" cy="86" r="11"/><path d="M10 130q0-36 22-36 14 0 18-6h24q6 10 24 10 12 0 16-6h30q8-8 16-8t16 8q8 6 16 6h14q8-8 16-8h14q8-4 14-4t14 6h26q22 2 22 38Z"/></g>`,
};

export const scenePicture = (scene: string) => svg(320, 130, SCENES[scene], 'policy-art');
export const policyScene = (policy: Policy) =>
  svg(320, 130, SCENES[policy.scene ?? policy.category] ?? SCENES.institution, 'policy-art');

// ---- 圖示 ----

const ICONS: Record<StatId, string> = {
  trust: '<path d="M12 20S3 14.5 3 8.5A4.5 4.5 0 0 1 12 6.5a4.5 4.5 0 0 1 9 2C21 14.5 12 20 12 20Z"/>',
  economy: '<path d="M3 20V13h4v7ZM10 20V9h4v11ZM17 20V4h4v16Z"/>',
  treasury: '<path d="M2 9l10-6 10 6v2H2ZM4 12h3v6H4ZM10.5 12h3v6h-3ZM17 12h3v6h-3ZM2 19h20v2H2Z"/>',
  liberty: '<path d="M3 13c5 0 6-6 12-8 3-1 5 0 6 2l-3 1c0 6-4 10-9 10l-4 3 1-4c-2-1-3-2-3-4Z"/>',
  stability: '<path d="M12 2l8 3v6c0 5-3 9-8 11-5-2-8-6-8-11V5Z"/>',
  checks: '<path d="M11 3h2v3l6 1 3 7a4 4 0 0 1-7 0l2.5-5L13 8v11h4v2H7v-2h4V8L6.5 9 9 14a4 4 0 0 1-7 0l3-7 6-1Z"/>',
};
export const statIcon = (id: StatId) => svg(24, 24, ICONS[id], 'icon');

