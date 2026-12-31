#!/usr/bin/env node
/**
 * Evaluate Zhuyin Rescue accuracy on a Traditional Chinese test corpus,
 * measuring character-level recovery under both explicit tone-1 spaces and dropped tone-1 spaces.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createDictionary } from '../src/core/dict-loader.ts';
import { encodeToDaqian } from '../src/core/encoder.ts';
import { rescueZhuyin } from '../src/core/pipeline.ts';
import type { CompactDictPayload } from '../src/core/types.ts';

const CORPUS: readonly string[] = [
  '這五個算演算法嗎',
  '忘記切換輸入法打出一堆亂碼怎麼辦',
  '今天台北的天氣非常舒服',
  '我們明天下午三點開會討論專案進度',
  '這個 API 可以直接在瀏覽器離線運作',
  '請問這份文件需要今天以前回覆嗎',
  '大千式注音鍵盤在台灣非常普遍',
  '如果漏打一聲空白鍵系統也能嘗試自動切分',
  '點擊任何還原出來的詞彙就可以更換同音字',
  '資料庫查詢速度突然變慢需要檢查索引',
  '週末想去淡水看夕陽順便吃小吃',
  '請幫我確認一下這個功能有沒有問題',
];

function charAccuracy(expected: string, actual: string): { matched: number; total: number } {
  const a = [...expected];
  const b = [...actual];
  let matched = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) matched++;
  }
  return { matched, total: a.length };
}

function main() {
  const dictDir = path.resolve(import.meta.dirname, '../public/dict');
  const payload: CompactDictPayload = JSON.parse(
    fs.readFileSync(path.join(dictDir, 'dict.v1.json'), 'utf8'),
  );
  const validSyllables: string[] = JSON.parse(
    fs.readFileSync(path.join(dictDir, 'valid-syllables.json'), 'utf8'),
  );
  const dict = createDictionary(payload, validSyllables);

  for (const omitTone1Space of [false, true]) {
    let totalMatched = 0;
    let totalChars = 0;
    const label = omitTone1Space ? 'Dropped tone-1 space' : 'Standard Daqian (with tone-1 space)';
    console.log(`\n=== ${label} ===`);
    for (const sentence of CORPUS) {
      const encoded = encodeToDaqian(sentence, dict, { omitTone1Space });
      const recovered = rescueZhuyin(encoded, dict).text;
      const { matched, total } = charAccuracy(sentence, recovered);
      totalMatched += matched;
      totalChars += total;
      const mark = recovered === sentence ? 'OK' : 'DIFF';
      console.log(`[${mark}] ${sentence} -> ${encoded} -> ${recovered}`);
    }
    const pct = ((totalMatched / totalChars) * 100).toFixed(2);
    console.log(`Accuracy: ${totalMatched}/${totalChars} (${pct}%)`);
  }
}

main();
