import { apiFetch } from "./client";

export type PlaceCategory = "food" | "coffee" | "drinks" | "activity" | "other";
export type PlacePriority = "must_do" | "idea" | "backup";
export type PlaceStatus = "shortlist" | "visited" | "skipped";

export interface ScheduledDayRef {
  day_id: string;
  date: string;
  day_number: number;
  stop_id: string;
}

export interface Place {
  id: string;
  trip_id: string;
  name: string;
  category: PlaceCategory;
  priority: PlacePriority;
  status: PlaceStatus;
  lat: number;
  lng: number;
  address: string | null;
  neighborhood: string | null;
  url: string | null;
  estimated_duration_min: number | null;
  tags: string[];
  notes: string | null;
  scheduled_days: ScheduledDayRef[];
  created_at: string;
  updated_at: string;
}

export interface CreatePlaceRequest {
  name: string;
  category: PlaceCategory;
  priority?: PlacePriority | null;
  status?: PlaceStatus | null;
  lat: number;
  lng: number;
  address?: string | null;
  neighborhood?: string | null;
  url?: string | null;
  estimated_duration_min?: number | null;
  tags?: string[];
  notes?: string | null;
}

export type UpdatePlaceRequest = Partial<Omit<CreatePlaceRequest, "priority" | "status">> & {
  priority?: PlacePriority;
  status?: PlaceStatus;
};

export interface PlaceFilter {
  category?: PlaceCategory;
  priority?: PlacePriority;
  status?: PlaceStatus;
  unscheduled?: boolean;
  q?: string;
}

const tripPlacesPath = (tripId: string) => `/api/v1/trips/${encodeURIComponent(tripId)}/places`;
const placePath = (placeId: string) => `/api/v1/places/${encodeURIComponent(placeId)}`;

export function buildPlacesUrl(tripId: string, filter?: PlaceFilter): string {
  const base = tripPlacesPath(tripId);
  if (!filter) return base;
  const qs = new URLSearchParams();
  if (filter.category !== undefined) qs.set("category", filter.category);
  if (filter.priority !== undefined) qs.set("priority", filter.priority);
  if (filter.status !== undefined) qs.set("status", filter.status);
  if (typeof filter.unscheduled === "boolean") qs.set("unscheduled", String(filter.unscheduled));
  const q = filter.q?.trim();
  if (q) qs.set("q", q);
  const str = qs.toString();
  return str ? `${base}?${str}` : base;
}

export const listPlaces = (tripId: string, filter?: PlaceFilter, signal?: AbortSignal) =>
  apiFetch<Place[]>(buildPlacesUrl(tripId, filter), { signal });

export const createPlace = (tripId: string, payload: CreatePlaceRequest, signal?: AbortSignal) =>
  apiFetch<Place>(tripPlacesPath(tripId), { method: "POST", body: JSON.stringify(payload), signal });

export const updatePlace = (placeId: string, payload: UpdatePlaceRequest, signal?: AbortSignal) =>
  apiFetch<Place>(placePath(placeId), { method: "PATCH", body: JSON.stringify(payload), signal });

export const deletePlace = (placeId: string, signal?: AbortSignal) =>
  apiFetch<void>(placePath(placeId), { method: "DELETE", signal });
