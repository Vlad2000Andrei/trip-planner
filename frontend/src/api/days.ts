import { apiFetch } from "./client";
import type { Place } from "./places";

export type TravelMode = "walk" | "bike" | "drive" | "transit";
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
  staying_accommodations: unknown[]; check_out_accommodations: unknown[]; transports: unknown[];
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
