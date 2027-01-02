import type { Explanation } from '../../core/explain.ts';

/** 數字旁的「算法」：點開才看得到公式與代入的值。 */
export function Explain({ e, children }: { e: Explanation; children: React.ReactNode }) {
  return (
    <details className="explain">
      <summary>
        {children}
        <span className="how">算法</span>
      </summary>
      <div className="explain-body">
        <p className="formula">{e.formula}</p>
        <ul>
          {e.lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      </div>
    </details>
  );
}
