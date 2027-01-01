import { ApiError } from "../api/client";
import type { ConflictingDay, CreateTripRequest, TripSummary, UpdateTripRequest } from "../api/trips";

export interface TripFormValues {
  title: string;
  description: string;
  startDate: string;
  endDate: string;
  centerLat: string;
  centerLng: string;
  defaultZoom: string;
}

export type TripFormField = keyof TripFormValues;
export type TripFormErrors = Partial<Record<TripFormField, string>>;
export type ValidTripPayload = CreateTripRequest & UpdateTripRequest;

const MS_PER_DAY = 86_400_000;

export const tripToFormValues = (trip?: TripSummary | null): TripFormValues => ({
  title: trip?.title ?? "",
  description: trip?.description ?? "",
  startDate: trip?.start_date ?? "",
  endDate: trip?.end_date ?? "",
  centerLat: trip?.center_lat !== null && trip?.center_lat !== undefined ? String(trip.center_lat) : "",
  centerLng: trip?.center_lng !== null && trip?.center_lng !== undefined ? String(trip.center_lng) : "",
  defaultZoom: String(trip?.default_zoom ?? 12),
});

export function parseStrictUtcMs(raw: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(y, mo - 1, d);
  const dt = new Date(ms);
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? ms : null;
}

function parseOptionalNumber(raw: string): number | null | typeof Number.NaN {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : Number.NaN;
}

export function validateTripForm(values: TripFormValues): { errors: TripFormErrors; payload: ValidTripPayload | null } {
  const errors: TripFormErrors = {};
  const title = values.title.trim();
  const titleLen = [...title].length;
  if (titleLen === 0) errors.title = "Title is required.";
  else if (titleLen > 200) errors.title = "Title must be at most 200 characters.";

  const [startRaw, endRaw] = [values.startDate.trim(), values.endDate.trim()];
  let startDate: string | null = null;
  let endDate: string | null = null;
  if (Boolean(startRaw) !== Boolean(endRaw)) {
    errors[startRaw ? "endDate" : "startDate"] = "Both start and end dates are required, or leave both blank for a draft.";
  } else if (startRaw && endRaw) {
    const [startMs, endMs] = [parseStrictUtcMs(startRaw), parseStrictUtcMs(endRaw)];
    if (startMs === null) errors.startDate = "Enter a valid YYYY-MM-DD start date.";
    if (endMs === null) errors.endDate = "Enter a valid YYYY-MM-DD end date.";
    if (startMs !== null && endMs !== null) {
      if (endMs < startMs) errors.endDate = "End date must be on or after start date.";
      else if (Math.round((endMs - startMs) / MS_PER_DAY) + 1 > 365) errors.endDate = "Trip span cannot exceed 365 days.";
      else [startDate, endDate] = [startRaw, endRaw];
    }
  }

  const [lat, lng] = [parseOptionalNumber(values.centerLat), parseOptionalNumber(values.centerLng)];
  let centerLat: number | null = null;
  let centerLng: number | null = null;
  if (lat !== null && (Number.isNaN(lat) || lat < -90 || lat > 90)) errors.centerLat = "Latitude must be between -90 and 90.";
  if (lng !== null && (Number.isNaN(lng) || lng < -180 || lng > 180)) errors.centerLng = "Longitude must be between -180 and 180.";
  if ((lat === null) !== (lng === null)) {
    errors[lat === null ? "centerLat" : "centerLng"] = "Both latitude and longitude are required, or leave both blank.";
  } else if (lat !== null && lng !== null && !errors.centerLat && !errors.centerLng) {
    [centerLat, centerLng] = [lat, lng];
  }

  const zoom = parseOptionalNumber(values.defaultZoom);
  let defaultZoom = 12;
  if (zoom !== null) {
    if (Number.isNaN(zoom) || zoom < 1 || zoom > 20) errors.defaultZoom = "Default zoom must be between 1 and 20.";
    else defaultZoom = zoom;
  }

  if (Object.keys(errors).length > 0) return { errors, payload: null };
  const desc = values.description.trim();
  return {
    errors,
    payload: {
      title,
      description: desc || null,
      start_date: startDate,
      end_date: endDate,
      center_lat: centerLat,
      center_lng: centerLng,
      default_zoom: defaultZoom,
    },
  };
}

const isConflictingDay = (v: unknown): v is ConflictingDay =>
  v !== null && typeof v === "object" && typeof (v as ConflictingDay).day_id === "string" && typeof (v as ConflictingDay).date === "string" && typeof (v as ConflictingDay).stop_count === "number";

export function extractDayHasStopsConflict(err: unknown): ConflictingDay[] | null {
  if (!(err instanceof ApiError) || err.status !== 409 || err.code !== "DAY_HAS_STOPS") return null;
  const days = (err.details as { affected_days?: unknown } | null | undefined)?.affected_days;
  return Array.isArray(days) && days.length > 0 && days.every(isConflictingDay) ? days : null;
}
