import type { Accommodation, CreateAccommodationRequest, CreateTransportRequest, Transport, TransportMode, UpdateAccommodationRequest, UpdateTransportRequest } from "../api/logistics";
import type { MapsTarget } from "./mapsLinks";
import { isSafeHttpUrl } from "./places";
import { parseStrictUtcMs } from "./tripForm";
import { formatCount, formatTripDateRange } from "./trips";

export const MAX_ACCOMMODATION_NAME_CHARS = 200;
export const MAX_ADDRESS_CHARS = 500;
export const MAX_BOOKING_REF_CHARS = 100;
export const MAX_URL_CHARS = 2048;
export const MAX_NOTES_CHARS = 2000;
export const MAX_TRANSPORT_TITLE_CHARS = 200;
export const MAX_CARRIER_CHARS = 200;
export const MAX_REF_CHARS = 100;
export const MAX_LOCATION_CHARS = 500;

export const TRANSPORT_MODES: readonly { value: TransportMode; label: string }[] = [
  { value: "flight", label: "Flight" }, { value: "train", label: "Train" }, { value: "bus", label: "Bus" },
  { value: "ferry", label: "Ferry" }, { value: "car", label: "Car" }, { value: "taxi", label: "Taxi" },
  { value: "other", label: "Other" },
];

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

function validateCoordPair<K extends string>(
  latRaw: string, lngRaw: string, latKey: K, lngKey: K, errors: Partial<Record<K, string>>,
): [number | null, number | null] {
  const [lat, lng] = [parseCoord(latRaw, -90, 90), parseCoord(lngRaw, -180, 180)];
  if (Number.isNaN(lat)) errors[latKey] = "Latitude must be between -90 and 90.";
  if (Number.isNaN(lng)) errors[lngKey] = "Longitude must be between -180 and 180.";
  if ((lat === null) !== (lng === null) && !errors[latKey] && !errors[lngKey]) {
    errors[lat === null ? latKey : lngKey] = "Provide both latitude and longitude, or leave both blank.";
  }
  return [Number.isNaN(lat) ? null : lat, Number.isNaN(lng) ? null : lng];
}

function checkMax<K extends string>(raw: string, max: number, label: string, key: K, errors: Partial<Record<K, string>>): string | null {
  const trimmed = raw.trim();
  if ([...trimmed].length > max) errors[key] = `${label} must be at most ${max} characters.`;
  return trimmed || null;
}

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

  const [lat, lng] = validateCoordPair(values.lat, values.lng, "lat", "lng", errors);
  const address = checkMax(values.address, MAX_ADDRESS_CHARS, "Address", "address", errors);
  const bookingRef = checkMax(values.bookingRef, MAX_BOOKING_REF_CHARS, "Booking reference", "bookingRef", errors);
  const notes = checkMax(values.notes, MAX_NOTES_CHARS, "Notes", "notes", errors);
  const url = values.url.trim();
  if (url && [...url].length > MAX_URL_CHARS) errors.url = `URL must be at most ${MAX_URL_CHARS} characters.`;
  else if (url && !isSafeHttpUrl(url)) errors.url = "URL must be a valid http:// or https:// address without credentials.";

  if (Object.keys(errors).length > 0) return { errors, payload: null };
  return {
    errors,
    payload: {
      name, address, lat, lng,
      check_in_date: ciRaw, check_in_time: ciTime || null, check_out_date: coRaw, check_out_time: coTime || null,
      booking_ref: bookingRef, url: url || null, notes,
    },
  };
}

export interface TransportFormValues {
  mode: TransportMode; title: string; carrier: string; referenceNumber: string; bookingRef: string;
  departureLocation: string; departureLat: string; departureLng: string;
  arrivalLocation: string; arrivalLat: string; arrivalLng: string;
  departureDate: string; departureTime: string; arrivalDate: string; arrivalTime: string; notes: string;
}
export type TransportFormField = keyof TransportFormValues;
export type TransportFormErrors = Partial<Record<TransportFormField, string>>;
export type ValidTransportPayload = CreateTransportRequest & UpdateTransportRequest;

const MODE_META_MAP = Object.fromEntries(TRANSPORT_MODES.map((m) => [m.value, m])) as Record<TransportMode, { value: TransportMode; label: string }>;
export const getTransportModeMeta = (mode: TransportMode) => MODE_META_MAP[mode] ?? MODE_META_MAP.other;

export const sortTransportsChronologically = (transports: readonly Transport[]): Transport[] =>
  [...transports].sort((a, b) => a.departure_date.localeCompare(b.departure_date) || (a.departure_time ?? "").localeCompare(b.departure_time ?? "") || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));

export const formatTransportCarrierRef = (t: Pick<Transport, "carrier" | "reference_number">) => [t.carrier, t.reference_number].filter(Boolean).join(" · ") || null;

export const formatTransportRoute = (t: Pick<Transport, "departure_location" | "arrival_location">) =>
  t.departure_location && t.arrival_location ? `${t.departure_location} → ${t.arrival_location}` : t.departure_location ? `From ${t.departure_location}` : t.arrival_location ? `To ${t.arrival_location}` : null;

export function formatTransportSchedule(t: Pick<Transport, "departure_date" | "departure_time" | "arrival_date" | "arrival_time">): string {
  const depDay = formatTripDateRange(t.departure_date, t.departure_date);
  if (!t.arrival_date || t.arrival_date === t.departure_date) {
    const times = t.departure_time && t.arrival_time ? `${t.departure_time} → ${t.arrival_time}` : t.departure_time ?? (t.arrival_time ? `Arr ${t.arrival_time}` : null);
    return times ? `${depDay} · ${times}` : depDay;
  }
  if (!t.departure_time && !t.arrival_time) return formatTripDateRange(t.departure_date, t.arrival_date);
  return `${depDay}${t.departure_time ? ` ${t.departure_time}` : ""} → ${formatTripDateRange(t.arrival_date, t.arrival_date)}${t.arrival_time ? ` ${t.arrival_time}` : ""}`;
}

const isFinitePair = (lat: number | null, lng: number | null): lat is number => lat !== null && lng !== null && Number.isFinite(lat) && Number.isFinite(lng);
export const getTransportFocusPoint = (t: Pick<Transport, "departure_lat" | "departure_lng" | "arrival_lat" | "arrival_lng">): { lat: number; lng: number } | null =>
  isFinitePair(t.departure_lat, t.departure_lng) ? { lat: t.departure_lat, lng: t.departure_lng! } : isFinitePair(t.arrival_lat, t.arrival_lng) ? { lat: t.arrival_lat, lng: t.arrival_lng! } : null;
export const hasAnyTransportCoords = (t: Pick<Transport, "departure_lat" | "departure_lng" | "arrival_lat" | "arrival_lng">) => getTransportFocusPoint(t) !== null;

export interface TransportHubTarget {
  kind: "departure" | "arrival";
  roleLabel: string;
  hubLabel: string;
  target: MapsTarget;
}

/** Extracts geocoded departure/arrival hub targets for external Maps deep-links. */
export function getTransportHubTargets(
  t: Pick<Transport, "title" | "departure_location" | "departure_lat" | "departure_lng" | "arrival_location" | "arrival_lat" | "arrival_lng">,
): TransportHubTarget[] {
  const specs = [
    { kind: "departure", roleLabel: "Departure", loc: t.departure_location, lat: t.departure_lat, lng: t.departure_lng },
    { kind: "arrival", roleLabel: "Arrival", loc: t.arrival_location, lat: t.arrival_lat, lng: t.arrival_lng },
  ] as const;
  return specs.flatMap(({ kind, roleLabel, loc, lat, lng }) => {
    if (!isFinitePair(lat, lng)) return [];
    const trimmed = loc?.trim();
    return [{ kind, roleLabel, hubLabel: trimmed || roleLabel, target: { name: trimmed || t.title, lat, lng } }];
  });
}

export const transportToFormValues = (t?: Transport | null): TransportFormValues => ({
  mode: t?.mode ?? "flight", title: t?.title ?? "", carrier: t?.carrier ?? "", referenceNumber: t?.reference_number ?? "", bookingRef: t?.booking_ref ?? "",
  departureLocation: t?.departure_location ?? "", departureLat: t?.departure_lat != null ? String(t.departure_lat) : "", departureLng: t?.departure_lng != null ? String(t.departure_lng) : "",
  arrivalLocation: t?.arrival_location ?? "", arrivalLat: t?.arrival_lat != null ? String(t.arrival_lat) : "", arrivalLng: t?.arrival_lng != null ? String(t.arrival_lng) : "",
  departureDate: t?.departure_date ?? "", departureTime: t?.departure_time ?? "", arrivalDate: t?.arrival_date ?? "", arrivalTime: t?.arrival_time ?? "", notes: t?.notes ?? "",
});

export function validateTransportForm(values: TransportFormValues): { errors: TransportFormErrors; payload: ValidTransportPayload | null } {
  const errors: TransportFormErrors = {};
  if (!TRANSPORT_MODES.some((m) => m.value === values.mode)) errors.mode = "Select a valid transport mode.";
  const title = values.title.trim();
  if ([...title].length === 0) errors.title = "Title is required.";
  else if ([...title].length > MAX_TRANSPORT_TITLE_CHARS) errors.title = `Title must be at most ${MAX_TRANSPORT_TITLE_CHARS} characters.`;

  const [depRaw, arrRaw, depTime, arrTime] = [values.departureDate.trim(), values.arrivalDate.trim(), values.departureTime.trim(), values.arrivalTime.trim()];
  const [depMs, arrMs] = [depRaw ? parseStrictUtcMs(depRaw) : null, arrRaw ? parseStrictUtcMs(arrRaw) : null];
  if (!depRaw) errors.departureDate = "Departure date is required.";
  else if (depMs === null) errors.departureDate = "Enter a valid YYYY-MM-DD departure date.";
  if (arrRaw && arrMs === null) errors.arrivalDate = "Enter a valid YYYY-MM-DD arrival date.";
  else if (depMs !== null && arrMs !== null && arrMs < depMs) errors.arrivalDate = "Arrival date must be on or after departure date.";
  if (depTime && !TIME_RE.test(depTime)) errors.departureTime = "Use 24h HH:MM (00:00–23:59).";
  if (arrTime && !TIME_RE.test(arrTime)) errors.arrivalTime = "Use 24h HH:MM (00:00–23:59).";
  if (!errors.departureTime && !errors.arrivalTime && depMs !== null && arrMs !== null && depMs === arrMs && depTime && arrTime && arrTime < depTime) errors.arrivalTime = "Arrival time must be on or after departure time on the same date.";

  const [departure_lat, departure_lng] = validateCoordPair(values.departureLat, values.departureLng, "departureLat", "departureLng", errors);
  const [arrival_lat, arrival_lng] = validateCoordPair(values.arrivalLat, values.arrivalLng, "arrivalLat", "arrivalLng", errors);
  const [carrier, reference_number, booking_ref, departure_location, arrival_location, notes] = [
    checkMax(values.carrier, MAX_CARRIER_CHARS, "Carrier", "carrier", errors),
    checkMax(values.referenceNumber, MAX_REF_CHARS, "Reference number", "referenceNumber", errors),
    checkMax(values.bookingRef, MAX_BOOKING_REF_CHARS, "Booking reference", "bookingRef", errors),
    checkMax(values.departureLocation, MAX_LOCATION_CHARS, "Origin location", "departureLocation", errors),
    checkMax(values.arrivalLocation, MAX_LOCATION_CHARS, "Destination location", "arrivalLocation", errors),
    checkMax(values.notes, MAX_NOTES_CHARS, "Notes", "notes", errors),
  ];

  if (Object.keys(errors).length > 0) return { errors, payload: null };
  return { errors, payload: { mode: values.mode, title, carrier, reference_number, booking_ref, departure_location, departure_lat, departure_lng, arrival_location, arrival_lat, arrival_lng, departure_date: depRaw, departure_time: depTime || null, arrival_date: arrRaw || null, arrival_time: arrTime || null, notes } };
}
