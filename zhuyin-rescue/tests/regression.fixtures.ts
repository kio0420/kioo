export interface RegressionCase {
  category: string;
  input: string;
  expectedText?: string;
  expectedZhuyin?: string[];
  mustContain?: string[];
  notes: string;
}

export const REGRESSION_CASES: readonly RegressionCase[] = [
  {
    category: '標準長句',
    input: '5k4j3ek7nj04u03nj04z83a87',
    expectedText: '這五個算演算法嗎',
    expectedZhuyin: ['ㄓㄜˋ', 'ㄨˇ', 'ㄍㄜ˙', 'ㄙㄨㄢˋ', 'ㄧㄢˇ', 'ㄙㄨㄢˋ', 'ㄈㄚˇ', 'ㄇㄚ˙'],
    notes: '基本映射 + 二字/三字詞組詞（五個、演算法）',
  },
  {
    category: '含明確一聲空白',
    input: 'su3cl3 a8 ',
    expectedText: '你好嗎',
    expectedZhuyin: ['ㄋㄧˇ', 'ㄏㄠˇ', 'ㄇㄚ'],
    notes: '空白鍵正確對應一聲而非斷詞錯誤',
  },
  {
    category: '漏打一聲空白',
    input: 'g018',
    expectedZhuyin: ['ㄕㄢ', 'ㄅㄚ'],
    notes: 'DP 透過聲母順序逆轉自動補一聲（ㄕㄢ + ㄅㄚ，如刪八/山八）',
  },
  {
    category: '中英混打（大寫保留）',
    input: '5k4 API ji3g4m/4',
    mustContain: ['這', ' API ', '我'],
    notes: '大寫英文 API 不被強制轉注音，前後注音正常還原',
  },
  {
    category: '中英混打（規格例句）',
    input: '5k4 API nj04u03nj04z83a87',
    expectedText: '這 API 算演算法嗎',
    notes: '架構資料流範例：保留 API 與前後空白',
  },
  {
    category: '含網址與數字',
    input: 'ru3https://example.com 123',
    mustContain: ['https://example.com', '123'],
    notes: '網址與純數字 123 完整保留不被破壞',
  },
  {
    category: '一鍵多義標點（孤立逗號）',
    input: 'su3cl3,1u3',
    mustContain: ['你好', ','],
    notes: '逗號孤立於兩合法音節之間時還原為標點符號',
  },
  {
    category: '一鍵多義標點（作為注音韻母）',
    input: '1u,6j06',
    expectedZhuyin: ['ㄅㄧㄝˊ', 'ㄨㄢˊ'],
    mustContain: ['別'],
    notes: '前置聲母與介音時 `,` 正確辨識為韻母 ㄝ（ㄅㄧㄝˊ）',
  },
];
