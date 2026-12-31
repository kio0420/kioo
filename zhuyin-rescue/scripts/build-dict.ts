#!/usr/bin/env node
/**
 * Build compact Zhuyin dictionary (public/dict/dict.v1.json) and valid syllable list
 * (public/dict/valid-syllables.json) from libchewing's tsi.src and word.src.
 *
 * Usage:
 *   node scripts/build-dict.ts --input-dir /path/to/libchewing-data
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const INITIALS = new Set([...'ㄅㄆㄇㄈㄉㄊㄋㄌㄍㄎㄏㄐㄑㄒㄓㄔㄕㄖㄗㄘㄙ']);
const MEDIALS = new Set([...'ㄧㄨㄩ']);
const FINALS = new Set([...'ㄚㄛㄜㄝㄞㄟㄠㄡㄢㄣㄤㄥㄦ']);
const TONES = new Set(['ˊ', 'ˇ', 'ˋ', '˙']);
const BOPOMOFO_OR_TONE = /^[\u3105-\u3129ˊˇˋ˙]+$/;

function isValidZhuyinSyllable(syl: string): boolean {
  if (!syl) return false;
  let lastRole = -1;
  let hasBody = false;
  for (const ch of syl) {
    let role: number;
    if (INITIALS.has(ch)) role = 0;
    else if (MEDIALS.has(ch)) role = 1;
    else if (FINALS.has(ch)) role = 2;
    else if (TONES.has(ch)) role = 3;
    else return false;

    if (role <= lastRole) return false;
    if (role < 3) hasBody = true;
    lastRole = role;
  }
  return hasBody;
}

function isUsableWord(word: string): boolean {
  if (!word) return false;
  // Skip bare bopomofo/tone entries in tsi.src (e.g. "ㄅ 0 ㄅ", "ˇ 1 ˇ")
  if (BOPOMOFO_OR_TONE.test(word)) return false;
  // Keep CJK characters only (1 to 4 chars)
  const chars = [...word];
  if (chars.length < 1 || chars.length > 4) return false;
  return chars.every((ch) => /[\u3400-\u9FFF\uF900-\uFAFF]/.test(ch));
}

interface RawEntry {
  word: string;
  freq: number;
  zhuyinKey: string;
  syllables: string[];
  charLen: number;
}

function parseSourceFile(filePath: string): RawEntry[] {
  const text = fs.readFileSync(filePath, 'utf8');
  const results: RawEntry[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 3) continue;
    const word = parts[0];
    const freq = Number.parseInt(parts[1], 10);
    if (!Number.isFinite(freq) || freq < 0) continue;
    const syllables = parts.slice(2);
    if (!isUsableWord(word)) continue;
    const charLen = [...word].length;
    if (syllables.length !== charLen) continue;
    if (!syllables.every(isValidZhuyinSyllable)) continue;
    results.push({
      word,
      freq,
      zhuyinKey: syllables.join(' '),
      syllables,
      charLen,
    });
  }
  return results;
}

function getArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 ? process.argv[idx + 1] : undefined;
}

function main() {
  const inputDir = getArg('--input-dir');
  if (!inputDir) {
    console.error('Usage: node scripts/build-dict.ts --input-dir <dir containing tsi.src & word.src>');
    process.exit(1);
  }

  const maxMultiWords = Number.parseInt(getArg('--max-words') ?? '130000', 10);
  const maxPerKey = Number.parseInt(getArg('--max-per-key') ?? '15', 10);
  const maxSingleChars = Number.parseInt(getArg('--max-chars') ?? '9000', 10);

  const tsiPath = path.join(inputDir, 'tsi.src');
  const wordPath = path.join(inputDir, 'word.src');
  if (!fs.existsSync(tsiPath)) {
    console.error(`Missing ${tsiPath}`);
    process.exit(1);
  }

  const tsiEntries = parseSourceFile(tsiPath);
  const wordEntries = fs.existsSync(wordPath) ? parseSourceFile(wordPath) : [];

  // Deduplicate by (zhuyinKey, word), keeping the highest frequency
  const singleMap = new Map<string, RawEntry>();
  const multiMap = new Map<string, RawEntry>();
  const syllableFreq = new Map<string, number>();

  const register = (entry: RawEntry) => {
    const map = entry.charLen === 1 ? singleMap : multiMap;
    const dedupeKey = `${entry.zhuyinKey}\t${entry.word}`;
    const prev = map.get(dedupeKey);
    if (!prev || entry.freq > prev.freq) {
      map.set(dedupeKey, entry);
    }
    for (const s of entry.syllables) {
      syllableFreq.set(s, (syllableFreq.get(s) ?? 0) + Math.max(entry.freq, 1));
    }
  };

  for (const e of tsiEntries) register(e);
  for (const e of wordEntries) {
    // Only pull fallback single chars from word.src if not already in tsi.src
    if (e.charLen === 1) register(e);
  }

  // Keep single-char entries: prioritize freq > 0, plus ensure every valid syllable has at least its top chars
  const allSingles = [...singleMap.values()].sort((a, b) => b.freq - a.freq || a.word.localeCompare(b.word));
  const keptSingles: RawEntry[] = [];
  const coveredSyllables = new Set<string>();
  const singleBySyl = new Map<string, RawEntry[]>();
  for (const e of allSingles) {
    const list = singleBySyl.get(e.zhuyinKey) ?? [];
    list.push(e);
    singleBySyl.set(e.zhuyinKey, list);
  }

  const keptSingleKeys = new Set<string>();
  // First take up to maxSingleChars highest-frequency single-char entries
  for (const e of allSingles) {
    if (keptSingles.length >= maxSingleChars) break;
    keptSingles.push(e);
    keptSingleKeys.add(`${e.zhuyinKey}\t${e.word}`);
    coveredSyllables.add(e.zhuyinKey);
  }
  // Ensure every valid syllable has at least 3 single-char candidates if available
  for (const [syl, list] of singleBySyl) {
    let count = 0;
    for (const e of list) {
      if (count >= 3) break;
      const k = `${e.zhuyinKey}\t${e.word}`;
      if (!keptSingleKeys.has(k)) {
        keptSingles.push(e);
        keptSingleKeys.add(k);
      }
      coveredSyllables.add(syl);
      count++;
    }
  }

  // Keep top N multi-character words (2-4 chars) by frequency
  const keptMulti = [...multiMap.values()]
    .sort((a, b) => b.freq - a.freq || a.word.localeCompare(b.word))
    .slice(0, maxMultiWords);

  // Group into entries[zhuyinKey] = [[word, freq], ...], sorted desc and capped at maxPerKey
  const grouped = new Map<string, [string, number][]>();
  for (const e of [...keptSingles, ...keptMulti]) {
    let list = grouped.get(e.zhuyinKey);
    if (!list) {
      list = [];
      grouped.set(e.zhuyinKey, list);
    }
    list.push([e.word, e.freq]);
  }

  const entries: Record<string, [string, number][]> = {};
  let totalFreq = 0;
  let totalWordCount = 0;
  const sortedKeys = [...grouped.keys()].sort();
  for (const key of sortedKeys) {
    const list = grouped.get(key)!;
    list.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const trimmed = list.slice(0, maxPerKey);
    entries[key] = trimmed;
    for (const [, f] of trimmed) {
      totalFreq += f + 1;
      totalWordCount++;
    }
  }

  // Build valid-syllables.json from all covered single-character syllables (real Mandarin syllables)
  const validSyllables = [...coveredSyllables].sort();

  const outDir = path.resolve(import.meta.dirname, '../public/dict');
  fs.mkdirSync(outDir, { recursive: true });

  const dictPayload = {
    version: '1.0.0-chewing-0.8.5',
    totalFreq,
    entries,
  };
  const dictJson = JSON.stringify(dictPayload);
  const dictPath = path.join(outDir, 'dict.v1.json');
  fs.writeFileSync(dictPath, dictJson, 'utf8');

  const syllablesJson = JSON.stringify(validSyllables);
  const syllablesPath = path.join(outDir, 'valid-syllables.json');
  fs.writeFileSync(syllablesPath, syllablesJson, 'utf8');

  const gzipped = zlib.gzipSync(Buffer.from(dictJson, 'utf8'), { level: 9 });
  console.log(`Built ${dictPath}`);
  console.log(`  Keys: ${sortedKeys.length.toLocaleString()}, Words: ${totalWordCount.toLocaleString()}`);
  console.log(`  Single-char entries kept: ${keptSingles.length.toLocaleString()}, Multi-char words kept: ${keptMulti.length.toLocaleString()}`);
  console.log(`  Raw JSON: ${(dictJson.length / 1024 / 1024).toFixed(2)} MB, Gzipped: ${(gzipped.length / 1024 / 1024).toFixed(2)} MB`);
  console.log(`Built ${syllablesPath} (${validSyllables.length.toLocaleString()} valid toned syllables)`);
}

main();
