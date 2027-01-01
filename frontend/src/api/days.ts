import { apiFetch } from "./client";
import type { Accommodation, DayStayingAccommodation, DayTransport } from "./logistics";
import type { Place } from "./places";

export type TravelMode = "walk" | "bike" | "drive" | "transit";
export type RouteLegKind = "hotel_start" | "stop" | "hotel_end";
export type DayStopPlace = Omit<Place, "scheduled_days">;

export interface DayStop {
  id: string; day_id: string; place_id: string; position: number;
  start_time: string | null; duration_min: number | null;
  travel_mode_to_next: TravelMode | null; notes: string | null;
  place: DayStopPlace; created_at: string; updated_at: string;
}

export interface DayWithStops {
  id: string; trip_id: string; date: string; day_number: number;
  title: string | null; default_travel_mode: TravelMode; notes: string | null;
  stops: DayStop[];
  staying_accommodations: DayStayingAccommodation[];
  check_out_accommodations: Accommodation[];
  transports: DayTransport[];
  created_at: string; updated_at: string;
}

export interface UpdateDayRequest {
  title?: string | null; default_travel_mode?: TravelMode; notes?: string | null;
}

export interface AddDayStopRequest {
  place_id: string; position?: number | null; start_time?: string | null;
  duration_min?: number | null; travel_mode_to_next?: TravelMode | null; notes?: string | null;
}

export interface UpdateDayStopRequest {
  start_time?: string | null; duration_min?: number | null;
  travel_mode_to_next?: TravelMode | null; notes?: string | null;
}

export interface GeoJsonLineString {
  type: "LineString";
  coordinates: [number, number][];
}

export interface DayRouteLeg {
  kind?: RouteLegKind;
  from_stop_id: string; to_stop_id: string; mode: TravelMode; provider: string; is_estimate: boolean;
  distance_meters: number; duration_seconds: number;
  geometry_geojson: GeoJsonLineString; external_maps_url: string;
}

export interface DayRouteResponse {
  day_id: string; date: string; default_travel_mode: TravelMode;
  total_distance_meters: number; total_duration_seconds: number;
  legs: DayRouteLeg[];
}

export interface GetDayRouteOptions {
  includeHotelAnchors?: boolean;
}

export interface OptimizeDayOptions {
  apply?: boolean;
  include_hotel_anchors?: boolean;
}

export interface OptimizeDayResponse {
  day_id: string;
  applied: boolean;
  unchanged: boolean;
  current_stop_ids: string[];
  optimized_stop_ids: string[];
  current_distance_meters: number;
  current_duration_seconds: number;
  optimized_distance_meters: number;
  optimized_duration_seconds: number;
  saved_distance_meters: number;
  saved_duration_seconds: number;
  stops: DayStop[];
}

const enc = encodeURIComponent;

export const listDays = (tripId: string, signal?: AbortSignal) =>
  apiFetch<DayWithStops[]>(`/api/v1/trips/${enc(tripId)}/days`, { signal });

export const updateDay = (dayId: string, payload: UpdateDayRequest, signal?: AbortSignal) =>
  apiFetch<DayWithStops>(`/api/v1/days/${enc(dayId)}`, { method: "PATCH", body: JSON.stringify(payload), signal });

export const addDayStop = (dayId: string, payload: AddDayStopRequest, signal?: AbortSignal) =>
  apiFetch<DayStop>(`/api/v1/days/${enc(dayId)}/stops`, { method: "POST", body: JSON.stringify(payload), signal });

export const updateDayStop = (stopId: string, payload: UpdateDayStopRequest, signal?: AbortSignal) =>
  apiFetch<DayStop>(`/api/v1/stops/${enc(stopId)}`, { method: "PATCH", body: JSON.stringify(payload), signal });

export const deleteDayStop = (stopId: string, signal?: AbortSignal) =>
  apiFetch<void>(`/api/v1/stops/${enc(stopId)}`, { method: "DELETE", signal });

export const reorderDayStops = (dayId: string, stopIds: string[], signal?: AbortSignal) =>
  apiFetch<DayWithStops>(`/api/v1/days/${enc(dayId)}/stops/reorder`, {
    method: "PUT", body: JSON.stringify({ stop_ids: stopIds }), signal,
  });

export const getDayRoute = (dayId: string, options?: GetDayRouteOptions, signal?: AbortSignal) => {
  const qs = options?.includeHotelAnchors !== undefined ? `?include_hotel_anchors=${options.includeHotelAnchors}` : "";
  return apiFetch<DayRouteResponse>(`/api/v1/days/${enc(dayId)}/route${qs}`, { signal });
};

export const optimizeDayOrder = (dayId: string, options?: OptimizeDayOptions, signal?: AbortSignal) => {
  const params = new URLSearchParams({ apply: String(options?.apply ?? false) });
  if (options?.include_hotel_anchors !== undefined) {
    params.set("include_hotel_anchors", String(options.include_hotel_anchors));
  }
  return apiFetch<OptimizeDayResponse>(`/api/v1/days/${enc(dayId)}/optimize?${params.toString()}`, {
    method: "POST",
    signal,
  });
};
