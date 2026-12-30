import { useEffect, useRef, useState } from 'react';
import type { OutputSegment } from '../../core/types.ts';

interface CandidatePopoverProps {
  segment: OutputSegment;
  onSelect: (candidateText: string) => void;
  onSplit: () => void;
  onClose: () => void;
}

export function CandidatePopover({
  segment,
  onSelect,
  onSplit,
  onClose,
}: CandidatePopoverProps) {
  const initialIdx = Math.max(
    0,
    segment.candidates.findIndex((c) => c.text === segment.selectedText),
  );
  const [highlightIdx, setHighlightIdx] = useState(initialIdx);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    popoverRef.current?.focus();
  }, []);

  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [onClose]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const count = segment.candidates.length;
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (count === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((i) => (i + 1) % count);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((i) => (i - 1 + count) % count);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = segment.candidates[highlightIdx];
      if (chosen) onSelect(chosen.text);
    } else if (/^[1-9]$/.test(e.key)) {
      const idx = Number.parseInt(e.key, 10) - 1;
      if (idx < count) {
        e.preventDefault();
        onSelect(segment.candidates[idx].text);
      }
    }
  };

  const canSplit = segment.zhuyinSeq.length > 1;

  return (
    <div
      ref={popoverRef}
      className="popover"
      role="dialog"
      aria-label={`替換「${segment.selectedText}」的同音候選詞`}
      tabIndex={-1}
      onKeyDown={handleKeyDown}
    >
      <div className="popover-head">
        <span className="popover-zhuyin">{segment.zhuyinSeq.join(' ') || '未知片段'}</span>
        <span className="popover-raw" title="原始按鍵">
          {segment.rawKeys}
        </span>
      </div>

      {segment.candidates.length > 0 ? (
        <ul className="popover-list" role="listbox" aria-label="同音候選清單">
          {segment.candidates.map((cand, idx) => {
            const isSelected = cand.text === segment.selectedText;
            const isHighlighted = idx === highlightIdx;
            return (
              <li key={`${cand.text}-${idx}`} role="presentation">
                <button
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={[
                    'popover-option',
                    isSelected ? 'popover-option--selected' : '',
                    isHighlighted && !isSelected ? 'popover-option--highlighted' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  onMouseEnter={() => setHighlightIdx(idx)}
                  onClick={() => onSelect(cand.text)}
                >
                  <span className="popover-option-left">
                    <span className="popover-index">{idx + 1}</span>
                    <span>{cand.text}</span>
                  </span>
                  {isSelected && (
                    <span className="popover-check" aria-hidden="true">
                      ✓
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <div style={{ padding: '10px 12px', fontSize: '13px', color: 'var(--ink-muted)' }}>
          無同音候選詞
        </div>
      )}

      {canSplit && (
        <div className="popover-footer">
          <button
            type="button"
            className="popover-split-btn"
            onClick={onSplit}
          >
            拆成 {segment.zhuyinSeq.length} 個單字微調
          </button>
        </div>
      )}
    </div>
  );
}
