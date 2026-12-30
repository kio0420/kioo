import { useState } from 'react';
import { InputPanel } from './components/InputPanel.tsx';
import { OutputPanel } from './components/OutputPanel.tsx';
import { useRescueEngine } from './hooks/useRescueEngine.ts';

const INITIAL_DEMO = '5k4j3ek7nj04u03nj04z83a87';

export function App() {
  const engine = useRescueEngine(INITIAL_DEMO);
  const [showRuby, setShowRuby] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const handleModeSwitch = (nextMode: 'decode' | 'encode') => {
    if (nextMode === engine.mode) return;
    // Carry over the current output into the opposite mode for seamless round-trip testing
    if (nextMode === 'encode' && engine.outputText) {
      engine.setInput(engine.outputText);
    } else if (nextMode === 'decode' && engine.encodedOutput) {
      engine.setInput(engine.encodedOutput);
    }
    engine.setMode(nextMode);
  };

  return (
    <div className="app-shell">
      <div className="utility-bar">
        <div className="utility-bar-inner">
          <a className="utility-back" href="../">
            ← 返回 kioo 站台總覽
          </a>
          <div className="utility-meta">
            <span>純前端離線運作・Zero-Backend</span>
            <span>
              <span
                className={`status-dot ${
                  engine.dictStatus === 'loading'
                    ? 'status-dot--loading'
                    : engine.dictStatus === 'error'
                      ? 'status-dot--error'
                      : ''
                }`}
                aria-hidden="true"
              />
              {engine.dictStatus === 'ready'
                ? '詞庫已就緒（已快取）'
                : engine.dictStatus === 'loading'
                  ? `載入詞庫 ${Math.round(engine.loadProgress * 100)}%`
                  : '詞庫載入失敗'}
            </span>
          </div>
        </div>
      </div>

      <header className="top-nav">
        <div className="top-nav-inner">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true">
              注
            </span>
            <div>
              <span className="brand-title">Zhuyin Rescue</span>
              <span className="brand-sub">大千注音亂碼還原器</span>
            </div>
          </div>

          <div className="nav-controls">
            <div className="mode-tabs" role="tablist" aria-label="轉換模式">
              <button
                id="tab-decode"
                type="button"
                role="tab"
                aria-selected={engine.mode === 'decode'}
                className={`mode-tab ${engine.mode === 'decode' ? 'mode-tab--active' : ''}`}
                onClick={() => handleModeSwitch('decode')}
              >
                正向還原
              </button>
              <button
                id="tab-encode"
                type="button"
                role="tab"
                aria-selected={engine.mode === 'encode'}
                className={`mode-tab ${engine.mode === 'encode' ? 'mode-tab--active' : ''}`}
                onClick={() => handleModeSwitch('encode')}
              >
                反向編碼
              </button>
            </div>

            <button
              id="btn-settings"
              type="button"
              className={`settings-toggle ${settingsOpen ? 'settings-toggle--open' : ''}`}
              aria-expanded={settingsOpen}
              aria-controls="settings-panel"
              onClick={() => setSettingsOpen((v) => !v)}
            >
              設定
            </button>
          </div>
        </div>
      </header>

      {settingsOpen && (
        <section id="settings-panel" className="settings-band" aria-label="解碼與快取設定">
          <div className="settings-band-inner">
            <label className="setting-item">
              <input
                id="opt-preserve-english"
                type="checkbox"
                checked={engine.preserveEnglish}
                onChange={(e) => engine.setPreserveEnglish(e.target.checked)}
              />
              <span>中英混打保留英文與數字</span>
            </label>

            <label className="setting-item setting-range">
              <span>長詞優先權重 α</span>
              <input
                id="opt-alpha"
                type="range"
                min="0"
                max="5"
                step="0.5"
                value={engine.alpha}
                onChange={(e) => engine.setAlpha(Number.parseFloat(e.target.value))}
              />
              <span className="setting-value">{engine.alpha.toFixed(1)}</span>
            </label>

            <label className="setting-item">
              <input
                id="opt-omit-tone1"
                type="checkbox"
                checked={engine.omitTone1Space}
                onChange={(e) => engine.setOmitTone1Space(e.target.checked)}
              />
              <span>反向編碼省略一聲空白鍵</span>
            </label>

            <button
              id="btn-clear-cache"
              type="button"
              className="btn btn-tertiary"
              onClick={() => engine.reloadDictionary(true)}
            >
              清除快取並重新載入詞庫
            </button>
          </div>
        </section>
      )}

      <main className="main-content">
        <div className="hero-header">
          <div>
            <h1 className="hero-title">大千注音亂碼還原器</h1>
            <p className="hero-desc">
              把忘記切換輸入法打出的一串英數亂碼，透過音節動態規劃切分與 DAG + Viterbi 詞庫選字，即時還原為可點擊替換同音字的繁體中文。
            </p>
          </div>
        </div>

        {engine.dictStatus === 'loading' && (
          <div className="load-bar-wrap" role="progressbar" aria-valuenow={Math.round(engine.loadProgress * 100)} aria-valuemin={0} aria-valuemax={100}>
            <div className="load-bar-head">
              <span>首次載入繁體注音詞庫（完成後自動快取於本機瀏覽器）</span>
              <span>{Math.round(engine.loadProgress * 100)}%</span>
            </div>
            <div className="load-bar-track">
              <div className="load-bar-fill" style={{ width: `${Math.round(engine.loadProgress * 100)}%` }} />
            </div>
          </div>
        )}

        {engine.dictStatus === 'error' && (
          <div className="error-banner" role="alert">
            <span>{engine.dictError ?? '無法載入詞庫檔案，請重新嘗試。'}</span>
            <button
              type="button"
              className="btn btn-tertiary"
              onClick={() => engine.reloadDictionary(false)}
            >
              重試
            </button>
          </div>
        )}

        <div className="workbench">
          <InputPanel
            mode={engine.mode}
            value={engine.input}
            onChange={engine.setInput}
            onClear={() => engine.setInput('')}
            onSelectSample={(sample) => engine.setInput(sample)}
          />

          <OutputPanel
            mode={engine.mode}
            dictStatus={engine.dictStatus}
            segments={engine.segments}
            outputText={engine.outputText}
            encodedOutput={engine.encodedOutput}
            showRuby={showRuby}
            onToggleRuby={() => setShowRuby((v) => !v)}
            onSelectCandidate={engine.selectCandidate}
            onSplitSegment={engine.splitSegment}
            onUseAsInput={(raw) => {
              engine.setInput(raw);
              engine.setMode('decode');
            }}
          />
        </div>

        <section className="info-grid" aria-label="核心能力說明">
          <article className="info-tile">
            <p className="info-tile-eyebrow">Stage 1 · 混打保留</p>
            <h3 className="info-tile-title">不誤傷英文、網址與數字</h3>
            <p className="info-tile-body">
              自動識別大寫與常見英文單字、網址、Email 與純數字；<code className="inline-code">, . / ; -</code> 則依相鄰聲母介音決定視為注音韻母或標點。
            </p>
          </article>

          <article className="info-tile">
            <p className="info-tile-eyebrow">Stage 3 · 音節切分</p>
            <h3 className="info-tile-title">漏打一聲空白鍵也能補救</h3>
            <p className="info-tile-body">
              透過一維動態規劃比對 1,394 個國語合法音節與聲母→介音→韻母→聲調嚴格順序，自動補上一聲並以虛線底線提醒確認。
            </p>
          </article>

          <article className="info-tile">
            <p className="info-tile-eyebrow">Stage 4 · 智慧選字</p>
            <h3 className="info-tile-title">點擊替換與拆字微調</h3>
            <p className="info-tile-body">
              DAG + Viterbi 結合對數詞頻與長詞獎勵選出最通順詞彙；點擊任一詞即可用方向鍵或數字鍵 1–9 替換同音字，或拆為單字逐字微調。
            </p>
          </article>
        </section>
      </main>

      <footer className="site-footer">
        <div className="site-footer-inner">
          <div>
            <p className="footer-title">Zhuyin Rescue — 大千注音亂碼還原器</p>
            <p className="footer-note">
              所有轉換皆在瀏覽器本機運算，輸入文字不會上傳至任何伺服器。詞庫資料衍生自開源專案新酷音（libchewing v0.8.5，LGPL-2.1）。
            </p>
          </div>
          <div className="footer-links">
            <a href="../">kioo 站台總覽</a>
            <a href="https://github.com/chewing/libchewing" target="_blank" rel="noreferrer">
              libchewing 詞庫來源
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
export default App;
