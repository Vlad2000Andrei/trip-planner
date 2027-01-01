import type { CreatePlaceRequest, Place, PlaceCategory, PlacePriority, PlaceStatus, UpdatePlaceRequest } from "../api/places";
import { hasFiniteCoords, haversineMeters, sortPlacesByProximity, type LatLng, type RankedPlace } from "./geo";

export const PLACE_CATEGORIES: readonly PlaceCategory[] = ["food", "coffee", "drinks", "activity", "other"];
export const PLACE_PRIORITIES: readonly PlacePriority[] = ["must_do", "idea", "backup"];
export const PLACE_STATUSES: readonly PlaceStatus[] = ["shortlist", "visited", "skipped"];

export const CATEGORY_META: Record<PlaceCategory, { label: string; badgeClass: string; color: string }> = {
  food: { label: "Food", badgeClass: "bg-orange-50 text-orange-700 ring-orange-600/20", color: "#ea580c" },
  coffee: { label: "Coffee", badgeClass: "bg-amber-50 text-amber-800 ring-amber-600/20", color: "#b45309" },
  drinks: { label: "Drinks", badgeClass: "bg-purple-50 text-purple-700 ring-purple-600/20", color: "#9333ea" },
  activity: { label: "Things to Do", badgeClass: "bg-emerald-50 text-emerald-700 ring-emerald-600/20", color: "#059669" },
  other: { label: "Other", badgeClass: "bg-slate-100 text-slate-700 ring-slate-500/20", color: "#475569" },
};
export const PRIORITY_META: Record<PlacePriority, { label: string; badgeClass: string }> = {
  must_do: { label: "Must-Do", badgeClass: "bg-rose-50 text-rose-700 ring-rose-600/20" },
  idea: { label: "Idea", badgeClass: "bg-sky-50 text-sky-700 ring-sky-600/20" },
  backup: { label: "Backup", badgeClass: "bg-slate-100 text-slate-600 ring-slate-500/20" },
};
export const STATUS_META: Record<PlaceStatus, { label: string; badgeClass: string }> = {
  shortlist: { label: "Shortlist", badgeClass: "bg-slate-100 text-slate-700" },
  visited: { label: "Visited", badgeClass: "bg-emerald-50 text-emerald-700" },
  skipped: { label: "Skipped", badgeClass: "bg-slate-200 text-slate-600" },
};

export interface PlaceFilterState {
  category: PlaceCategory | "all"; priority: PlacePriority | "all"; status: PlaceStatus | "all"; unscheduledOnly: boolean; q: string;
}
export const DEFAULT_PLACE_FILTER: PlaceFilterState = { category: "all", priority: "all", status: "all", unscheduledOnly: false, q: "" };

export interface PlaceFormValues {
  name: string; category: PlaceCategory; priority: PlacePriority; status: PlaceStatus;
  lat: string; lng: string; address: string; neighborhood: string; url: string;
  estimatedDurationMin: string; tagsText: string; notes: string;
}
export type PlaceFormField = keyof PlaceFormValues;
export type PlaceFormErrors = Partial<Record<PlaceFormField, string>>;
export type ValidPlacePayload = CreatePlaceRequest & UpdatePlaceRequest;

export const geoCategoryToPlaceCategory = (hint: string | null): PlaceCategory | null =>
  hint && (PLACE_CATEGORIES as readonly string[]).includes(hint) ? (hint as PlaceCategory) : null;

export const formatScheduledBadge = (place: Pick<Place, "scheduled_days">): string =>
  place.scheduled_days.length === 0 ? "Unscheduled" : place.scheduled_days.map((d) => `Day ${d.day_number}`).join(", ");

export const formatDuration = (min: number | null): string | null =>
  min == null || min <= 0 ? null : min < 60 ? `${min}m` : min % 60 === 0 ? `${min / 60}h` : `${Math.floor(min / 60)}h ${min % 60}m`;

/** Splits comma-separated tags, trims, drops empties, and deduplicates case-insensitively. */
export function parseTagsInput(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const t = part.trim();
    if (t && !seen.has(t.toLowerCase())) { seen.add(t.toLowerCase()); out.push(t); }
  }
  return out;
}
export const formatTagsInput = (tags: readonly string[]): string => tags.join(", ");

export function isSafeHttpUrl(raw: string | null): boolean {
  const trimmed = raw?.trim();
  if (!trimmed) return false;
  try {
    const p = new URL(trimmed);
    return (p.protocol === "http:" || p.protocol === "https:") && p.hostname.length > 0 && !p.username && !p.password;
  } catch { return false; }
}

export function matchesPlaceFilter(place: Place, f: PlaceFilterState): boolean {
  if (f.category !== "all" && place.category !== f.category) return false;
  if (f.priority !== "all" && place.priority !== f.priority) return false;
  if (f.status !== "all" && place.status !== f.status) return false;
  if (f.unscheduledOnly && place.scheduled_days.length > 0) return false;
  const q = f.q.trim().toLowerCase();
  if (!q) return true;
  return [place.name, place.neighborhood, place.address, place.notes, ...place.tags].some((s) => s?.toLowerCase().includes(q));
}
export const filterPlaces = (places: readonly Place[], f: PlaceFilterState): Place[] => places.filter((p) => matchesPlaceFilter(p, f));

/** Attaches Haversine distances from userCoords when valid and optionally sorts nearest-first without mutating input order otherwise. */
export function rankShortlistPlaces(
  places: readonly Place[],
  userCoords: LatLng | null | undefined,
  sortByDistance: boolean,
): RankedPlace[] {
  if (!hasFiniteCoords(userCoords)) {
    return places.map((place) => ({ place, distanceMeters: null }));
  }
  if (sortByDistance) {
    return sortPlacesByProximity(places, userCoords);
  }
  return places.map((place) => ({
    place,
    distanceMeters: hasFiniteCoords(place) ? haversineMeters(userCoords.lat, userCoords.lng, place.lat, place.lng) : null,
  }));
}

export const placeToFormValues = (place?: Place | null, initialCoords?: { lat: number; lng: number } | null): PlaceFormValues => ({
  name: place?.name ?? "", category: place?.category ?? "food", priority: place?.priority ?? "idea", status: place?.status ?? "shortlist",
  lat: place ? String(place.lat) : initialCoords ? String(initialCoords.lat) : "",
  lng: place ? String(place.lng) : initialCoords ? String(initialCoords.lng) : "",
  address: place?.address ?? "", neighborhood: place?.neighborhood ?? "", url: place?.url ?? "",
  estimatedDurationMin: place?.estimated_duration_min != null ? String(place.estimated_duration_min) : "",
  tagsText: place ? formatTagsInput(place.tags) : "", notes: place?.notes ?? "",
});

const parseCoord = (raw: string, min: number, max: number, label: string): { val?: number; err?: string } => {
  const t = raw.trim();
  if (!t) return { err: `${label} is required.` };
  const n = Number(t);
  return Number.isFinite(n) && n >= min && n <= max ? { val: n } : { err: `${label} must be between ${min} and ${max}.` };
};

export function validatePlaceForm(values: PlaceFormValues): { errors: PlaceFormErrors; payload: ValidPlacePayload | null } {
  const errors: PlaceFormErrors = {};
  const name = values.name.trim();
  if ([...name].length === 0) errors.name = "Name is required.";
  else if ([...name].length > 200) errors.name = "Name must be at most 200 characters.";

  const latRes = parseCoord(values.lat, -90, 90, "Latitude");
  const lngRes = parseCoord(values.lng, -180, 180, "Longitude");
  if (latRes.err) errors.lat = latRes.err;
  if (lngRes.err) errors.lng = lngRes.err;

  const url = values.url.trim();
  if (url && !isSafeHttpUrl(url)) errors.url = "URL must be a valid http:// or https:// address without credentials.";

  const durRaw = values.estimatedDurationMin.trim();
  let dur: number | null = null;
  if (durRaw) {
    const n = Number(durRaw);
    if (!/^\d+$/.test(durRaw) || !Number.isSafeInteger(n) || n <= 0) errors.estimatedDurationMin = "Duration must be a whole number greater than 0.";
    else dur = n;
  }

  if (Object.keys(errors).length > 0 || latRes.val === undefined || lngRes.val === undefined) return { errors, payload: null };
  return {
    errors,
    payload: {
      name, category: values.category, priority: values.priority, status: values.status, lat: latRes.val, lng: lngRes.val,
      address: values.address.trim() || null, neighborhood: values.neighborhood.trim() || null,
      url: url || null, estimated_duration_min: dur, tags: parseTagsInput(values.tagsText), notes: values.notes.trim() || null,
    },
  };
}
