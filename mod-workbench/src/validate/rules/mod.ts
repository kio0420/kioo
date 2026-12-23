import { FOLDER, SUPPORTED_VERSION } from '../../games/hoi4/rules';
import type { Issue, Rule } from '../types';

const T = { kind: 'mod', id: 'meta' } as const;

/** MOD-001 名稱或資料夾 */
export const MOD001: Rule = ({ p }) => {
  const out: Issue[] = [];
  if (!p.meta.name.trim()) out.push({ code: 'MOD-001', level: 'error', message: 'mod 名稱是空白的', target: { ...T, field: 'name' } });
  if (!FOLDER.test(p.meta.folder)) out.push({ code: 'MOD-001', level: 'error', message: '資料夾名稱只能用小寫英文、數字、底線和連字號', target: { ...T, field: 'folder' } });
  return out;
};

/** PNG width/height from a data URL (bytes 16–23 of the IHDR chunk). */
export function pngSize(dataUrl: string): { w: number; h: number; bytes: number } | null {
  const m = /^data:image\/png;base64,(.*)$/.exec(dataUrl);
  if (!m) return null;
  const bin = atob(m[1]!.slice(0, 64));
  const at = (i: number) => bin.charCodeAt(i);
  if (bin.length < 24) return null;
  const w = (at(16) << 24) | (at(17) << 16) | (at(18) << 8) | at(19);
  const h = (at(20) << 24) | (at(21) << 16) | (at(22) << 8) | at(23);
  return { w, h, bytes: Math.floor((m[1]!.length * 3) / 4) };
}

/** MOD-002 縮圖 */
export const MOD002: Rule = ({ p }) => {
  if (!p.meta.thumbnail) return [];
  const s = pngSize(p.meta.thumbnail);
  if (!s) return [{ code: 'MOD-002', level: 'warning', message: '縮圖要是 PNG', target: { ...T, field: 'thumbnail' } }];
  const out: Issue[] = [];
  if (s.w !== s.h) out.push({ code: 'MOD-002', level: 'warning', message: `縮圖不是正方形（${s.w}×${s.h}），啟動器會變形`, target: { ...T, field: 'thumbnail' } });
  if (s.bytes > 1024 * 1024) out.push({ code: 'MOD-002', level: 'warning', message: '縮圖超過 1 MB，工作坊不收', target: { ...T, field: 'thumbnail' } });
  return out;
};

/** MOD-003 支援版本 */
export const MOD003: Rule = ({ p }) =>
  SUPPORTED_VERSION.test(p.meta.supportedVersion) ? [] :
    [{ code: 'MOD-003', level: 'error', message: `支援版本「${p.meta.supportedVersion}」格式不對，例如 1.17.*`, target: { ...T, field: 'supportedVersion' } }];
