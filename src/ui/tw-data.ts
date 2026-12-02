import type { Pole, Question } from '../engine';
import twJson from '../../data/questions-tw.json';

export interface TwQuestion {
  id: string;
  axis: string;
  axis_zh: string;
  level: number;
  pole: Pole;
  pole_zh: string;
  text_zh: string;
  text_en: string;
  taiwan_calibrated: boolean;
  original_text_zh?: string;
  original_text_en?: string;
  calibration_note?: string;
}

export interface TwBank {
  title: string;
  source: string;
  note: string;
  count: number;
  questions: TwQuestion[];
  calibration: { changed: number; unchanged: number; principles: string[] };
}

export const twBank = twJson as unknown as TwBank;

/** Map the Taiwan bank into the engine's Question type (the engine itself is unchanged). */
export function toEngineQuestions(items: TwQuestion[]): Question[] {
  return items.map((q) => ({
    id: q.id, axis: q.axis, level: q.level, pole: q.pole, text_zh: q.text_zh, text_en: q.text_en,
  }));
}

export const twQuestions: Question[] = toEngineQuestions(twBank.questions);
