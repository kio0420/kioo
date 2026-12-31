// T10：虛構戰報的文字（content/report-texts.json，RULES 5.4）。
// 語氣跟著偏差走，但不是一對一：粉飾與恐慌的報告有時讀起來也很平實（tests/texts.test.ts）。
import data from '../../content/report-texts.json' with { type: 'json' };
import type { Bias } from './rules.ts';

export type Tone = '平實' | '振作' | '急切';
export type TextSituation = '穩定' | '吃緊' | '危急' | '失守';
export const TEMPLATES: { id: string; situation: string; tone: string; text: string }[] = data.templates;

/** 5.4：d20 決定語氣。誠實 1–14 平實，15–20 在危急時急切；粉飾 1–12 振作；恐慌 1–12 急切；其餘平實 */
export function toneOf(bias: Bias, d20: number, dire: boolean): Tone {
  if (bias === 'optimistic') return d20 <= 12 ? '振作' : '平實';
  if (bias === 'alarmist') return d20 <= 12 ? '急切' : '平實';
  return d20 >= 15 && dire ? '急切' : '平實';
}

export function render(situation: TextSituation, tone: Tone, pick: number, values: Record<string, string>): string {
  const pool = TEMPLATES.filter((t) => t.situation === situation && t.tone === tone);
  const t = pool[pick % pool.length];
  return t.text.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? '');
}
