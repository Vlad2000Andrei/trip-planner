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
