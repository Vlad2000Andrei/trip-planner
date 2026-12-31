import type { Place, PlaceCategory } from "../api/places";
import { CATEGORY_META } from "./places";

export type PlaceBounds = [[number, number], [number, number]];

export interface BoundsResult {
  bounds: PlaceBounds;
  isSinglePoint: boolean;
}

export interface CategoryPinStyle {
  category: PlaceCategory;
  label: string;
  color: string;
  svgPath: string;
}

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
  return {
    bounds: [[minLng, minLat], [maxLng, maxLat]],
    isSinglePoint: minLng === maxLng && minLat === maxLat,
  };
}

export function roundCoord(value: number): number {
  const rounded = Math.round(value * 1_000_000) / 1_000_000;
  return rounded === 0 ? 0 : rounded;
}
