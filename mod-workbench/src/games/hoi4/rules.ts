// HOI4 facts the validators and the exporter share (sources: spec §3).

/** Words the game reserves; a country tag must not be one of them. */
export const RESERVED_TAGS = new Set(['NOT', 'AND', 'TAG', 'OOB', 'LOG', 'NUM', 'RED']);

export function tagProblem(tag: string): string | null {
  if (!/^[A-Za-z0-9]{3}$/.test(tag)) return '國家代碼必須剛好 3 個英文字母或數字';
  if (/^\d{3}$/.test(tag)) return '國家代碼不可以全是數字';
  if (RESERVED_TAGS.has(tag.toUpperCase())) return `「${tag}」是遊戲保留字，不能當國家代碼`;
  if (tag !== tag.toUpperCase()) return '國家代碼要用大寫';
  return null;
}

export const LOC_KEY = /^[A-Za-z0-9_.\-]+$/;
export const FOLDER = /^[a-z0-9_-]+$/;
export const SUPPORTED_VERSION = /^\d+(\.(\d+|\*)){1,3}$/;

/** Escape text for a localisation value: one line, quotes escaped. */
export const locValue = (s: string) => s.replace(/\\(?!n)/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, '\\n');

export const FLAG_SIZES = [
  { dir: 'gfx/flags/', w: 82, h: 52 },
  { dir: 'gfx/flags/medium/', w: 41, h: 26 },
  { dir: 'gfx/flags/small/', w: 10, h: 7 },
] as const;

/** Launcher tags offered in the form (free text is also accepted). */
export const MOD_TAGS = ['Alternative History', 'Balance', 'Events', 'Fixes', 'Gameplay', 'Graphics', 'Historical', 'Ideologies', 'Map', 'Military', 'National Focuses', 'Technologies', 'Translation', 'Utilities'];
