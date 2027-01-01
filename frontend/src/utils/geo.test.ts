import { describe, expect, it } from "vitest";
import type { DayStop } from "../api/days";
import type { Place } from "../api/places";
import { formatDistance, formatDuration, formatRouteDelta, getDayProximityOrigin, haversineMeters, sortPlacesByProximity } from "./geo";

const ts = "2026-05-01T00:00:00Z";
const makePlace = (id: string, name: string, lat: number, lng: number): Place => ({
  id, trip_id: "t-1", name, category: "food", priority: "idea", status: "shortlist", lat, lng,
  address: null, neighborhood: null, url: null, estimated_duration_min: 45, tags: [], notes: null, scheduled_days: [], created_at: ts, updated_at: ts,
});
const makeStop = (id: string, lat: number, lng: number): DayStop => ({
  id, day_id: "d-1", place_id: `p-${id}`, position: 0, start_time: null, duration_min: null, travel_mode_to_next: null, notes: null,
  place: makePlace(`p-${id}`, `Stop ${id}`, lat, lng), created_at: ts, updated_at: ts,
});

describe("geo utils", () => {
  it("computes Haversine distance in meters", () => {
    expect(haversineMeters(35.005, 135.7649, 35.005, 135.7649)).toBe(0);
    const dist = haversineMeters(35.005, 135.7649, 34.9949, 135.785);
    expect(dist).toBeGreaterThan(2050);
    expect(dist).toBeLessThan(2250);
    expect(haversineMeters(34.9949, 135.785, 35.005, 135.7649)).toBeCloseTo(dist, 6);
  });

  it("formats distance and duration cleanly", () => {
    expect([formatDistance(0), formatDistance(-12), formatDistance(Number.NaN), formatDistance(850), formatDistance(999.6), formatDistance(1100), formatDistance(12450)])
      .toEqual(["0 m", "0 m", "0 m", "850 m", "1.0 km", "1.1 km", "12.5 km"]);
    expect([formatDuration(0), formatDuration(-5), formatDuration(Number.NaN), formatDuration(20), formatDuration(660), formatDuration(3570), formatDuration(3600), formatDuration(4500)])
      .toEqual(["0 min", "0 min", "0 min", "1 min", "11 min", "1 hr", "1 hr", "1 hr 15 min"]);
  });

  it("resolves proximity origin from last_stop, centroid, tripCenter, or null", () => {
    const stops = [makeStop("s1", 35.0, 135.7), makeStop("s2", 35.02, 135.74)];
    expect(getDayProximityOrigin(stops, { lat: 35.1, lng: 135.8 })).toEqual({ lat: 35.02, lng: 135.74, source: "last_stop" });
    const centroid = getDayProximityOrigin(stops, null, "centroid");
    expect(centroid?.source).toBe("centroid");
    expect(centroid?.lat).toBeCloseTo(35.01, 6);
    expect(centroid?.lng).toBeCloseTo(135.72, 6);
    expect(getDayProximityOrigin([], { lat: 35.0116, lng: 135.7681 })).toEqual({ lat: 35.0116, lng: 135.7681, source: "trip_center" });
    expect(getDayProximityOrigin([], null)).toBeNull();
  });

  it("sorts places by proximity with alphabetical tie-break and null-origin fallback", () => {
    const [far, nearB, nearA, bad] = [makePlace("p1", "Arashiyama", 35.0094, 135.6668), makePlace("p2", "B Cafe", 35.0055, 135.765), makePlace("p3", "A Cafe", 35.0055, 135.765), makePlace("p4", "Z Invalid", Number.NaN, 135.7)];
    const ranked = sortPlacesByProximity([far, nearB, bad, nearA], { lat: 35.005, lng: 135.7649 });
    expect(ranked.map((r) => r.place.id)).toEqual(["p3", "p2", "p1", "p4"]);
    expect(ranked[0].distanceMeters).toBeLessThan(100);
    expect(ranked[3].distanceMeters).toBeNull();
    expect(sortPlacesByProximity([far, nearB, nearA], null).map((r) => [r.place.id, r.distanceMeters])).toEqual([["p3", null], ["p1", null], ["p2", null]]);
  });

  it("formats route optimization deltas across positive, zero, negative, mixed, and non-finite inputs", () => {
    expect(formatRouteDelta(1100, 720)).toEqual({ kind: "saved", distanceLabel: "1.1 km", durationLabel: "12 min", summary: "Saves 12 min · 1.1 km" });
    expect(formatRouteDelta(0, 0)).toEqual({ kind: "unchanged", distanceLabel: "0 m", durationLabel: "0 min", summary: "No change (0 min · 0 m)" });
    expect(formatRouteDelta(Number.NaN, Number.POSITIVE_INFINITY).kind).toBe("unchanged");
    expect(formatRouteDelta(-350, -180)).toEqual({ kind: "longer", distanceLabel: "350 m", durationLabel: "3 min", summary: "Adds 3 min · 350 m" });
    expect(formatRouteDelta(-200, 120)).toEqual({ kind: "mixed", distanceLabel: "+200 m", durationLabel: "-2 min", summary: "-2 min · +200 m" });
  });
});
