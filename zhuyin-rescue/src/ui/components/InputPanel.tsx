import type { EngineMode } from '../hooks/useRescueEngine.ts';

export interface SamplePreset {
  label: string;
  value: string;
}

export const DECODE_SAMPLES: readonly SamplePreset[] = [
  { label: '標準長句', value: '5k4j3ek7nj04u03nj04z83a87' },
  { label: '中英混打', value: '5k4 API nj04u03nj04z83a87' },
  { label: '漏打一聲空白', value: 'j;4ru4fu,cj04gjbj4z83283tju2joxj04a83yk3ak7104' },
  { label: '網址與標點', value: 'su3cl3,5k4 https://example.com 2026' },
];

export const ENCODE_SAMPLES: readonly SamplePreset[] = [
  { label: '演算法問句', value: '這五個算演算法嗎' },
  { label: '忘記切輸入法', value: '忘記切換輸入法怎麼辦' },
  { label: '中英混打', value: '這個 API 可以直接離線運作' },
];

interface InputPanelProps {
  mode: EngineMode;
  value: string;
  onChange: (value: string) => void;
  onClear: () => void;
  onSelectSample: (value: string) => void;
}

export function InputPanel({
  mode,
  value,
  onChange,
  onClear,
  onSelectSample,
}: InputPanelProps) {
  const isDecode = mode === 'decode';
  const samples = isDecode ? DECODE_SAMPLES : ENCODE_SAMPLES;

  return (
    <section className="panel" aria-labelledby="input-panel-label">
      <div className="panel-header">
        <div className="panel-heading">
          <h2 id="input-panel-label" className="panel-label">
            {isDecode ? '輸入大千注音亂碼' : '輸入繁體中文'}
          </h2>
          <span className="panel-hint">
            {isDecode ? '貼上未切換輸入法打出的字元，系統自動即時還原' : '即時轉換為對應的大千注音鍵位序列'}
          </span>
        </div>

        <div className="panel-actions">
          <button
            id="btn-insert-default-sample"
            type="button"
            className="btn btn-tertiary"
            onClick={() => onSelectSample(samples[0].value)}
          >
            代入範例
          </button>
          <button
            id="btn-clear-input"
            type="button"
            className="btn btn-tertiary"
            onClick={onClear}
            disabled={value.length === 0}
          >
            清空
          </button>
        </div>
      </div>

      <div className="input-body">
        <textarea
          id="rescue-input"
          className={`input-textarea ${isDecode ? '' : 'input-textarea--zh'}`}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={
            isDecode
              ? '貼上亂碼，例如：5k4j3ek7nj04u03nj04z83a87 或 5k4 API nj04u03nj04z83a87'
              : '輸入繁體中文，例如：忘記切換輸入法怎麼辦'
          }
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          aria-label={isDecode ? '大千注音亂碼輸入框' : '繁體中文輸入框'}
        />
      </div>

      <div className="input-footer">
        <div className="sample-strip" role="group" aria-label="快速範例">
          <span className="sample-label">範例：</span>
          {samples.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className="sample-chip"
              onClick={() => onSelectSample(preset.value)}
            >
              {preset.label}
            </button>
          ))}
        </div>
        <span>{value.length} 字元</span>
      </div>
    </section>
  );
}
