import type * as maplibregl from "maplibre-gl";
import type { DayRouteLeg, DayStop, DayWithStops, TravelMode } from "../api/days";
import type { Place, PlaceCategory } from "../api/places";
import { hasFiniteCoords, haversineMeters, type LatLng } from "./geo";
import { CATEGORY_META } from "./places";

export type PlaceBounds = [[number, number], [number, number]];
export type MapFilterMode = "all" | "day" | "day-nearby";
export const DEFAULT_NEARBY_RADIUS_METERS = 5000;
export const ROUTE_SOURCE_ID = "day-route-source";

export interface BoundsResult { bounds: PlaceBounds; isSinglePoint: boolean; }
export interface CategoryPinStyle { category: PlaceCategory; label: string; color: string; svgPath: string; }

export interface RouteFeatureProperties {
  from_stop_id: string;
  to_stop_id: string;
  mode: TravelMode;
  is_estimate: boolean;
  is_dashed: boolean;
  distance_meters: number;
  duration_seconds: number;
}

export interface RouteFeature {
  type: "Feature";
  geometry: { type: "LineString"; coordinates: [number, number][] };
  properties: RouteFeatureProperties;
}

export interface RouteFeatureCollection {
  type: "FeatureCollection";
  features: RouteFeature[];
}

export interface MapPinItem {
  place: Place;
  stopNumber: number | null;
  isFaded: boolean;
  isUnscheduled: boolean;
}

const routeLayer = (
  id: string,
  filter: maplibregl.FilterSpecification,
  color: string,
  width: number,
  opacity: number,
  dasharray?: number[],
): maplibregl.LineLayerSpecification => ({
  id, type: "line", source: ROUTE_SOURCE_ID, filter,
  layout: { "line-join": "round", "line-cap": "round" },
  paint: dasharray
    ? { "line-color": color, "line-width": width, "line-opacity": opacity, "line-dasharray": dasharray }
    : { "line-color": color, "line-width": width, "line-opacity": opacity },
});

export const ROUTE_LAYER_SPECS: readonly maplibregl.LineLayerSpecification[] = [
  routeLayer("day-route-walk", ["all", ["==", ["get", "mode"], "walk"], ["!=", ["get", "is_estimate"], true]], "#0d9488", 4, 0.9, [1.2, 1.2]),
  routeLayer("day-route-bike", ["all", ["==", ["get", "mode"], "bike"], ["!=", ["get", "is_estimate"], true]], "#16a34a", 4, 0.9),
  routeLayer("day-route-drive", ["all", ["==", ["get", "mode"], "drive"], ["!=", ["get", "is_estimate"], true]], "#2563eb", 4.5, 0.9),
  routeLayer("day-route-transit", ["==", ["get", "mode"], "transit"], "#d97706", 3.5, 0.9, [2, 2]),
  routeLayer("day-route-estimate", ["all", ["!=", ["get", "mode"], "transit"], ["==", ["get", "is_estimate"], true]], "#d97706", 3.5, 0.85, [2, 2]),
];

const PIN_SVG_PATHS: Record<PlaceCategory, string> = {
  food: "M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7",
  coffee: "M10 2v2M14 2v2M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1M6 2v2",
  drinks: "M8 22h8M7 10h10M12 15v7M12 15a5 5 0 0 0 5-5c0-2-.5-4-2-8H9c-1.5 4-2 6-2 8a5 5 0 0 0 5 5Z",
  activity: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm4.2 5.8-2.1 6.3-6.3 2.1 2.1-6.3 6.3-2.1Z",
  other: "M12 3l1.9 5.8H20l-4.9 3.6 1.9 5.8L12 14.6l-5 3.6 1.9-5.8L4 8.8h6.1L12 3Z",
};

export function getCategoryPinStyle(category: PlaceCategory): CategoryPinStyle {
  const meta = CATEGORY_META[category];
  return { category, label: meta.label, color: meta.color, svgPath: PIN_SVG_PATHS[category] };
}

export function computePlacesBounds(places: ReadonlyArray<Pick<Place, "lat" | "lng">>): BoundsResult | null {
  let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
  let count = 0;
  for (const p of places) {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) continue;
    count += 1;
    if (p.lng < minLng) minLng = p.lng;
    if (p.lng > maxLng) maxLng = p.lng;
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
  }
  if (count === 0) return null;
  return { bounds: [[minLng, minLat], [maxLng, maxLat]], isSinglePoint: minLng === maxLng && minLat === maxLat };
}

export function roundCoord(value: number): number {
  const rounded = Math.round(value * 1_000_000) / 1_000_000;
  return rounded === 0 ? 0 : rounded;
}

/** Builds a GeoJSON LineString FeatureCollection annotated with leg travel mode and estimate flags. */
export function buildRouteFeatureCollection(legs: readonly DayRouteLeg[]): RouteFeatureCollection {
  const features: RouteFeature[] = [];
  for (const leg of legs) {
    const rawCoords = leg.geometry_geojson?.coordinates ?? [];
    const coordinates = rawCoords.filter(
      (pt): pt is [number, number] => Array.isArray(pt) && pt.length >= 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1]),
    );
    if (coordinates.length < 2) continue;
    features.push({
      type: "Feature",
      geometry: { type: "LineString", coordinates },
      properties: {
        from_stop_id: leg.from_stop_id,
        to_stop_id: leg.to_stop_id,
        mode: leg.mode,
        is_estimate: leg.is_estimate,
        is_dashed: leg.is_estimate || leg.mode === "transit",
        distance_meters: leg.distance_meters,
        duration_seconds: leg.duration_seconds,
      },
    });
  }
  return { type: "FeatureCollection", features };
}

const stopToPlace = (stop: DayStop, day: DayWithStops, byId: ReadonlyMap<string, Place>): Place =>
  byId.get(stop.place_id) ?? {
    ...stop.place,
    scheduled_days: [{ day_id: day.id, date: day.date, day_number: day.day_number, stop_id: stop.id }],
  };

/** Computes visible map pins, stop numbers, and faded nearby unscheduled candidates for the active filter mode. */
export function computeMapPinItems(
  places: readonly Place[],
  activeDay: DayWithStops | null,
  mode: MapFilterMode,
  tripCenter?: LatLng | null,
  nearbyRadiusMeters = DEFAULT_NEARBY_RADIUS_METERS,
): MapPinItem[] {
  const effectiveMode: MapFilterMode = activeDay ? mode : "all";
  if (effectiveMode === "all" || !activeDay) {
    return places.map((place) => ({ place, stopNumber: null, isFaded: false, isUnscheduled: place.scheduled_days.length === 0 }));
  }

  const byId = new Map(places.map((p) => [p.id, p]));
  const orderedStops = [...activeDay.stops].sort((a, b) => a.position - b.position);
  const stopItems: MapPinItem[] = orderedStops.map((stop, idx) => ({
    place: stopToPlace(stop, activeDay, byId),
    stopNumber: idx + 1,
    isFaded: false,
    isUnscheduled: false,
  }));

  if (effectiveMode === "day") return stopItems;

  const dayPlaceIds = new Set(orderedStops.map((s) => s.place_id));
  const stopAnchors = orderedStops.map((s) => s.place).filter(hasFiniteCoords);
  const anchors: LatLng[] = stopAnchors.length > 0 ? stopAnchors : hasFiniteCoords(tripCenter) ? [tripCenter] : [];

  const nearbyItems: MapPinItem[] = [];
  for (const place of places) {
    if (place.scheduled_days.length > 0 || dayPlaceIds.has(place.id) || !hasFiniteCoords(place)) continue;
    if (anchors.length > 0) {
      const minDist = Math.min(...anchors.map((a) => haversineMeters(a.lat, a.lng, place.lat, place.lng)));
      if (minDist > nearbyRadiusMeters) continue;
    }
    nearbyItems.push({ place, stopNumber: null, isFaded: true, isUnscheduled: true });
  }
  return [...stopItems, ...nearbyItems];
}