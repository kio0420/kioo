import React, { useEffect, useMemo, useState } from "react";
import type { CommandersBundle } from "./types/bundle";
import {
  MEMOIR_FILTER_OPTIONS,
  REGION_FILTER_OPTIONS,
  SORT_OPTIONS_NO_RANK,
  filterCommanders,
  getRegionZhLabel,
  sortCommandersWithoutRank,
} from "./lib/filters.js";
import { formatBattleCount, sanitizeBundleJsonText } from "./lib/model.js";
import { Silhouette } from "./components/Silhouette";
import { IntervalBar } from "./components/IntervalBar";
import { PersonnelCard } from "./components/PersonnelCard";
import { CompareView } from "./components/CompareView";
import { MethodologyView } from "./components/MethodologyView";

type TabView = "directory" | "detail" | "compare" | "methodology";

export const App: React.FC = () => {
  const [bundle, setBundle] = useState<CommandersBundle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabView>("directory");
  const [selectedId, setSelectedId] = useState<string>("Q517");
  const [compareInitA, setCompareInitA] = useState<string>("Q517");
  const [compareInitB, setCompareInitB] = useState<string>("Q33550");

  // Directory filters (no ranking sort!)
  const [regionFilter, setRegionFilter] = useState<string>("all");
  const [memoirFilter, setMemoirFilter] = useState<string>("all");
  const [keyword, setKeyword] = useState<string>("");
  const [sortId, setSortId] = useState<"region_era" | "era_asc" | "era_desc" | "name_zh">("region_era");

  useEffect(() => {
    fetch("./data/commanders_bundle.json")
      .then((res) => {
        if (!res.ok) throw new Error(`無法載入資料 (${res.status})`);
        return res.text();
      })
      .then((text) => {
        const parsed = JSON.parse(sanitizeBundleJsonText(text)) as CommandersBundle;
        setBundle(parsed);
      })
      .catch((err) => setError(String(err)));
  }, []);

  const filteredCommanders = useMemo(() => {
    if (!bundle) return [];
    const filtered = filterCommanders(bundle.commanders, {
      region: regionFilter,
      memoir: memoirFilter,
      keyword,
    });
    return sortCommandersWithoutRank(filtered, sortId);
  }, [bundle, regionFilter, memoirFilter, keyword, sortId]);

  if (error) {
    return (
      <div className="app-shell">
        <div className="verdict-banner block">資料載入失敗：{error}</div>
      </div>
    );
  }

  if (!bundle) {
    return (
      <div className="app-shell">
        <p>正在讀取 30 份將領檔案與統計基準模型…</p>
      </div>
    );
  }

  const activeCommander =
    bundle.commanders.find((c) => c.commander_id === selectedId) ?? bundle.commanders[0];

  const openDetail = (id: string) => {
    setSelectedId(id);
    setTab("detail");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const openCompareWith = (id: string) => {
    setCompareInitA(id);
    setCompareInitB(id === "Q517" ? "Q33550" : "Q517");
    setTab("compare");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="app-shell">
      <header className="site-header">
        <div>
          <h1 className="site-title">將領履歷表</h1>
          <p className="site-subtitle">
            他真的很會打，還是兵比較多？用 CDB90 戰役資料與 95% 不確定範圍檢驗「名將」頭銜（不含排行榜、不含 AI 服務）
          </p>
        </div>
        <nav className="nav-tabs" aria-label="主導覽">
          <button type="button" className={`nav-btn ${tab === "directory" ? "active" : ""}`} onClick={() => setTab("directory")}>
            名錄瀏覽（{bundle.commanders.length}）
          </button>
          <button type="button" className={`nav-btn ${tab === "detail" ? "active" : ""}`} onClick={() => setTab("detail")}>
            人事卡：{activeCommander.name_zh}
          </button>
          <button type="button" className={`nav-btn ${tab === "compare" ? "active" : ""}`} onClick={() => setTab("compare")}>
            兩人比較
          </button>
          <button type="button" className={`nav-btn ${tab === "methodology" ? "active" : ""}`} onClick={() => setTab("methodology")}>
            方法與限制
          </button>
        </nav>
      </header>

      <div className="notice-bar">
        <strong>資料與模型誠實聲明：</strong>本系統不提供單一總排名；所有分數一律附 95% 不確定範圍，兩條橫線重疊即不可區分高低。
        基底資料 CDB90 共 {bundle.meta.dataset_summary.total_battles} 場陸戰，其中{" "}
        <strong>{bundle.meta.dataset_summary.western_theater_pct}% 位於歐美戰區</strong>、
        <strong>{bundle.meta.dataset_summary.ww1_ww2_pct}% 集中於一二戰</strong>；且樣本外驗證顯示加入工事與地形並未穩定優於「只看兵力比」。
      </div>

      {tab === "directory" && (
        <main>
          <div className="filter-panel">
            <div className="field-group">
              <label htmlFor="filter-region">戰區篩選</label>
              <select id="filter-region" value={regionFilter} onChange={(e) => setRegionFilter(e.target.value)}>
                {REGION_FILTER_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>{opt.label}</option>
                ))}
              </select>
            </div>
            <div className="field-group">
              <label htmlFor="filter-memoir">回憶錄標示</label>
              <select id="filter-memoir" value={memoirFilter} onChange={(e) => setMemoirFilter(e.target.value)}>
                {MEMOIR_FILTER_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>{opt.label}</option>
                ))}
              </select>
            </div>
            <div className="field-group">
              <label htmlFor="filter-sort">排列方式（不提供分數排行）</label>
              <select id="filter-sort" value={sortId} onChange={(e) => setSortId(e.target.value as typeof sortId)}>
                {SORT_OPTIONS_NO_RANK.map((opt) => (
                  <option key={opt.id} value={opt.id}>{opt.label}</option>
                ))}
              </select>
            </div>
            <div className="field-group">
              <label htmlFor="filter-keyword">搜尋姓名／所屬／戰役</label>
              <input
                id="filter-keyword"
                type="text"
                placeholder="例：拿破崙、沖繩、Alamein"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
              />
            </div>
          </div>

          <div style={{ marginBottom: 10, fontSize: "0.85rem", color: "#525951" }}>
            顯示 {filteredCommanders.length} / {bundle.commanders.length} 份已故將領檔案（點擊任一卡片檢視完整戰役點圖與罪行／爭議紀錄）
          </div>

          <div className="directory-grid">
            {filteredCommanders.map((cmd) => (
              <div
                key={cmd.commander_id}
                className="mini-card"
                role="button"
                tabIndex={0}
                onClick={() => openDetail(cmd.commander_id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    openDetail(cmd.commander_id);
                  }
                }}
              >
                <div className="mini-card-head">
                  <Silhouette label={cmd.name_zh} />
                  <div>
                    <h3 className="mini-name">{cmd.name_zh}</h3>
                    <div className="mini-en">{cmd.name_en}</div>
                    <div className="mini-meta">
                      <span className="mono">{cmd.birth_year}–{cmd.death_year}</span> ・ {getRegionZhLabel(cmd.region_group)} ・ n=
                      <span className="mono">{formatBattleCount(cmd.effective_battles)}</span>
                    </div>
                  </div>
                </div>

                <IntervalBar
                  compact
                  rows={[
                    {
                      id: cmd.commander_id,
                      label: cmd.name_zh,
                      n: cmd.effective_battles,
                      shrunk: cmd.shrunk_mean,
                      ciLow: cmd.ci_low,
                      ciHigh: cmd.ci_high,
                    },
                  ]}
                />

                <div className="stamp-row">
                  {cmd.low_sample_warning && <span className="stamp stamp-amber">低樣本 (n&lt;5)</span>}
                  {cmd.post_war_fate.wrote_memoirs && <span className="stamp stamp-amber">寫過回憶錄</span>}
                  {cmd.war_crimes_and_controversies.has_documented_record ? (
                    <span className="stamp stamp-crimson">罪行／爭議 {cmd.war_crimes_and_controversies.items.length} 項</span>
                  ) : (
                    <span className="stamp stamp-muted">查無罪行紀錄</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </main>
      )}

      {tab === "detail" && (
        <PersonnelCard
          commander={activeCommander}
          meta={bundle.meta}
          onBack={() => setTab("directory")}
          onCompareWith={openCompareWith}
        />
      )}

      {tab === "compare" && (
        <CompareView
          commanders={bundle.commanders}
          meta={bundle.meta}
          initialA={compareInitA}
          initialB={compareInitB}
          onSelectCommander={openDetail}
        />
      )}

      {tab === "methodology" && <MethodologyView meta={bundle.meta} />}
    </div>
  );
};
