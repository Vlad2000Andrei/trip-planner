import type { TravelMode } from "../api/days";
import { hasFiniteCoords } from "./geo";

export interface MapsTarget { name?: string | null; address?: string | null; lat?: number | null; lng?: number | null; }
export interface MapsLinks { googleUrl: string | null; appleUrl: string | null; }

const GOOGLE_MODES: Record<TravelMode, string> = { walk: "walking", bike: "bicycling", drive: "driving", transit: "transit" };
const APPLE_MODES: Record<TravelMode, string> = { walk: "w", bike: "c", drive: "d", transit: "r" };

const normCoord = (n: number) => (Math.abs(n) < 5e-7 ? 0 : n);
const formatCoords = (lat: number, lng: number) => `${normCoord(lat).toFixed(6)},${normCoord(lng).toFixed(6)}`;

function formatLabel(target: MapsTarget): string | null {
  const parts = [target.name?.trim(), target.address?.trim()].filter((v): v is string => Boolean(v));
  return parts.length === 0 ? null : parts.length === 2 && parts[0] === parts[1] ? parts[0]! : parts.join(", ");
}

const formatPoint = (target: MapsTarget) =>
  hasFiniteCoords(target) ? formatCoords(target.lat, target.lng) : formatLabel(target);

/** Builds a Google Maps search or directions URL for a place, stay, or hub. */
export function buildGoogleMapsUrl(target: MapsTarget, mode?: TravelMode, origin?: MapsTarget): string | null {
  const dest = formatPoint(target);
  if (!dest) return null;
  const orig = origin ? formatPoint(origin) : null;
  if (mode !== undefined || orig !== null) {
    const url = new URL("https://www.google.com/maps/dir/");
    url.searchParams.set("api", "1");
    if (orig) url.searchParams.set("origin", orig);
    url.searchParams.set("destination", dest);
    if (mode) url.searchParams.set("travelmode", GOOGLE_MODES[mode]);
    return url.toString();
  }
  const url = new URL("https://www.google.com/maps/search/");
  url.searchParams.set("api", "1");
  url.searchParams.set("query", dest);
  return url.toString();
}

/** Builds an Apple Maps pin or directions URL for a place, stay, or hub. */
export function buildAppleMapsUrl(target: MapsTarget, mode?: TravelMode, origin?: MapsTarget): string | null {
  const dest = formatPoint(target);
  if (!dest) return null;
  const orig = origin ? formatPoint(origin) : null;
  const url = new URL("https://maps.apple.com/");
  if (mode !== undefined || orig !== null) {
    if (orig) url.searchParams.set("saddr", orig);
    url.searchParams.set("daddr", dest);
    if (mode) url.searchParams.set("dirflg", APPLE_MODES[mode]);
    return url.toString();
  }
  if (hasFiniteCoords(target)) {
    url.searchParams.set("ll", formatCoords(target.lat, target.lng));
    const label = formatLabel(target);
    if (label) url.searchParams.set("q", label);
  } else {
    url.searchParams.set("q", dest);
  }
  return url.toString();
}

/** Returns both Google Maps and Apple Maps deep-link URLs for a target. */
export const buildMapsLinks = (target: MapsTarget, mode?: TravelMode, origin?: MapsTarget): MapsLinks => ({
  googleUrl: buildGoogleMapsUrl(target, mode, origin),
  appleUrl: buildAppleMapsUrl(target, mode, origin),
});
