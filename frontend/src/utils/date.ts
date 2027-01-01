/** Formats a local Date as YYYY-MM-DD in the device's local timezone. */
export function getLocalTodayIso(now: Date = new Date()): string {
  const y = String(now.getFullYear());
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Picks the trip day matching todayIso, falling back to Day 1 or null when empty. */
export function resolveTodayOrFirstDay<T extends { id: string; date: string }>(
  days: readonly T[],
  todayIso: string = getLocalTodayIso(),
): T | null {
  return days.find((d) => d.date === todayIso) ?? days[0] ?? null;
}
