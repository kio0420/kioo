// Pure formatting of a finished quiz's answers into CSV / JSON text. No DOM, no storage.
import { ANSWER_OPTIONS, type Answers, type Axis, type Mode, type Question, type Scores } from '../engine';
import type { Edition } from './edition';

export const SITE_ID = 'twelve-axes';
export const CSV_BOM = '﻿';
export const UNANSWERED = '未作答';

export interface ExportInput {
  items: readonly Question[];
  answers: Answers;
  axes: readonly Axis[];
  ed: Edition;
  mode: Mode;
  finishedAt: string;
  scores: Scores;
  typeName: string;
}

export interface ExportRow {
  order: number;
  id: string;
  axis: string;
  axisTitleZh: string;
  axisTitleEn: string;
  level: number;
  pole: 'first' | 'second';
  poleZh: string;
  poleEn: string;
  textZh: string;
  textEn: string;
  answerZh: string | null;
  answerEn: string | null;
  value: number | null;
  /** value if the item's pole is the axis' first pole, else -value; null when unanswered. */
  contribution: number | null;
}

const label = (v: number | undefined) => ANSWER_OPTIONS.find((o) => o.value === v);

export function buildRows(input: Pick<ExportInput, 'items' | 'answers' | 'axes'>): ExportRow[] {
  const byAxis = new Map(input.axes.map((a) => [a.id, a]));
  return input.items.map((q, i) => {
    const a = byAxis.get(q.axis);
    const pole = a ? a[q.pole] : undefined;
    const opt = label(input.answers[q.id]);
    const value = opt ? opt.value : null;
    return {
      order: i + 1,
      id: q.id,
      axis: q.axis,
      axisTitleZh: a ? `${a.first.name_zh} / ${a.second.name_zh}` : q.axis,
      axisTitleEn: a ? `${a.first.name_en} / ${a.second.name_en}` : q.axis,
      level: q.level,
      pole: q.pole,
      poleZh: pole?.name_zh ?? q.pole,
      poleEn: pole?.name_en ?? q.pole,
      textZh: q.text_zh,
      textEn: q.text_en,
      answerZh: opt ? opt.zh : null,
      answerEn: opt ? opt.en : null,
      value,
      contribution: value === null ? null : (q.pole === 'first' ? value : -value) || 0,
    };
  });
}

/** RFC 4180 field escaping. */
export function csvField(v: string | number | null): string {
  const s = v === null ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const CSV_HEADER = [
  '順序', '題號', '軸', '等級', '偏向端', '題目(中文)', 'Statement (English)',
  '你的回答', 'Answer (English)', '作答值', '對該軸第一端的計分',
];

/** UTF-8 BOM + CRLF table; header row first, no comment lines. */
export function toCsv(input: ExportInput): string {
  const lines = [CSV_HEADER.map(csvField).join(',')];
  for (const r of buildRows(input)) {
    lines.push([
      r.order, r.id, r.axisTitleZh, r.level, r.poleZh, r.textZh, r.textEn,
      r.answerZh ?? UNANSWERED, r.answerEn ?? 'Unanswered', r.value, r.contribution,
    ].map(csvField).join(','));
  }
  return CSV_BOM + lines.join('\r\n') + '\r\n';
}

export function toJson(input: ExportInput): string {
  const rows = buildRows(input);
  const out = {
    site: SITE_ID,
    edition: input.ed === 'tw' ? 'taiwan' : 'original',
    mode: input.mode,
    finishedAt: input.finishedAt,
    scores: Object.fromEntries(input.axes.map((a) => [a.id, input.scores[a.id] ?? 50])),
    typeName: input.typeName,
    items: rows.map((r) => ({
      order: r.order,
      id: r.id,
      axis: r.axis,
      axisTitle: { zh: r.axisTitleZh, en: r.axisTitleEn },
      level: r.level,
      pole: r.pole,
      poleName: { zh: r.poleZh, en: r.poleEn },
      text: { zh: r.textZh, en: r.textEn },
      answer: r.value === null ? null : { zh: r.answerZh, en: r.answerEn },
      value: r.value,
      contributionToFirstPole: r.contribution,
    })),
  };
  return JSON.stringify(out, null, 2) + '\n';
}

const p2 = (n: number) => String(n).padStart(2, '0');
/** `twelve-axes_<edition>_<mode>_<YYYYMMDD-HHmm>.<ext>`, timestamp in local time. */
export function exportFilename(ed: Edition, mode: Mode, finishedAt: string, ext: 'csv' | 'json'): string {
  const d = new Date(finishedAt);
  const t = Number.isNaN(d.getTime()) ? new Date() : d;
  const stamp = `${t.getFullYear()}${p2(t.getMonth() + 1)}${p2(t.getDate())}-${p2(t.getHours())}${p2(t.getMinutes())}`;
  return `${SITE_ID}_${ed === 'tw' ? 'taiwan' : 'original'}_${mode}_${stamp}.${ext}`;
}
