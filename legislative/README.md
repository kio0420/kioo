# 立法院觀測站

把立法院公開資料整理成「法案走到哪了」「每位委員怎麼投」「誰跟誰投得像」。不用 AI，所有分類與統計都是可重現的規則。
完整規格見 PR 說明附的規格書（v0.1，2026-12-23）。

網站：`public/legislative/`（發布在 `/kioo/legislative/`）　資料管線：`legislative/pipeline/`

## 目錄

```
legislative/
├── pipeline/
│   ├── lyapi.py          LYAPI v2 客戶端（標準函式庫、每秒 ≤ 2 次、重試）
│   ├── probe.py          M0 探勘：實測端點、欄位、分頁 → probe/report.json
│   ├── build.py          M1：委員名冊與議案 → public/legislative/data/
│   ├── cnnum.py          中文數字轉整數
│   ├── names.py          名單切分（名冊 + 動態規劃，處理黏字、補空白、斷行）
│   ├── votes.py          從公報文字抽出記名表決、驗證人數
│   ├── NOTES.md          M0 實測紀錄
│   └── tests/            單元測試與公報樣本
└── overrides/aliases.json  委員姓名的其他寫法
public/legislative/
├── index.html, members/, bills/, about/   前端（原生 JS 模組）
├── assets/                                 樣式與程式
└── data/                                   管線產生的 JSON（不要手改）
```

`overrides/` 的人工修正用 JSON 而不是規格書寫的 YAML，因為管線只用 Python 標準函式庫。

## 怎麼跑

開發用的雲端環境連不上 `ly.govapi.tw` 與 `data.ly.gov.tw`，抓資料都在 GitHub Actions（`.github/workflows/legislative-data.yml`）上跑：

- 開 PR 時：跑測試、探勘與建置，把結果 commit 回該 PR 分支
- 合併到 main 後：每天台灣時間 03:00 重新建置，資料有變才 commit 並重新發布網站

本機（網路連得到的話）：

```bash
python3 -I legislative/pipeline/tests/test_parser.py   # 單元測試
python3 -I legislative/pipeline/probe.py               # M0 探勘
python3 -I legislative/pipeline/build.py --term 11     # M1 建置
```

## 里程碑

| | 內容 | 狀態 |
|---|---|---|
| M0 | 實測 LYAPI 與官方平台端點 | 探勘腳本完成，結果見 `pipeline/NOTES.md` |
| M1 | 委員名冊、選區代碼、議案列表與歷程，委員頁與法案頁（測試版） | 完成 |
| M2 | 表決解析器 | 解析核心與舊公報樣本測試完成；接上第 11 屆公報待做 |
| M3–M8 | 投票紀錄、相似度網路、每日更新、12 軸與地圖串接、歷史屆次、打磨 | 未開始 |
