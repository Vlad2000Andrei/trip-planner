import { arrayMove } from "@dnd-kit/sortable";
import type { DayStop, DayWithStops, TravelMode, UpdateDayRequest, UpdateDayStopRequest } from "../api/days";
import type { Place } from "../api/places";

export const TRAVEL_MODES: readonly TravelMode[] = ["walk", "bike", "drive", "transit"];
export const TRAVEL_MODE_LABELS: Record<TravelMode, string> = { walk: "Walk", bike: "Bike", drive: "Drive", transit: "Transit" };

const MAX_DAY_TITLE_CHARS = 200;
const MAX_NOTES_CHARS = 2000;
const DAY_TAB_FMT = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function formatDayTabDate(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  return m ? DAY_TAB_FMT.format(new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))) : isoDate;
}

export function reorderStopList(stops: readonly DayStop[], activeId: string, overId: string): DayStop[] | null {
  if (activeId === overId) return null;
  const oldIdx = stops.findIndex((s) => s.id === activeId);
  const newIdx = stops.findIndex((s) => s.id === overId);
  if (oldIdx < 0 || newIdx < 0) return null;
  return arrayMove([...stops], oldIdx, newIdx).map((stop, position) => ({ ...stop, position }));
}

export const addStopToDay = (day: DayWithStops, stop: DayStop): DayWithStops =>
  day.stops.some((s) => s.id === stop.id)
    ? day
    : { ...day, stops: [...day.stops, stop].sort((a, b) => a.position - b.position) };

export const addStopToPlaces = (
  places: readonly Place[],
  day: Pick<DayWithStops, "id" | "date" | "day_number">,
  stop: DayStop,
): Place[] =>
  places.map((p) => {
    if (p.id !== stop.place_id || p.scheduled_days.some((d) => d.stop_id === stop.id)) return p;
    const next = [...p.scheduled_days, { day_id: day.id, date: day.date, day_number: day.day_number, stop_id: stop.id }]
      .sort((a, b) => a.day_number - b.day_number || a.date.localeCompare(b.date));
    return { ...p, scheduled_days: next };
  });

export const removeStopFromDay = (day: DayWithStops, stopId: string): DayWithStops => ({
  ...day,
  stops: day.stops.filter((s) => s.id !== stopId).map((s, position) => ({ ...s, position })),
});

export const removeStopFromPlaces = (places: readonly Place[], stopId: string): Place[] =>
  places.map((p) =>
    p.scheduled_days.some((d) => d.stop_id === stopId)
      ? { ...p, scheduled_days: p.scheduled_days.filter((d) => d.stop_id !== stopId) }
      : p,
  );

export interface StopEditValues {
  startTime: string; durationMin: string; travelModeToNext: TravelMode | ""; notes: string;
}
export type StopEditErrors = Partial<Record<"startTime" | "durationMin" | "notes", string>>;

export function validateStopEditForm(v: StopEditValues): { errors: StopEditErrors; payload: UpdateDayStopRequest | null } {
  const errors: StopEditErrors = {};
  const startRaw = v.startTime.trim();
  if (startRaw && !TIME_RE.test(startRaw)) errors.startTime = "Use 24h HH:MM (00:00–23:59).";

  const durRaw = v.durationMin.trim();
  let durationMin: number | null = null;
  if (durRaw) {
    const n = Number(durRaw);
    if (!/^\d+$/.test(durRaw) || !Number.isSafeInteger(n) || n <= 0) errors.durationMin = "Duration must be a whole number > 0.";
    else durationMin = n;
  }

  const notes = v.notes.trim();
  if ([...notes].length > MAX_NOTES_CHARS) errors.notes = `Notes must be at most ${MAX_NOTES_CHARS} characters.`;

  if (Object.keys(errors).length > 0) return { errors, payload: null };
  return { errors, payload: { start_time: startRaw || null, duration_min: durationMin, travel_mode_to_next: v.travelModeToNext || null, notes: notes || null } };
}

export type DayMetaErrors = Partial<Record<"title" | "notes", string>>;

export function validateDayMetaForm(v: { title: string; notes: string }): { errors: DayMetaErrors; payload: UpdateDayRequest | null } {
  const errors: DayMetaErrors = {};
  const [title, notes] = [v.title.trim(), v.notes.trim()];
  if ([...title].length > MAX_DAY_TITLE_CHARS) errors.title = `Title must be at most ${MAX_DAY_TITLE_CHARS} characters.`;
  if ([...notes].length > MAX_NOTES_CHARS) errors.notes = `Notes must be at most ${MAX_NOTES_CHARS} characters.`;
  return Object.keys(errors).length > 0 ? { errors, payload: null } : { errors, payload: { title: title || null, notes: notes || null } };
}

export interface OptimizeStopItem {
  stopId: string;
  name: string;
  startTime: string | null;
  originalPosition: number | null;
}

/** Maps ordered stop IDs to display items using primary then fallback stop arrays. */
export function mapOptimizeStops(
  stopIds: readonly string[],
  primaryStops: readonly DayStop[],
  fallbackStops: readonly DayStop[] = [],
): OptimizeStopItem[] {
  const byId = new Map<string, DayStop>();
  for (const s of fallbackStops) byId.set(s.id, s);
  for (const s of primaryStops) byId.set(s.id, s);
  return stopIds.map((stopId) => {
    const stop = byId.get(stopId);
    return stop
      ? { stopId, name: stop.place.name, startTime: stop.start_time, originalPosition: stop.position }
      : { stopId, name: `Stop ${stopId}`, startTime: null, originalPosition: null };
  });
}
