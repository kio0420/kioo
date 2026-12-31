import { useEffect, useState } from 'react';
import type { OutputSegment } from '../../core/types.ts';
import type { DictStatus, EngineMode } from '../hooks/useRescueEngine.ts';
import { CandidatePopover } from './CandidatePopover.tsx';
import { ZhuyinRuby } from './ZhuyinRuby.tsx';

interface OutputPanelProps {
  mode: EngineMode;
  dictStatus: DictStatus;
  segments: readonly OutputSegment[];
  outputText: string;
  encodedOutput: string;
  showRuby: boolean;
  onToggleRuby: () => void;
  onSelectCandidate: (segmentId: string, candidateText: string) => void;
  onSplitSegment: (segmentId: string) => void;
  onUseAsInput: (text: string) => void;
}

export function OutputPanel({
  mode,
  dictStatus,
  segments,
  outputText,
  encodedOutput,
  showRuby,
  onToggleRuby,
  onSelectCandidate,
  onSplitSegment,
  onUseAsInput,
}: OutputPanelProps) {
  const [activeSegmentId, setActiveSegmentId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const isDecode = mode === 'decode';
  const copyPayload = isDecode ? outputText : encodedOutput;
  const hasOutput = copyPayload.length > 0;

  // Close popover when segments reset and active id disappears
  useEffect(() => {
    if (activeSegmentId && !segments.some((s) => s.id === activeSegmentId)) {
      setActiveSegmentId(null);
    }
  }, [segments, activeSegmentId]);

  const handleCopy = async () => {
    if (!hasOutput) return;
    try {
      await navigator.clipboard.writeText(copyPayload);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback for environments without navigator.clipboard permission
      const ta = document.createElement('textarea');
      ta.value = copyPayload;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const lowConfidenceCount = segments.filter((s) => s.hasLowConfidence).length;
  const convertedCount = segments.filter((s) => s.type === 'CONVERTED').length;

  return (
    <section className="panel" aria-labelledby="output-panel-label">
      <div className="panel-header">
        <div className="panel-heading">
          <h2 id="output-panel-label" className="panel-label">
            {isDecode ? '還原結果' : '大千鍵位編碼'}
          </h2>
          <span className="panel-hint">
            {isDecode
              ? '點擊任一詞彙可更換同音字或拆成單字微調'
              : '可複製亂碼或切換回正向模式測試還原'}
          </span>
        </div>

        <div className="panel-actions">
          {isDecode ? (
            <button
              id="btn-toggle-ruby"
              type="button"
              className={`btn btn-tertiary ${showRuby ? 'btn-tertiary--active' : ''}`}
              aria-pressed={showRuby}
              onClick={onToggleRuby}
            >
              {showRuby ? '隱藏注音' : '顯示注音'}
            </button>
          ) : (
            <button
              id="btn-roundtrip-test"
              type="button"
              className="btn btn-tertiary"
              disabled={!hasOutput}
              onClick={() => onUseAsInput(encodedOutput)}
            >
              送回正向還原測試
            </button>
          )}
          <button
            id="btn-copy-output"
            type="button"
            className="btn btn-primary"
            disabled={!hasOutput}
            onClick={() => void handleCopy()}
          >
            {copied ? '已複製 ✓' : '一鍵複製'}
          </button>
        </div>
      </div>

      <div className="output-stage" aria-live="polite">
        {dictStatus === 'loading' && !hasOutput ? (
          <div className="output-empty">正在載入本機繁體詞庫，完成後將自動還原…</div>
        ) : !hasOutput ? (
          <div className="output-empty">
            {isDecode
              ? '在上方貼上大千注音亂碼，或點選任一範例立即試用。'
              : '在上方輸入繁體中文，即會顯示對應的大千注音鍵位字串。'}
          </div>
        ) : isDecode ? (
          <div className={`token-stream ${showRuby ? 'token-stream--ruby' : ''}`}>
            {segments.map((seg) => {
              if (seg.type === 'PASSTHROUGH') {
                if (seg.selectedText.includes('\n')) {
                  const parts = seg.selectedText.split('\n');
                  return parts.map((part, idx) => (
                    <span key={`${seg.id}-nl-${idx}`} style={{ display: 'contents' }}>
                      {part && <span className="token-passthrough">{part}</span>}
                      {idx < parts.length - 1 && <span className="token-newline" aria-hidden="true" />}
                    </span>
                  ));
                }
                return (
                  <span key={seg.id} className="token-passthrough">
                    {seg.selectedText}
                  </span>
                );
              }

              const isActive = activeSegmentId === seg.id;
              const isUnknown = seg.type === 'UNKNOWN';
              const hasMenu = seg.candidates.length > 0 || seg.zhuyinSeq.length > 1;

              return (
                <span key={seg.id} className="token-wrap">
                  <button
                    type="button"
                    className={[
                      'token-btn',
                      isActive ? 'token-btn--active' : '',
                      seg.hasLowConfidence && !isUnknown ? 'token-btn--low' : '',
                      isUnknown ? 'token-btn--unknown' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    aria-expanded={isActive}
                    aria-haspopup="listbox"
                    title={
                      seg.zhuyinSeq.length > 0
                        ? `${seg.zhuyinSeq.join(' ')}（${seg.rawKeys}）`
                        : `無法辨識（${seg.rawKeys}）`
                    }
                    onClick={() => {
                      if (!hasMenu) return;
                      setActiveSegmentId(isActive ? null : seg.id);
                    }}
                  >
                    <ZhuyinRuby
                      text={seg.selectedText}
                      zhuyinSeq={seg.zhuyinSeq}
                      showRuby={showRuby}
                    />
                  </button>

                  {isActive && (
                    <CandidatePopover
                      segment={seg}
                      onSelect={(candText) => {
                        onSelectCandidate(seg.id, candText);
                        setActiveSegmentId(null);
                      }}
                      onSplit={() => {
                        onSplitSegment(seg.id);
                        setActiveSegmentId(null);
                      }}
                      onClose={() => setActiveSegmentId(null)}
                    />
                  )}
                </span>
              );
            })}
          </div>
        ) : (
          <pre id="reverse-output-text" className="reverse-output">
            {encodedOutput}
          </pre>
        )}
      </div>

      <div className="output-footer">
        <div className="legend-group">
          {isDecode ? (
            <>
              <span className="legend-item">
                <span className="legend-swatch" aria-hidden="true" />
                虛線底線代表系統自動補一聲或低信心猜測，建議點擊確認
              </span>
              {lowConfidenceCount > 0 && <span>待確認片段：{lowConfidenceCount}</span>}
            </>
          ) : (
            <span>空白鍵代表大千一聲；可在上方「設定」切換是否省略一聲空白鍵</span>
          )}
        </div>
        <span>
          {isDecode ? `已還原 ${convertedCount} 個詞彙・${[...outputText].length} 字` : `${encodedOutput.length} 鍵`}
        </span>
      </div>
    </section>
  );
}
