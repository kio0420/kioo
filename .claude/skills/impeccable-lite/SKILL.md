---
name: impeccable-lite
description: 檢查與改善現有網頁的介面品質。使用者要求檢查網站、UI 健檢、無障礙、手機版、文案或上線前修飾時使用。新網站選風格用 design-md，審查程式邏輯用 ponytail-review。
---

# 介面檢查（impeccable 純文字精簡版）

1. 先看該網站自己的 CLAUDE.md、設計文件和現有 CSS。網站既有的風格與刻意的設計選擇優先，`craft-floor.md` 的禁忌清單只當建議。
2. 依需求讀**一份**，不要全讀：

| 需求 | 讀 |
|---|---|
| 健檢、找問題（預設；只出報告，不改檔） | `references/audit.md` |
| 上線前修飾 | `references/polish.md`，動手前再讀 `references/craft-floor.md` |
| 長文字、錯誤、空白狀態、多語 | `references/harden.md` |
| 手機、平板、列印版面 | `references/adapt.md` |
| 按鈕文字、說明、錯誤訊息 | `references/clarify.md` |

3. 能開瀏覽器就實際看桌面與手機寬度；不能就明說只看了原始碼。對比度要算出來，不要目測。
4. 用繁體中文報告，附檔名與行號。

## 限制

- 不安裝或執行 impeccable 的引擎、npm 套件或 hooks。
- 參考檔裡提到的 `/impeccable` 指令、偵測器或原生 App 文件在這裡都不存在，略過即可。

來源：pbakaus/impeccable 4.13.21，commit `6e7765487e0753ba4ac7fd9cd8af6b6086e7d78a`，Apache-2.0（見 `LICENSE`）。修改內容寫在各參考檔開頭。
