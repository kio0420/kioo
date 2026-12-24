# 資料缺口

| 項目 | 現況 | 處理 |
|---|---|---|
| 清代臺北至新竹段完工年 | SPEC 說有 1893、1894 兩說。目前只找到 1893：[東海大學圖書館館刊第 55 期](https://dcollection.lib.thu.edu.tw/wp-content/uploads/2024/12/02-%E9%A4%A8%E5%88%8A55%E6%9C%9F46-62%E5%91%A8%E5%BF%97%E4%BB%81.pdf)第 48 頁註 1「光緒 19 年（1893），方才完工臺北新竹段」；[nippon.com](https://www.nippon.com/hk/column/g00517/)寫新竹車站 1893 年 10 月 30 日開始營運。**還沒找到寫 1894 的來源**（2026-12-24 查閱） ；臺鐵[路線修築沿革](https://data.gov.tw/dataset/77240)也寫 1893 通車 | T04 續查；找不到就只記 1893 |
| 現代臺鐵路線幾何（A 級） | SPEC 指定的[資料集 73220](https://data.gov.tw/dataset/73220)「臺灣鐵路」，2026-12-24 下載到的是捷運檔（`MRT_1151110`，413 筆），與[73222](https://data.gov.tw/dataset/73222)「捷運」逐位元組相同。國土測繪中心圖資 e 商城從開發環境連不上 | 取得正確的 SHP（欄位應有 `RAILID`、`RAILNAME`、`RAILTYPE`）後，用 `etl/convert_ogdl.py lines` 轉換 |
| 同上，備用來源 | 交通部 PTX 的 `v2/Rail/TRA/Shape` 有臺鐵 12 條線的線形，但**查不到授權條文** | 確認授權前不放進 repo |

## T04 可用的線索

- 臺鐵公司[路線修築沿革（77240）](https://data.gov.tw/dataset/77240)，政府資料開放授權第 1 版：逐段列出建築年份、通車年份與部分拆除日期。
- 臺鐵公司[鐵路里程（6999）](https://data.gov.tw/dataset/6999)，同授權：各站營業里程，可供 T15 比對。
