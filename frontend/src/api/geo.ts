import { apiFetch } from "./client";

export interface GeoResult {
  name: string;
  address: string | null;
  neighborhood: string | null;
  lat: number;
  lng: number;
  osm_type: string | null;
  osm_id: number | null;
  category_hint: string | null;
}

export interface GeoSearchParams {
  q: string;
  lat?: number;
  lng?: number;
  limit?: number;
}

export function searchGeo(params: GeoSearchParams, signal?: AbortSignal): Promise<GeoResult[]> {
  const qs = new URLSearchParams({ q: params.q.trim() });
  if (params.lat !== undefined && params.lng !== undefined) {
    qs.set("lat", String(params.lat));
    qs.set("lng", String(params.lng));
  }
  if (params.limit !== undefined) {
    qs.set("limit", String(params.limit));
  }
  return apiFetch<GeoResult[]>(`/api/v1/geo/search?${qs.toString()}`, { signal });
}
