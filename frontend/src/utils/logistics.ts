import type { Accommodation, CreateAccommodationRequest, UpdateAccommodationRequest } from "../api/logistics";
import { isSafeHttpUrl } from "./places";
import { parseStrictUtcMs } from "./tripForm";
import { formatCount, formatTripDateRange } from "./trips";

export const MAX_ACCOMMODATION_NAME_CHARS = 200;
export const MAX_ADDRESS_CHARS = 500;
export const MAX_BOOKING_REF_CHARS = 100;
export const MAX_URL_CHARS = 2048;
export const MAX_NOTES_CHARS = 2000;

const MS_PER_DAY = 86_400_000;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export interface AccommodationFormValues {
  name: string; address: string; lat: string; lng: string;
  checkInDate: string; checkInTime: string; checkOutDate: string; checkOutTime: string;
  bookingRef: string; url: string; notes: string;
}
export type AccommodationFormField = keyof AccommodationFormValues;
export type AccommodationFormErrors = Partial<Record<AccommodationFormField, string>>;
export type ValidAccommodationPayload = CreateAccommodationRequest & UpdateAccommodationRequest;

export const sortAccommodationsChronologically = (stays: readonly Accommodation[]): Accommodation[] =>
  [...stays].sort((a, b) =>
    a.check_in_date.localeCompare(b.check_in_date) || a.check_out_date.localeCompare(b.check_out_date) ||
    a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

export function calculateStayNights(checkInDate: string, checkOutDate: string): number | null {
  const [ciMs, coMs] = [parseStrictUtcMs(checkInDate.trim()), parseStrictUtcMs(checkOutDate.trim())];
  return ciMs === null || coMs === null || coMs < ciMs ? null : Math.round((coMs - ciMs) / MS_PER_DAY);
}

export function formatStayDateRange(checkInDate: string, checkOutDate: string): string {
  const range = formatTripDateRange(checkInDate, checkOutDate);
  const nights = calculateStayNights(checkInDate, checkOutDate);
  return nights === null ? range : nights === 0 ? `${range} · Day use` : `${range} · ${formatCount(nights, "night")}`;
}

export const formatStayTimes = (checkInTime: string | null, checkOutTime: string | null): string | null =>
  [checkInTime ? `Check-in ${checkInTime}` : null, checkOutTime ? `Check-out ${checkOutTime}` : null].filter(Boolean).join(" · ") || null;

export const hasStayCoords = (stay: Pick<Accommodation, "lat" | "lng">): stay is { lat: number; lng: number } =>
  stay.lat !== null && stay.lng !== null && Number.isFinite(stay.lat) && Number.isFinite(stay.lng);

export const accommodationToFormValues = (stay?: Accommodation | null): AccommodationFormValues => ({
  name: stay?.name ?? "", address: stay?.address ?? "",
  lat: stay?.lat != null ? String(stay.lat) : "", lng: stay?.lng != null ? String(stay.lng) : "",
  checkInDate: stay?.check_in_date ?? "", checkInTime: stay?.check_in_time ?? "",
  checkOutDate: stay?.check_out_date ?? "", checkOutTime: stay?.check_out_time ?? "",
  bookingRef: stay?.booking_ref ?? "", url: stay?.url ?? "", notes: stay?.notes ?? "",
});

const parseCoord = (raw: string, min: number, max: number): number | null | typeof Number.NaN => {
  const t = raw.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= min && n <= max ? n : Number.NaN;
};

export function validateAccommodationForm(values: AccommodationFormValues): { errors: AccommodationFormErrors; payload: ValidAccommodationPayload | null } {
  const errors: AccommodationFormErrors = {};
  const [name, ciRaw, coRaw, ciTime, coTime] = [values.name.trim(), values.checkInDate.trim(), values.checkOutDate.trim(), values.checkInTime.trim(), values.checkOutTime.trim()];
  if ([...name].length === 0) errors.name = "Stay name is required.";
  else if ([...name].length > MAX_ACCOMMODATION_NAME_CHARS) errors.name = `Stay name must be at most ${MAX_ACCOMMODATION_NAME_CHARS} characters.`;

  const [ciMs, coMs] = [ciRaw ? parseStrictUtcMs(ciRaw) : null, coRaw ? parseStrictUtcMs(coRaw) : null];
  if (!ciRaw) errors.checkInDate = "Check-in date is required.";
  else if (ciMs === null) errors.checkInDate = "Enter a valid YYYY-MM-DD check-in date.";
  if (!coRaw) errors.checkOutDate = "Check-out date is required.";
  else if (coMs === null) errors.checkOutDate = "Enter a valid YYYY-MM-DD check-out date.";
  else if (ciMs !== null && coMs < ciMs) errors.checkOutDate = "Check-out date must be on or after check-in date.";
  if (ciTime && !TIME_RE.test(ciTime)) errors.checkInTime = "Use 24h HH:MM (00:00–23:59).";
  if (coTime && !TIME_RE.test(coTime)) errors.checkOutTime = "Use 24h HH:MM (00:00–23:59).";

  const [lat, lng] = [parseCoord(values.lat, -90, 90), parseCoord(values.lng, -180, 180)];
  if (Number.isNaN(lat)) errors.lat = "Latitude must be between -90 and 90.";
  if (Number.isNaN(lng)) errors.lng = "Longitude must be between -180 and 180.";
  if ((lat === null) !== (lng === null) && !errors.lat && !errors.lng) errors[lat === null ? "lat" : "lng"] = "Provide both latitude and longitude, or leave both blank.";

  const [address, bookingRef, url, notes] = [values.address.trim(), values.bookingRef.trim(), values.url.trim(), values.notes.trim()];
  if ([...address].length > MAX_ADDRESS_CHARS) errors.address = `Address must be at most ${MAX_ADDRESS_CHARS} characters.`;
  if ([...bookingRef].length > MAX_BOOKING_REF_CHARS) errors.bookingRef = `Booking reference must be at most ${MAX_BOOKING_REF_CHARS} characters.`;
  if ([...notes].length > MAX_NOTES_CHARS) errors.notes = `Notes must be at most ${MAX_NOTES_CHARS} characters.`;
  if (url && [...url].length > MAX_URL_CHARS) errors.url = `URL must be at most ${MAX_URL_CHARS} characters.`;
  else if (url && !isSafeHttpUrl(url)) errors.url = "URL must be a valid http:// or https:// address without credentials.";

  if (Object.keys(errors).length > 0) return { errors, payload: null };
  return {
    errors,
    payload: {
      name, address: address || null, lat: Number.isNaN(lat) ? null : lat, lng: Number.isNaN(lng) ? null : lng,
      check_in_date: ciRaw, check_in_time: ciTime || null, check_out_date: coRaw, check_out_time: coTime || null,
      booking_ref: bookingRef || null, url: url || null, notes: notes || null,
    },
  };
}
