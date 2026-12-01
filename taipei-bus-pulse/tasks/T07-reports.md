# T07 分析報告

**目標**：用一個指令產出能直接回答研究問題的報告。

**相依**：T06

**會動到的檔案**：`src/tbp/analysis/`、`src/tbp/cli.py`（只實作 `report`）、`notebooks/`（新增）、`tests/analysis/`

## 規格
1. `uv run tbp report --from YYYY-MM-DD --to YYYY-MM-DD [--route 307] --out reports/`，產出：
   - `summary.md`：資料涵蓋期間、收集完整度（fetch_log 成功率、資料缺口時段）、總車次。
   - `eta_accuracy.csv` + 摘要：依 horizon 的 MAE、中位數誤差、P90 絕對誤差；誤差最大的 10 條路線；依小時的誤差。
   - `reliability.csv` + 摘要：各路線實際班距中位數 vs 公告班距、bunching 比例、gap 比例；最不穩定的 10 條路線。
   - `slow_segments.csv`：尖峰時段速度最慢的 20 個站間路段（附站名）。
   - 圖表（matplotlib，存 PNG）：ETA 誤差依 horizon 的箱型圖、bunching 比例依小時的折線圖。
2. 所有數字都要附樣本數；樣本數 < 30 的組別標示「樣本不足」，不要排進前 10 名。
3. `notebooks/01_explore.ipynb`：示範怎麼用 DuckDB 連上 views、做幾個基本查詢，給之後自己做研究的人當起點。
4. 新增開發相依 `matplotlib`；notebook 相依放在 optional group `notebook`。

## 驗收條件
- [ ] 用合成的 derived 資料測試，報告所有檔案都會產生，數字和手算結果一致
- [ ] 樣本不足的組別不會出現在排名中
- [ ] 指定範圍沒有資料時，輸出清楚的訊息而不是 crash
- [ ] pytest / ruff / mypy 通過

## 不要做
- 不要改 derive 的邏輯；發現問題時寫進完成報告。
