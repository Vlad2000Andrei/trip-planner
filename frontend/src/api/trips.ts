import { apiFetch } from "./client";

export type TripStatus = "upcoming" | "draft" | "past";

export interface TripSummary {
  id: string;
  title: string;
  description: string | null;
  start_date: string | null;
  end_date: string | null;
  center_lat: number | null;
  center_lng: number | null;
  default_zoom: number;
  status: TripStatus;
  day_count: number;
  place_count: number;
  accommodation_count: number;
  transport_count: number;
  created_at: string;
  updated_at: string;
}

export interface CreateTripRequest {
  title: string;
  description?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  center_lat?: number | null;
  center_lng?: number | null;
  default_zoom?: number | null;
}

export interface UpdateTripRequest {
  title?: string;
  description?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  center_lat?: number | null;
  center_lng?: number | null;
  default_zoom?: number;
}

export interface ConflictingDay {
  day_id: string;
  date: string;
  stop_count: number;
}

const tripPath = (id: string) => `/api/v1/trips/${encodeURIComponent(id)}`;

export const listTrips = (signal?: AbortSignal) =>
  apiFetch<TripSummary[]>("/api/v1/trips", { signal });

export const getTrip = (tripId: string, signal?: AbortSignal) =>
  apiFetch<TripSummary>(tripPath(tripId), { signal });

export const createTrip = (payload: CreateTripRequest, signal?: AbortSignal) =>
  apiFetch<TripSummary>("/api/v1/trips", {
    method: "POST",
    body: JSON.stringify(payload),
    signal,
  });

export const updateTrip = (
  tripId: string,
  payload: UpdateTripRequest,
  options?: { force?: boolean; signal?: AbortSignal },
) =>
  apiFetch<TripSummary>(
    `${tripPath(tripId)}${options?.force ? "?force=true" : ""}`,
    { method: "PATCH", body: JSON.stringify(payload), signal: options?.signal },
  );

export const deleteTrip = (tripId: string, signal?: AbortSignal) =>
  apiFetch<void>(tripPath(tripId), { method: "DELETE", signal });
