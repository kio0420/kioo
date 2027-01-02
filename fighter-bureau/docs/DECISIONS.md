# 戰機設計局：設計決策紀錄（DECISIONS）

## D001：子專案放在 kio0420/kioo 內（2027-01-02）
- 決定：依 kioo 指示放在 `kio0420/kioo/fighter-bureau/`，沿用全 repo 的 `node --test` + `tsc -p` + `tools/validate.mjs` CI 模式。
- 原因：與 `eastern-front-eve`、`rails-of-empire` 等子專案一致，不另建獨立 repo。

## D002：T02 六種史實機的校準與檢驗切分（2027-01-02）
- 決定：
  - **校準組（4 種）**：P-51D-15NA、Bf 109 G-6、Spitfire F.Mk.IX、Hurricane Mk I（涵蓋 1939–1944、美英德、低空至高空、不同辛烷值與增壓器）。
  - **檢驗組（2 種，T05 校準前不得用來調參數）**：Fw 190 A-5/A-3（氣冷星型，同時保留德方手冊與英方擄獲測試對照）、F4U-1 Corsair（美國海軍大馬力艦載機，含 Normal vs Overload 對照）。
- 原因：避免只用液冷機調參數而無法泛化到氣冷星型機，並嚴格遵守校準／檢驗分離。

## D003：來源類型明確分欄（2027-01-02）
- 決定：`schema/research.schema.json` 強制每筆來源標示 `origin_type`（`own_flight_test`、`manufacturer_guarantee`、`captured_test`、`official_summary`），避免將德方保證值、敵方擄獲測試與我方實飛報告混用。
