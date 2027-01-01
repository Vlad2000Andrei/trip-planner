import { describe, expect, it } from "vitest";
import type { DayRouteLeg, DayWithStops } from "../api/days";
import type { Place } from "../api/places";
import { PLACE_CATEGORIES } from "./places";
import {
  buildArcLineString, buildRouteFeatureCollection, buildTransportArcFeatureCollection,
  computeMapPinItems, computePlacesBounds, computeTransportHubPins, computeVisibleStays,
  computeVisibleTransports, getCategoryPinStyle, getLegKind, roundCoord, splitDayRouteLegs,
} from "./mapGeometry";

const ts = "2026-05-01T00:00:00Z";
const mkPlace = (id: string, lat: number, lng: number, scheduled = false): Place => ({
  id, trip_id: "t-1", name: `Place ${id}`, category: "food", priority: "idea", status: "shortlist",
  lat, lng, address: null, neighborhood: null, url: null, estimated_duration_min: 30, tags: [], notes: null,
  scheduled_days: scheduled ? [{ day_id: "d-2", date: "2099-10-13", day_number: 2, stop_id: `s-${id}` }] : [],
  created_at: ts, updated_at: ts,
});

const mkLeg = (overrides: Partial<DayRouteLeg> = {}): DayRouteLeg => ({
  from_stop_id: "s-1", to_stop_id: "s-2", mode: "walk", provider: "valhalla", is_estimate: false,
  distance_meters: 420, duration_seconds: 310,
  geometry_geojson: { type: "LineString", coordinates: [[135.7649, 35.005], [135.763, 35.006]] },
  external_maps_url: "https://www.google.com/maps/dir/?api=1",
  ...overrides,
});

describe("mapGeometry", () => {
  it("computes bounds for 0, 1, identical, and multiple places while ignoring non-finite coords", () => {
    expect(computePlacesBounds([])).toBeNull();
    expect(computePlacesBounds([{ lat: Number.NaN, lng: 135 }])).toBeNull();

    expect(computePlacesBounds([{ lat: 35.006, lng: 135.763 }])).toEqual({
      bounds: [
        [135.763, 35.006],
        [135.763, 35.006],
      ],
      isSinglePoint: true,
    });

    expect(
      computePlacesBounds([
        { lat: 35.006, lng: 135.763 },
        { lat: 35.006, lng: 135.763 },
      ]),
    ).toEqual({
      bounds: [
        [135.763, 35.006],
        [135.763, 35.006],
      ],
      isSinglePoint: true,
    });

    expect(
      computePlacesBounds([
        { lat: 35.006, lng: 135.763 },
        { lat: 34.967, lng: 135.772 },
        { lat: 35.039, lng: 135.729 },
      ]),
    ).toEqual({
      bounds: [
        [135.729, 34.967],
        [135.772, 35.039],
      ],
      isSinglePoint: false,
    });
  });

  it("returns distinct pin colors, labels, and SVG paths for every PlaceCategory", () => {
    const styles = PLACE_CATEGORIES.map((c) => getCategoryPinStyle(c));
    const colors = new Set(styles.map((s) => s.color));
    const paths = new Set(styles.map((s) => s.svgPath));
    expect(colors.size).toBe(PLACE_CATEGORIES.length);
    expect(paths.size).toBe(PLACE_CATEGORIES.length);
    for (const style of styles) {
      expect(style.label.length).toBeGreaterThan(0);
      expect(style.svgPath.length).toBeGreaterThan(0);
    }
  });

  it("rounds coordinates to 6 decimals and normalizes -0 to 0", () => {
    expect(roundCoord(35.01234567)).toBe(35.012346);
    expect(roundCoord(-0.0000001)).toBe(0);
    expect(Object.is(roundCoord(-0.0000001), -0)).toBe(false);
  });

  it("builds route GeoJSON FeatureCollection with mode/estimate flags and coordinate sanitization", () => {
    expect(buildRouteFeatureCollection([])).toEqual({ type: "FeatureCollection", features: [] });

    const fc = buildRouteFeatureCollection([
      mkLeg({ mode: "walk", is_estimate: false }),
      mkLeg({ from_stop_id: "s-2", to_stop_id: "s-3", mode: "drive", is_estimate: true }),
      mkLeg({ from_stop_id: "s-3", to_stop_id: "s-4", mode: "transit", is_estimate: true }),
      mkLeg({
        from_stop_id: "s-4",
        to_stop_id: "s-5",
        mode: "bike",
        geometry_geojson: { type: "LineString", coordinates: [[135.76, 35.01], [Number.NaN, 35.02], [135.77, 35.03]] },
      }),
      mkLeg({
        from_stop_id: "s-5",
        to_stop_id: "s-6",
        geometry_geojson: { type: "LineString", coordinates: [[135.76, 35.01], [Number.POSITIVE_INFINITY, 35.02]] },
      }),
    ]);

    expect(fc.type).toBe("FeatureCollection");
    expect(fc.features).toHaveLength(4);
    expect(fc.features[0]?.properties).toMatchObject({ mode: "walk", is_estimate: false, is_dashed: false });
    expect(fc.features[1]?.properties).toMatchObject({ mode: "drive", is_estimate: true, is_dashed: true });
    expect(fc.features[2]?.properties).toMatchObject({ mode: "transit", is_estimate: true, is_dashed: true });
    expect(fc.features[3]?.geometry.coordinates).toEqual([[135.76, 35.01], [135.77, 35.03]]);
  });

  it("computes map pin items across all, day, and day-nearby modes with proximity and draft fallbacks", () => {
    const p1 = mkPlace("p-1", 35.005, 135.7649, true);
    const pNear = mkPlace("p-near", 35.006, 135.763, false);
    const pFar = mkPlace("p-far", 35.017, 135.6713, false); // ~8.6 km away
    const pOtherDay = mkPlace("p-other", 35.0055, 135.764, true);
    const places = [p1, pNear, pFar, pOtherDay];

    const day1: DayWithStops = {
      id: "d-1", trip_id: "t-1", date: "2099-10-12", day_number: 1, title: null, default_travel_mode: "walk", notes: null,
      stops: [{ id: "s-1", day_id: "d-1", place_id: "p-1", position: 0, start_time: null, duration_min: null, travel_mode_to_next: null, notes: null, place: p1, created_at: ts, updated_at: ts }],
      staying_accommodations: [], check_out_accommodations: [], transports: [], created_at: ts, updated_at: ts,
    };

    expect(computeMapPinItems(places, day1, "all")).toHaveLength(4);
    expect(computeMapPinItems(places, null, "day-nearby")).toHaveLength(4);

    const dayOnly = computeMapPinItems(places, day1, "day");
    expect(dayOnly.map((item) => [item.place.id, item.stopNumber, item.isFaded])).toEqual([["p-1", 1, false]]);

    const nearby = computeMapPinItems(places, day1, "day-nearby", null, 3000);
    expect(nearby.map((item) => [item.place.id, item.stopNumber, item.isFaded, item.isUnscheduled])).toEqual([
      ["p-1", 1, false, false],
      ["p-near", null, true, true],
    ]);

    const emptyDay: DayWithStops = { ...day1, stops: [] };
    const fromCenter = computeMapPinItems(places, emptyDay, "day-nearby", { lat: 35.005, lng: 135.7649 }, 3000);
    expect(fromCenter.map((item) => item.place.id)).toEqual(["p-near"]);
  });

  it("builds curved GeoJSON arcs with exact endpoints, midpoint curvature, segment counts, and guards", () => {
    for (const [from, to, segs, expectedLen] of [
      [[139.7671, 35.6812], [135.7588, 34.9858], undefined, 25],
      [[135.75, 35.0], [135.75, 36.0], 8, 9], // due north tie-breaker
      [[135.0, 35.0], [136.0, 35.0], 1, 3], // clamps segments >= 2
    ] as const) {
      const arc = buildArcLineString(from, to, segs);
      expect(arc).not.toBeNull();
      const coords = arc!.geometry.coordinates;
      expect(coords).toHaveLength(expectedLen);
      expect(coords[0]).toEqual(from);
      expect(coords[coords.length - 1]).toEqual(to);
      const mid = coords[Math.floor(coords.length / 2)]!;
      const linearMid: [number, number] = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
      expect(Math.hypot(mid[0] - linearMid[0], mid[1] - linearMid[1])).toBeGreaterThan(0.01);
    }

    for (const [from, to] of [
      [[135.75, 35.0], [135.75, 35.0]],
      [[Number.NaN, 35.0], [135.75, 35.0]],
      [[135.75, 35.0], [135.75, Number.POSITIVE_INFINITY]],
    ] as const) {
      expect(buildArcLineString(from, to)).toBeNull();
    }
  });

  it("splits route leg kinds and filters visible stays, transport hubs, and arcs by map mode", () => {
    const legStart = mkLeg({ kind: "hotel_start", from_stop_id: "acc-1", to_stop_id: "s-1" });
    const legMid = mkLeg({ from_stop_id: "s-1", to_stop_id: "s-2" }); // undefined kind -> stop
    const legEnd = mkLeg({ kind: "hotel_end", from_stop_id: "s-2", to_stop_id: "acc-1" });
    expect(getLegKind(legMid)).toBe("stop");
    expect(splitDayRouteLegs([legStart, legMid, legEnd])).toEqual({
      hotelStartLeg: legStart,
      stopLegs: [legMid],
      hotelEndLeg: legEnd,
    });

    const stay1 = { id: "acc-1", trip_id: "t-1", name: "Kanra", address: null, lat: 34.99, lng: 135.76, check_in_date: "2099-10-12", check_in_time: null, check_out_date: "2099-10-14", check_out_time: null, booking_ref: null, url: null, notes: null, created_at: ts, updated_at: ts };
    const stayNoCoord = { ...stay1, id: "acc-2", name: "NoGeo", lat: null, lng: null };
    const tr1 = { id: "tr-1", trip_id: "t-1", mode: "train" as const, title: "Nozomi", carrier: null, reference_number: null, booking_ref: null, departure_location: "Tokyo", departure_lat: 35.68, departure_lng: 139.77, arrival_location: "Kyoto", arrival_lat: 34.99, arrival_lng: 135.76, departure_date: "2099-10-12", departure_time: null, arrival_date: null, arrival_time: null, notes: null, created_at: ts, updated_at: ts };
    const trPartial = { ...tr1, id: "tr-2", departure_lat: null, departure_lng: null, arrival_location: "Osaka" };
    const day1: DayWithStops = {
      id: "d-1", trip_id: "t-1", date: "2099-10-12", day_number: 1, title: null, default_travel_mode: "walk", notes: null, stops: [],
      staying_accommodations: [{ ...stay1, is_check_in: true }, { ...stayNoCoord, is_check_in: false }],
      check_out_accommodations: [stay1],
      transports: [{ ...tr1, day_role: "same_day" }],
      created_at: ts, updated_at: ts,
    };

    expect(computeVisibleStays([stay1, stayNoCoord], day1, "all").map((s) => s.accommodation.id)).toEqual(["acc-1"]);
    expect(computeVisibleStays([stay1, stayNoCoord], day1, "day")).toEqual([
      { accommodation: stay1, isActiveDay: true, isCheckIn: true, isCheckOut: true },
    ]);
    expect(computeVisibleTransports([tr1, trPartial], day1, "day").map((t) => t.id)).toEqual(["tr-1"]);
    expect(computeTransportHubPins([tr1, trPartial]).map((h) => h.id)).toEqual(["tr-1:dep", "tr-1:arr", "tr-2:arr"]);
    expect(buildTransportArcFeatureCollection([tr1, trPartial]).features).toHaveLength(1);
  });
});
