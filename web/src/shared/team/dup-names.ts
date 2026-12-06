// 同畫面範圍內 >= 2 位同名才加灰底短代碼（照舊版 dupNameSet / isDupIn）
export function nameKey(name?: string | null): string {
  return String(name ?? '')
    .trim()
    .toLowerCase();
}

export function dupNameSet<T extends { name?: string | null; memberType?: string; status?: unknown }>(
  list: T[],
): Set<string> {
  const seen = new Map<string, number>();
  for (const p of list) {
    if (p.status === 'disabled' || p.memberType === 'all') continue;
    const k = nameKey(p.name);
    if (!k) continue;
    seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  const dups = new Set<string>();
  for (const [k, n] of seen) {
    if (n >= 2) dups.add(k);
  }
  return dups;
}

export function isDupIn(
  p: { name?: string | null; shortCode?: string | null } | null | undefined,
  dups: Set<string>,
): boolean {
  return !!(p?.shortCode && dups.has(nameKey(p.name)));
}
