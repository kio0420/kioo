/**
 * 把 key 調成 value，其他未鎖定的項目按比例補足，總和維持 sum（預設 100）。
 * 鎖定的項目不動；沒有項目可以補足時維持原樣。
 */
export function allocate<K extends string>(
  current: Record<K, number>, key: K, value: number, locked: ReadonlySet<K>, sum = 100,
): Record<K, number> {
  const keys = Object.keys(current) as K[];
  const others = keys.filter((k) => k !== key && !locked.has(k));
  if (others.length === 0) return current;
  const fixed = keys.filter((k) => k !== key && locked.has(k)).reduce((sum, k) => sum + current[k], 0);
  const target = Math.min(sum - fixed, Math.max(0, Math.round(value)));
  const rest = sum - fixed - target;
  const total = others.reduce((sum, k) => sum + current[k], 0);
  const exact = others.map((k) => ({ k, value: total > 0 ? (current[k] * rest) / total : rest / others.length }));

  const next: Record<K, number> = { ...current };
  next[key] = target;
  for (const e of exact) next[e.k] = Math.floor(e.value);
  // 捨去的零頭給小數最大的項目。
  let left = rest - exact.reduce((sum, e) => sum + Math.floor(e.value), 0);
  exact.sort((a, b) => (b.value % 1) - (a.value % 1));
  for (const e of exact) {
    if (left <= 0) break;
    next[e.k] += 1;
    left -= 1;
  }
  return next;
}
