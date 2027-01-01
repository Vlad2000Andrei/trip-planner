import { apiFetch } from "./client";

export interface Accommodation {
  id: string; trip_id: string; name: string; address: string | null;
  lat: number | null; lng: number | null;
  check_in_date: string; check_in_time: string | null;
  check_out_date: string; check_out_time: string | null;
  booking_ref: string | null; url: string | null; notes: string | null;
  created_at: string; updated_at: string;
}

export interface DayStayingAccommodation extends Accommodation { is_check_in: boolean; }

export interface CreateAccommodationRequest {
  name: string; address?: string | null; lat?: number | null; lng?: number | null;
  check_in_date: string; check_in_time?: string | null;
  check_out_date: string; check_out_time?: string | null;
  booking_ref?: string | null; url?: string | null; notes?: string | null;
}

export type UpdateAccommodationRequest = Partial<CreateAccommodationRequest>;

const enc = encodeURIComponent;

export const listAccommodations = (tripId: string, signal?: AbortSignal) =>
  apiFetch<Accommodation[]>(`/api/v1/trips/${enc(tripId)}/accommodations`, { signal });

export const createAccommodation = (tripId: string, payload: CreateAccommodationRequest, signal?: AbortSignal) =>
  apiFetch<Accommodation>(`/api/v1/trips/${enc(tripId)}/accommodations`, { method: "POST", body: JSON.stringify(payload), signal });

export const updateAccommodation = (accommodationId: string, payload: UpdateAccommodationRequest, signal?: AbortSignal) =>
  apiFetch<Accommodation>(`/api/v1/accommodations/${enc(accommodationId)}`, { method: "PATCH", body: JSON.stringify(payload), signal });

export const deleteAccommodation = (accommodationId: string, signal?: AbortSignal) =>
  apiFetch<void>(`/api/v1/accommodations/${enc(accommodationId)}`, { method: "DELETE", signal });

export type TransportMode = "flight" | "train" | "bus" | "ferry" | "car" | "taxi" | "other";
export type TransportDayRole = "departure" | "arrival" | "same_day";

export interface Transport {
  id: string; trip_id: string; mode: TransportMode; title: string;
  carrier: string | null; reference_number: string | null; booking_ref: string | null;
  departure_location: string | null; departure_lat: number | null; departure_lng: number | null;
  arrival_location: string | null; arrival_lat: number | null; arrival_lng: number | null;
  departure_date: string; departure_time: string | null;
  arrival_date: string | null; arrival_time: string | null;
  notes: string | null; created_at: string; updated_at: string;
}

export interface DayTransport extends Transport { day_role: TransportDayRole; }

export interface CreateTransportRequest {
  mode: TransportMode; title: string;
  carrier?: string | null; reference_number?: string | null; booking_ref?: string | null;
  departure_location?: string | null; departure_lat?: number | null; departure_lng?: number | null;
  arrival_location?: string | null; arrival_lat?: number | null; arrival_lng?: number | null;
  departure_date: string; departure_time?: string | null;
  arrival_date?: string | null; arrival_time?: string | null;
  notes?: string | null;
}

export type UpdateTransportRequest = Partial<CreateTransportRequest>;

export const listTransports = (tripId: string, signal?: AbortSignal) =>
  apiFetch<Transport[]>(`/api/v1/trips/${enc(tripId)}/transports`, { signal });

export const createTransport = (tripId: string, payload: CreateTransportRequest, signal?: AbortSignal) =>
  apiFetch<Transport>(`/api/v1/trips/${enc(tripId)}/transports`, { method: "POST", body: JSON.stringify(payload), signal });

export const updateTransport = (transportId: string, payload: UpdateTransportRequest, signal?: AbortSignal) =>
  apiFetch<Transport>(`/api/v1/transports/${enc(transportId)}`, { method: "PATCH", body: JSON.stringify(payload), signal });

export const deleteTransport = (transportId: string, signal?: AbortSignal) =>
  apiFetch<void>(`/api/v1/transports/${enc(transportId)}`, { method: "DELETE", signal });
