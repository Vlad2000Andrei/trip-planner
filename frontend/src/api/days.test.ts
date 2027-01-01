import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./client";
import { addDayStop, deleteDayStop, getDayRoute, listDays, optimizeDayOrder, reorderDayStops, updateDay, updateDayStop, type DayRouteResponse, type DayStop, type DayWithStops, type OptimizeDayResponse } from "./days";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const ts = "2026-05-01T00:00:00Z";
const sampleStop: DayStop = {
  id: "stop-1", day_id: "day-1", place_id: "place-1", position: 0, start_time: "09:30", duration_min: 60, travel_mode_to_next: "walk", notes: "Meet",
  place: { id: "place-1", trip_id: "trip-1", name: "Nishiki Market", category: "food", priority: "must_do", status: "shortlist", lat: 35.005, lng: 135.7649, address: null, neighborhood: "Nakagyo", url: null, estimated_duration_min: 90, tags: [], notes: null, created_at: ts, updated_at: ts },
  created_at: ts, updated_at: ts,
};
const sampleDay: DayWithStops = {
  id: "day-1", trip_id: "trip-1", date: "2099-10-12", day_number: 1, title: "Downtown", default_travel_mode: "walk", notes: null,
  stops: [sampleStop], staying_accommodations: [], check_out_accommodations: [], transports: [], created_at: ts, updated_at: ts,
};

describe("days API client", () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => vi.stubGlobal("fetch", fetchMock));
  afterEach(() => { vi.unstubAllGlobals(); fetchMock.mockReset(); });

  it("listDays and updateDay call expected endpoints with AbortSignal and null clears", async () => {
    fetchMock.mockResolvedValueOnce(json([sampleDay]));
    const c = new AbortController();
    expect(await listDays("trip/1", c.signal)).toEqual([sampleDay]);
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/trips/trip%2F1/days", expect.objectContaining({ signal: c.signal }));

    fetchMock.mockResolvedValueOnce(json(sampleDay));
    const req = { title: null, default_travel_mode: "bike" as const, notes: "Rain backup" };
    expect(await updateDay("day/1", req)).toEqual(sampleDay);
    expect(fetchMock).toHaveBeenLastCalledWith("/api/v1/days/day%2F1", expect.objectContaining({ method: "PATCH", body: JSON.stringify(req) }));
  });

  it("addDayStop, updateDayStop, deleteDayStop, and reorderDayStops send expected contracts", async () => {
    fetchMock.mockResolvedValueOnce(json(sampleStop, 201));
    await addDayStop("day/1", { place_id: "place-1", position: 0 });
    expect(fetchMock).toHaveBeenLastCalledWith("/api/v1/days/day%2F1/stops", expect.objectContaining({ method: "POST", body: JSON.stringify({ place_id: "place-1", position: 0 }) }));

    fetchMock.mockResolvedValueOnce(json(sampleStop));
    await updateDayStop("stop/1", { start_time: null, duration_min: 45, travel_mode_to_next: null });
    expect(fetchMock).toHaveBeenLastCalledWith("/api/v1/stops/stop%2F1", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ start_time: null, duration_min: 45, travel_mode_to_next: null }) }));

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(deleteDayStop("stop/1")).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenLastCalledWith("/api/v1/stops/stop%2F1", expect.objectContaining({ method: "DELETE" }));

    fetchMock.mockResolvedValueOnce(json(sampleDay));
    await reorderDayStops("day/1", ["s-2", "s-1"]);
    expect(fetchMock).toHaveBeenLastCalledWith("/api/v1/days/day%2F1/stops/reorder", expect.objectContaining({ method: "PUT", body: JSON.stringify({ stop_ids: ["s-2", "s-1"] }) }));
  });

  it("propagates ApiError on 400 and 409", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { code: "VALIDATION_ERROR", message: "Bad stop_ids" } }, 400));
    await expect(reorderDayStops("day-1", [])).rejects.toMatchObject({ status: 400, code: "VALIDATION_ERROR" } satisfies Partial<ApiError>);
    fetchMock.mockResolvedValueOnce(json({ error: { code: "PLACE_ALREADY_SCHEDULED", message: "Duplicate" } }, 409));
    await expect(addDayStop("day-1", { place_id: "place-1" })).rejects.toMatchObject({ status: 409, code: "PLACE_ALREADY_SCHEDULED" });
  });

  it("getDayRoute fetches route with optional hotel anchors and AbortSignal", async () => {
    const route: DayRouteResponse = {
      day_id: "day-1", date: "2099-10-12", default_travel_mode: "walk",
      total_distance_meters: 850, total_duration_seconds: 660,
      legs: [{
        from_stop_id: "s-1", to_stop_id: "s-2", mode: "walk", provider: "valhalla", is_estimate: false,
        distance_meters: 850, duration_seconds: 660,
        geometry_geojson: { type: "LineString", coordinates: [[135.7649, 35.005], [135.763, 35.006]] },
        external_maps_url: "https://www.google.com/maps/dir/?api=1&travelmode=walking",
      }],
    };
    const c = new AbortController();
    fetchMock.mockResolvedValueOnce(json(route));
    expect(await getDayRoute("day/1", undefined, c.signal)).toEqual(route);
    expect(fetchMock).toHaveBeenLastCalledWith("/api/v1/days/day%2F1/route", expect.objectContaining({ signal: c.signal }));

    fetchMock.mockResolvedValueOnce(json(route));
    await getDayRoute("day/1", { includeHotelAnchors: true });
    expect(fetchMock).toHaveBeenLastCalledWith("/api/v1/days/day%2F1/route?include_hotel_anchors=true", expect.any(Object));
  });

  it("optimizeDayOrder sends apply/include_hotel_anchors query params and propagates 409/502 errors", async () => {
    const resp: OptimizeDayResponse = {
      day_id: "day-1", applied: false, unchanged: false,
      current_stop_ids: ["s-1", "s-2"], optimized_stop_ids: ["s-2", "s-1"],
      current_distance_meters: 2400, current_duration_seconds: 1800,
      optimized_distance_meters: 1500, optimized_duration_seconds: 1100,
      saved_distance_meters: 900, saved_duration_seconds: 700,
      stops: [sampleStop],
    };
    const c = new AbortController();
    fetchMock.mockResolvedValueOnce(json(resp));
    expect(await optimizeDayOrder("day/1", undefined, c.signal)).toEqual(resp);
    expect(fetchMock).toHaveBeenLastCalledWith("/api/v1/days/day%2F1/optimize?apply=false", expect.objectContaining({ method: "POST", signal: c.signal }));

    fetchMock.mockResolvedValueOnce(json({ ...resp, applied: true }));
    await optimizeDayOrder("day/1", { apply: true, include_hotel_anchors: true });
    expect(fetchMock).toHaveBeenLastCalledWith("/api/v1/days/day%2F1/optimize?apply=true&include_hotel_anchors=true", expect.objectContaining({ method: "POST" }));

    fetchMock.mockResolvedValueOnce(json({ error: { code: "STOPS_CHANGED", message: "Stops changed" } }, 409));
    await expect(optimizeDayOrder("day-1", { apply: true })).rejects.toMatchObject({ status: 409, code: "STOPS_CHANGED" });
    fetchMock.mockResolvedValueOnce(json({ error: { code: "BAD_GATEWAY", message: "Valhalla down" } }, 502));
    await expect(optimizeDayOrder("day-1")).rejects.toMatchObject({ status: 502, code: "BAD_GATEWAY" });
  });
});
