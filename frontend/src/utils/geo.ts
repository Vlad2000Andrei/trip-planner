import type { DayStop } from "../api/days";
import type { Place } from "../api/places";

export const EARTH_RADIUS_METERS = 6_371_000;
export interface LatLng { lat: number; lng: number; }
export type ProximityStrategy = "last_stop" | "centroid";
export interface ProximityOrigin extends LatLng { source: "last_stop" | "centroid" | "trip_center"; }
export interface RankedPlace { place: Place; distanceMeters: number | null; }

const toRad = (deg: number) => (deg * Math.PI) / 180;
export const hasFiniteCoords = (c: { lat?: number | null; lng?: number | null } | null | undefined): c is LatLng =>
  c != null && Number.isFinite(c.lat) && Number.isFinite(c.lng);

/** Computes Haversine great-circle distance between two WGS-84 points in meters. */
export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const [dLat, dLng] = [toRad(lat2 - lat1), toRad(lng2 - lng1)];
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return "0 m";
  const rounded = Math.round(meters);
  return rounded < 1000 ? `${rounded} m` : `${(Math.round(rounded / 100) / 10).toFixed(1)} km`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0 min";
  const mins = Math.max(1, Math.round(seconds / 60));
  if (mins < 60) return `${mins} min`;
  const [h, rem] = [Math.floor(mins / 60), mins % 60];
  return rem === 0 ? `${h} hr` : `${h} hr ${rem} min`;
}

/** Resolves proximity anchor from day stops (last stop or centroid), falling back to tripCenter. */
export function getDayProximityOrigin(
  stops: readonly DayStop[],
  tripCenter?: LatLng | null,
  strategy: ProximityStrategy = "last_stop",
): ProximityOrigin | null {
  const coords = stops.map((s) => s.place).filter(hasFiniteCoords);
  if (coords.length > 0) {
    if (strategy === "centroid") {
      const sum = coords.reduce((acc, p) => ({ lat: acc.lat + p.lat, lng: acc.lng + p.lng }), { lat: 0, lng: 0 });
      return { lat: sum.lat / coords.length, lng: sum.lng / coords.length, source: "centroid" };
    }
    const last = coords[coords.length - 1];
    return { lat: last.lat, lng: last.lng, source: "last_stop" };
  }
  return hasFiniteCoords(tripCenter) ? { lat: tripCenter.lat, lng: tripCenter.lng, source: "trip_center" } : null;
}

export function sortPlacesByProximity(places: readonly Place[], origin: LatLng | null): RankedPlace[] {
  return places
    .map((place) => ({
      place,
      distanceMeters: origin && hasFiniteCoords(place) ? haversineMeters(origin.lat, origin.lng, place.lat, place.lng) : null,
    }))
    .sort((a, b) => {
      if (a.distanceMeters !== null && b.distanceMeters !== null) return a.distanceMeters - b.distanceMeters || a.place.name.localeCompare(b.place.name);
      if (a.distanceMeters !== null) return -1;
      if (b.distanceMeters !== null) return 1;
      return a.place.name.localeCompare(b.place.name);
    });
}
