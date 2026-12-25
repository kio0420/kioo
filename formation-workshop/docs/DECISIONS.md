# 決定紀錄

| 日期 | 決定 | 理由 | 誰決定 |
|---|---|---|---|
| 2026-12-24 | 程式放在 kio0420/kioo 的 `formation-workshop/`，不另開 repo | 和其他專案一起放 | kioo |
| 2026-12-25 | T01 模型定稿（docs/MODEL.md），含 4.7 需求轉嫁 | 沒有需求轉嫁時，缺火力、偵察、防空幾乎沒有代價（MODEL.md 7.4） | kioo |
| 2026-12-25 | 評分改用「專責、兼任、無關」分類再查表；只帶自衛武器的組件固守記 1 級 | 兩人評分測試 85/90 格相同，差異都來自自保規則（MODEL.md 3.2） | T01 |
| 2026-12-25 | schema 增加 `role_breakdown`、`self_defense_only`、`no_dedicated_equipment`、`exposure`、`carry_hours`、`carry_extra`、`rating_notes`、`manning`、`supersedes`、情境 `status`、並排比較檔 | 公式需要；CI 可由人員分組重算等級 | T01、T03 |
| 2026-12-25 | 驗證程式自己寫，不加 ajv 等套件 | 不增加相依套件 | T03 |
