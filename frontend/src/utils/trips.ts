import type { TripStatus, TripSummary } from "../api/trips";

export interface GroupedTrips {
  upcoming: TripSummary[];
  draft: TripSummary[];
  past: TripSummary[];
}

const MONTH_DAY_FMT = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const FULL_DATE_FMT = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

export function getLocalTodayIso(now: Date = new Date()): string {
  const y = String(now.getFullYear());
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function classifyTripStatus(
  trip: Pick<TripSummary, "start_date" | "end_date" | "status">,
  todayStr: string = getLocalTodayIso(),
): TripStatus {
  if (trip.start_date && trip.end_date) {
    return trip.end_date >= todayStr ? "upcoming" : "past";
  }
  return !trip.start_date && !trip.end_date ? "draft" : trip.status;
}

export function groupTripsByStatus(
  trips: readonly TripSummary[],
  todayStr: string = getLocalTodayIso(),
): GroupedTrips {
  const grouped: GroupedTrips = { upcoming: [], draft: [], past: [] };
  for (const trip of trips) {
    grouped[classifyTripStatus(trip, todayStr)].push(trip);
  }
  grouped.upcoming.sort(
    (a, b) =>
      (a.start_date ?? "").localeCompare(b.start_date ?? "") ||
      (a.end_date ?? "").localeCompare(b.end_date ?? "") ||
      b.updated_at.localeCompare(a.updated_at) ||
      a.id.localeCompare(b.id),
  );
  grouped.past.sort(
    (a, b) =>
      (b.end_date ?? "").localeCompare(a.end_date ?? "") ||
      (b.start_date ?? "").localeCompare(a.start_date ?? "") ||
      b.updated_at.localeCompare(a.updated_at) ||
      a.id.localeCompare(b.id),
  );
  grouped.draft.sort(
    (a, b) => b.updated_at.localeCompare(a.updated_at) || b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id),
  );
  return grouped;
}

function parseUtcDate(isoDate: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  return match ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))) : null;
}

export function formatTripDateRange(startDate: string | null, endDate: string | null): string {
  if (!startDate || !endDate) return "Draft (no dates)";
  const start = parseUtcDate(startDate);
  const end = parseUtcDate(endDate);
  if (!start || !end) return `${startDate} – ${endDate}`;
  if (startDate === endDate) return FULL_DATE_FMT.format(start);
  return start.getUTCFullYear() === end.getUTCFullYear()
    ? `${MONTH_DAY_FMT.format(start)} – ${FULL_DATE_FMT.format(end)}`
    : `${FULL_DATE_FMT.format(start)} – ${FULL_DATE_FMT.format(end)}`;
}

export const formatCount = (count: number, singular: string, plural = `${singular}s`) =>
  `${count} ${count === 1 ? singular : plural}`;
