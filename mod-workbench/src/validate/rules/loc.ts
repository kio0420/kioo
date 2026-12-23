import { LOC_KEY } from '../../games/hoi4/rules';
import type { Rule } from '../types';

/** LOC-001 key 含非法字元 */
export const LOC001: Rule = ({ p }) => Object.keys(p.strings).filter((k) => !LOC_KEY.test(k))
  .map((k) => ({ code: 'LOC-001', level: 'error', message: `文字代碼「${k}」只能用英文字母、數字、底線、點和連字號`, target: { kind: 'string', id: k } }));

/** LOC-002 缺英文 */
export const LOC002: Rule = ({ p }) => Object.entries(p.strings).filter(([, v]) => !v.en?.trim())
  .map(([k]) => ({ code: 'LOC-002', level: 'warning', message: `「${p.strings[k]!['zh-Hant'] ?? k}」沒有英文，英文介面會顯示代碼 ${k}`, target: { kind: 'string', id: k } }));
