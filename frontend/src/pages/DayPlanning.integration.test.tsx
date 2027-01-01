import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as maplibregl from "maplibre-gl";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DayRouteResponse, DayStop, DayWithStops, OptimizeDayResponse, TravelMode } from "../api/days";
import type { Place } from "../api/places";
import type { TripSummary } from "../api/trips";
import { TripWorkspace } from "./TripWorkspace";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const urlOf = (input: RequestInfo | URL) => (typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);
const ts = "2026-05-01T00:00:00Z";
const trip: TripSummary = {
  id: "trip-kyoto", title: "Kyoto Autumn", description: null, start_date: "2099-10-12", end_date: "2099-10-13",
  center_lat: 35.0116, center_lng: 135.7681, default_zoom: 13, status: "upcoming", day_count: 2, place_count: 3, accommodation_count: 0, transport_count: 0, created_at: ts, updated_at: ts,
};
const mkPlace = (id: string, name: string, category: Place["category"], lat: number, lng: number, scheduled = false): Place => ({
  id, trip_id: "trip-kyoto", name, category, priority: "idea", status: "shortlist", lat, lng, address: null, neighborhood: "Nakagyo", url: null, estimated_duration_min: 45, tags: [], notes: null,
  scheduled_days: scheduled ? [{ day_id: "d-1", date: "2099-10-12", day_number: 1, stop_id: "s-1" }] : [], created_at: ts, updated_at: ts,
});

describe("Day planning PullShortlist & LegConnector integration", () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => { vi.unstubAllGlobals(); fetchMock.mockReset(); });

  it("pulls unscheduled place by proximity, refreshes route on leg mode change, and reverts Shortlists badge on remove", async () => {
    const user = userEvent.setup();
    const [p1, p2, p3] = [mkPlace("p-1", "Nishiki Market", "food", 35.005, 135.7649, true), mkPlace("p-2", "Weekenders Coffee", "coffee", 35.006, 135.763), mkPlace("p-3", "Arashiyama Bamboo", "activity", 35.017, 135.6713)];
    const places = [p1, p2, p3];
    const days: DayWithStops[] = [
      { id: "d-1", trip_id: "trip-kyoto", date: "2099-10-12", day_number: 1, title: null, default_travel_mode: "walk", notes: null, stops: [{ id: "s-1", day_id: "d-1", place_id: "p-1", position: 0, start_time: "10:00", duration_min: null, travel_mode_to_next: null, notes: null, place: p1, created_at: ts, updated_at: ts }], staying_accommodations: [], check_out_accommodations: [], transports: [], created_at: ts, updated_at: ts },
      { id: "d-2", trip_id: "trip-kyoto", date: "2099-10-13", day_number: 2, title: null, default_travel_mode: "walk", notes: null, stops: [], staying_accommodations: [], check_out_accommodations: [], transports: [], created_at: ts, updated_at: ts },
    ];

    fetchMock.mockImplementation((input, init) => {
      const [url, method] = [urlOf(input), init?.method ?? "GET"];
      if (url === "/api/v1/trips/trip-kyoto") return Promise.resolve(json(trip));
      if (url === "/api/v1/trips/trip-kyoto/places") return Promise.resolve(json(places));
      if (url === "/api/v1/trips/trip-kyoto/days") return Promise.resolve(json(days));
      if (url === "/api/v1/days/d-1/stops" && method === "POST") {
        const { place_id } = JSON.parse(String(init?.body)) as { place_id: string };
        const stop: DayStop = { id: `s-${days[0].stops.length + 1}`, day_id: "d-1", place_id, position: days[0].stops.length, start_time: null, duration_min: null, travel_mode_to_next: null, notes: null, place: places.find((p) => p.id === place_id)!, created_at: ts, updated_at: ts };
        days[0].stops.push(stop);
        return Promise.resolve(json(stop, 201));
      }
      if (url === "/api/v1/stops/s-1" && method === "PATCH") {
        const body = JSON.parse(String(init?.body)) as { travel_mode_to_next?: TravelMode | null };
        days[0].stops[0] = { ...days[0].stops[0], travel_mode_to_next: body.travel_mode_to_next ?? null };
        return Promise.resolve(json(days[0].stops[0]));
      }
      if (url === "/api/v1/stops/s-2" && method === "DELETE") { days[0].stops = days[0].stops.filter((s) => s.id !== "s-2"); return Promise.resolve(new Response(null, { status: 204 })); }
      if (url === "/api/v1/days/d-1/route") {
        const [s0, s1] = [days[0].stops[0], days[0].stops[1]];
        const mode = s0?.travel_mode_to_next ?? days[0].default_travel_mode;
        const route: DayRouteResponse = {
          day_id: "d-1", date: "2099-10-12", default_travel_mode: days[0].default_travel_mode, total_distance_meters: s1 ? (mode === "transit" ? 1800 : 850) : 0, total_duration_seconds: s1 ? (mode === "transit" ? 480 : 660) : 0,
          legs: s1 ? [{ from_stop_id: s0.id, to_stop_id: s1.id, mode, provider: mode === "transit" ? "estimate" : "valhalla", is_estimate: mode === "transit", distance_meters: mode === "transit" ? 1800 : 850, duration_seconds: mode === "transit" ? 480 : 660, geometry_geojson: { type: "LineString", coordinates: [[135.7649, 35.005], [135.763, 35.006]] }, external_maps_url: `https://www.google.com/maps/dir/?api=1&travelmode=${mode === "transit" ? "transit" : "walking"}` }] : [],
        };
        return Promise.resolve(json(route));
      }
      return Promise.resolve(json({ error: { code: "NOT_FOUND", message: "Not found" } }, 404));
    });

    render(<MemoryRouter initialEntries={["/trips/trip-kyoto"]}><Routes><Route path="/trips/:tripId" element={<TripWorkspace initialTab="day-planner" />} /></Routes></MemoryRouter>);
    expect(await screen.findByText("Nishiki Market")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /\+ pull from shortlist/i }));
    const modal = screen.getByRole("dialog", { name: /pull from shortlist/i });
    expect(within(modal).getAllByRole("listitem").map((el) => el.textContent)).toSatisfy(([a, b]: string[]) => a.includes("Weekenders Coffee") && b.includes("Arashiyama Bamboo"));

    await user.click(within(modal).getByRole("button", { name: /add weekenders coffee to day 1/i }));
    await waitFor(() => expect(within(modal).queryByText("Weekenders Coffee")).not.toBeInTheDocument());
    await user.click(within(modal).getByRole("button", { name: /close modal/i }));
    expect(await screen.findByText(/walk · 11 min · 850 m/i)).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText(/travel mode from nishiki market to weekenders coffee/i), "transit");
    expect(await screen.findByText(/transit · 8 min · 1\.8 km/i)).toBeInTheDocument();
    expect(screen.getByText("Est.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /transit in google maps/i })).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Shortlists" }));
    expect(within(screen.getByText("Weekenders Coffee").closest("li")!).getByText("Day 1")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Day Planner" }));
    await user.click(screen.getByRole("button", { name: /remove weekenders coffee from day/i }));
    await waitFor(() => expect(screen.queryByText("Weekenders Coffee")).not.toBeInTheDocument());
    await user.click(screen.getByRole("tab", { name: "Shortlists" }));
    expect(within(screen.getByText("Weekenders Coffee").closest("li")!).getByText("Unscheduled")).toBeInTheDocument();
  });

  it("waits for PUT /reorder to commit before fetching GET /route so leg connectors stay in sync", async () => {
    const user = userEvent.setup();
    const rectSpy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const li = this.closest("li");
      const idx = li?.parentElement ? Array.from(li.parentElement.children).indexOf(li) : 0;
      const top = Math.max(0, idx) * 100;
      return { top, bottom: top + 80, left: 0, right: 300, width: 300, height: 80, x: 0, y: top, toJSON: () => ({}) };
    });
    const [p1, p2] = [mkPlace("p-1", "Nishiki Market", "food", 35.005, 135.7649, true), mkPlace("p-2", "Weekenders Coffee", "coffee", 35.006, 135.763, true)];
    const days: DayWithStops[] = [{
      id: "d-1", trip_id: "trip-kyoto", date: "2099-10-12", day_number: 1, title: null, default_travel_mode: "walk", notes: null,
      stops: [
        { id: "s-1", day_id: "d-1", place_id: "p-1", position: 0, start_time: null, duration_min: null, travel_mode_to_next: null, notes: null, place: p1, created_at: ts, updated_at: ts },
        { id: "s-2", day_id: "d-1", place_id: "p-2", position: 1, start_time: null, duration_min: null, travel_mode_to_next: null, notes: null, place: p2, created_at: ts, updated_at: ts },
      ],
      staying_accommodations: [], check_out_accommodations: [], transports: [], created_at: ts, updated_at: ts,
    }];
    let resolveReorder!: () => void;
    let routeCalls = 0;

    fetchMock.mockImplementation((input, init) => {
      const [url, method] = [urlOf(input), init?.method ?? "GET"];
      if (url === "/api/v1/trips/trip-kyoto") return Promise.resolve(json(trip));
      if (url === "/api/v1/trips/trip-kyoto/places") return Promise.resolve(json([p1, p2]));
      if (url === "/api/v1/trips/trip-kyoto/days") return Promise.resolve(json(days));
      if (url === "/api/v1/days/d-1/stops/reorder" && method === "PUT") {
        return new Promise<Response>((r) => {
          resolveReorder = () => {
            const { stop_ids } = JSON.parse(String(init?.body)) as { stop_ids: string[] };
            days[0].stops = stop_ids.map((id, idx) => ({ ...days[0].stops.find((s) => s.id === id)!, position: idx }));
            r(json(days[0]));
          };
        });
      }
      if (url === "/api/v1/days/d-1/route") {
        routeCalls += 1;
        const [s0, s1] = [days[0].stops[0], days[0].stops[1]];
        const rev = s0.id === "s-2";
        return Promise.resolve(json({
          day_id: "d-1", date: "2099-10-12", default_travel_mode: "walk",
          total_distance_meters: rev ? 920 : 850, total_duration_seconds: rev ? 720 : 660,
          legs: [{
            from_stop_id: s0.id, to_stop_id: s1.id, mode: "walk", provider: "valhalla", is_estimate: false,
            distance_meters: rev ? 920 : 850, duration_seconds: rev ? 720 : 660,
            geometry_geojson: { type: "LineString", coordinates: [[135.7649, 35.005], [135.763, 35.006]] },
            external_maps_url: "https://www.google.com/maps/dir/?api=1&travelmode=walking",
          }],
        } satisfies DayRouteResponse));
      }
      return Promise.resolve(json({ error: { code: "NOT_FOUND", message: "Not found" } }, 404));
    });

    try {
      render(<MemoryRouter initialEntries={["/trips/trip-kyoto"]}><Routes><Route path="/trips/:tripId" element={<TripWorkspace initialTab="day-planner" />} /></Routes></MemoryRouter>);
      expect(await screen.findByText(/walk · 11 min · 850 m/i)).toBeInTheDocument();
      expect(routeCalls).toBe(1);

      const handle = screen.getByRole("button", { name: /reorder nishiki market/i });
      handle.focus();
      await user.keyboard(" {ArrowDown} ");
      expect(screen.getAllByRole("listitem")[0]).toHaveTextContent("Weekenders Coffee");
      expect(routeCalls).toBe(1);

      resolveReorder();
      expect(await screen.findByText(/walk · 12 min · 920 m/i)).toBeInTheDocument();
      expect(routeCalls).toBe(2);
    } finally {
      rectSpy.mockRestore();
    }
  });

  it("updates map route layer when switching days and schedules nearby unscheduled pin via Add to Day", async () => {
    const user = userEvent.setup();
    const p1 = mkPlace("p-1", "Nishiki Market", "food", 35.005, 135.7649, true);
    const p2 = mkPlace("p-2", "Weekenders Coffee", "coffee", 35.006, 135.763);
    const p3 = { ...mkPlace("p-3", "Kiyomizu-dera", "activity", 34.9949, 135.785), scheduled_days: [{ day_id: "d-2", date: "2099-10-13", day_number: 2, stop_id: "s-21" }] };
    const p4 = { ...mkPlace("p-4", "Gion Corner", "activity", 35.003, 135.775), scheduled_days: [{ day_id: "d-2", date: "2099-10-13", day_number: 2, stop_id: "s-22" }] };
    const days: DayWithStops[] = [
      { id: "d-1", trip_id: "trip-kyoto", date: "2099-10-12", day_number: 1, title: null, default_travel_mode: "walk", notes: null, stops: [{ id: "s-1", day_id: "d-1", place_id: "p-1", position: 0, start_time: null, duration_min: null, travel_mode_to_next: null, notes: null, place: p1, created_at: ts, updated_at: ts }], staying_accommodations: [], check_out_accommodations: [], transports: [], created_at: ts, updated_at: ts },
      {
        id: "d-2", trip_id: "trip-kyoto", date: "2099-10-13", day_number: 2, title: null, default_travel_mode: "bike", notes: null,
        stops: [
          { id: "s-21", day_id: "d-2", place_id: "p-3", position: 0, start_time: null, duration_min: null, travel_mode_to_next: null, notes: null, place: p3, created_at: ts, updated_at: ts },
          { id: "s-22", day_id: "d-2", place_id: "p-4", position: 1, start_time: null, duration_min: null, travel_mode_to_next: null, notes: null, place: p4, created_at: ts, updated_at: ts },
        ],
        staying_accommodations: [], check_out_accommodations: [], transports: [], created_at: ts, updated_at: ts,
      },
    ];

    fetchMock.mockImplementation((input, init) => {
      const [url, method] = [urlOf(input), init?.method ?? "GET"];
      if (url === "/api/v1/trips/trip-kyoto") return Promise.resolve(json(trip));
      if (url === "/api/v1/trips/trip-kyoto/places") return Promise.resolve(json([p1, p2, p3, p4]));
      if (url === "/api/v1/trips/trip-kyoto/days") return Promise.resolve(json(days));
      if (url === "/api/v1/days/d-1/stops" && method === "POST") {
        const stop: DayStop = { id: "s-2", day_id: "d-1", place_id: "p-2", position: 1, start_time: null, duration_min: null, travel_mode_to_next: null, notes: null, place: p2, created_at: ts, updated_at: ts };
        days[0].stops.push(stop);
        return Promise.resolve(json(stop, 201));
      }
      if (url === "/api/v1/days/d-1/route") {
        return Promise.resolve(json({ day_id: "d-1", date: "2099-10-12", default_travel_mode: "walk", total_distance_meters: 240, total_duration_seconds: 180, legs: [{ from_stop_id: "s-1", to_stop_id: "s-2", mode: "walk", provider: "valhalla", is_estimate: false, distance_meters: 240, duration_seconds: 180, geometry_geojson: { type: "LineString", coordinates: [[135.7649, 35.005], [135.763, 35.006]] }, external_maps_url: "https://maps.google.com" }] } satisfies DayRouteResponse));
      }
      if (url === "/api/v1/days/d-2/route") {
        return Promise.resolve(json({ day_id: "d-2", date: "2099-10-13", default_travel_mode: "bike", total_distance_meters: 1400, total_duration_seconds: 360, legs: [{ from_stop_id: "s-21", to_stop_id: "s-22", mode: "bike", provider: "valhalla", is_estimate: false, distance_meters: 1400, duration_seconds: 360, geometry_geojson: { type: "LineString", coordinates: [[135.785, 34.9949], [135.775, 35.003]] }, external_maps_url: "https://maps.google.com" }] } satisfies DayRouteResponse));
      }
      return Promise.resolve(json({ error: { code: "NOT_FOUND", message: "Not found" } }, 404));
    });

    render(<MemoryRouter initialEntries={["/trips/trip-kyoto"]}><Routes><Route path="/trips/:tripId" element={<TripWorkspace initialTab="day-planner" />} /></Routes></MemoryRouter>);
    expect(await screen.findByText("Nishiki Market")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^selected day$/i }));
    await user.click(screen.getByRole("tab", { name: /day 2/i }));
    expect(await screen.findByText(/bike · 6 min · 1\.4 km/i)).toBeInTheDocument();

    const map = vi.mocked(maplibregl.Map).mock.results[0]!.value as ReturnType<typeof import("../test/setup").createMockMapInstance>;
    await waitFor(() => {
      const src = map.getSource("day-route-source") as { data?: { features?: Array<{ properties?: { mode?: string } }> } } | undefined;
      expect(src?.data?.features?.[0]?.properties?.mode).toBe("bike");
    });

    await user.click(screen.getByRole("tab", { name: /day 1/i }));
    await user.click(screen.getByRole("button", { name: /^day \+ nearby unscheduled$/i }));
    const nearPin = vi.mocked(maplibregl.Marker).mock.results.map((r) => r.value.getElement().querySelector("button") as HTMLButtonElement).find((b) => b.dataset.placeId === "p-2")!;
    await user.click(nearPin);
    await user.click(within(screen.getByRole("dialog", { name: "Weekenders Coffee" })).getByRole("button", { name: /add to day/i }));

    expect(await screen.findByText(/walk · 3 min · 240 m/i)).toBeInTheDocument();
    await waitFor(() => {
      const src = map.getSource("day-route-source") as { data?: { features?: Array<{ properties?: { mode?: string } }> } } | undefined;
      expect(src?.data?.features?.[0]?.properties?.mode).toBe("walk");
    });
    await user.click(screen.getByRole("tab", { name: "Shortlists" }));
    expect(within(screen.getByText("Weekenders Coffee").closest("li")!).getByText("Day 1")).toBeInTheDocument();
  });

  it("previews and applies Optimize Day Order, refreshing timeline stop order and map route GeoJSON", async () => {
    const user = userEvent.setup();
    const p1 = mkPlace("p-1", "Nishiki Market", "food", 35.005, 135.7649, true);
    const p2 = mkPlace("p-2", "Kiyomizu-dera", "activity", 34.9949, 135.785, true);
    const p3 = mkPlace("p-3", "Gion Corner", "activity", 35.003, 135.775, true);
    const p4 = mkPlace("p-4", "Fushimi Inari", "activity", 34.9671, 135.7727, true);
    const places = [p1, p2, p3, p4];
    const mkStop = (id: string, place: Place, position: number): DayStop => ({
      id, day_id: "d-1", place_id: place.id, position, start_time: null, duration_min: null, travel_mode_to_next: null, notes: null, place, created_at: ts, updated_at: ts,
    });
    const days: DayWithStops[] = [{
      id: "d-1", trip_id: "trip-kyoto", date: "2099-10-12", day_number: 1, title: null, default_travel_mode: "walk", notes: null,
      stops: [mkStop("s-1", p1, 0), mkStop("s-2", p2, 1), mkStop("s-3", p3, 2), mkStop("s-4", p4, 3)],
      staying_accommodations: [], check_out_accommodations: [], transports: [], created_at: ts, updated_at: ts,
    }];
    const optStops = [days[0].stops[0], { ...days[0].stops[2], position: 1 }, { ...days[0].stops[1], position: 2 }, days[0].stops[3]];
    const optBase: OptimizeDayResponse = {
      day_id: "d-1", applied: false, unchanged: false,
      current_stop_ids: ["s-1", "s-2", "s-3", "s-4"], optimized_stop_ids: ["s-1", "s-3", "s-2", "s-4"],
      current_distance_meters: 5200, current_duration_seconds: 3600,
      optimized_distance_meters: 4100, optimized_duration_seconds: 2880,
      saved_distance_meters: 1100, saved_duration_seconds: 720, stops: optStops,
    };

    fetchMock.mockImplementation((input, init) => {
      const [url, method] = [urlOf(input), init?.method ?? "GET"];
      if (url === "/api/v1/trips/trip-kyoto") return Promise.resolve(json(trip));
      if (url === "/api/v1/trips/trip-kyoto/places") return Promise.resolve(json(places));
      if (url === "/api/v1/trips/trip-kyoto/days") return Promise.resolve(json(days));
      if (url === "/api/v1/days/d-1/optimize?apply=false" && method === "POST") return Promise.resolve(json(optBase));
      if (url === "/api/v1/days/d-1/optimize?apply=true" && method === "POST") {
        days[0] = { ...days[0], stops: optStops };
        return Promise.resolve(json({ ...optBase, applied: true }));
      }
      if (url === "/api/v1/days/d-1/route") {
        const optimized = days[0].stops[1].id === "s-3";
        return Promise.resolve(json({
          day_id: "d-1", date: "2099-10-12", default_travel_mode: "walk",
          total_distance_meters: optimized ? 4100 : 5200, total_duration_seconds: optimized ? 2880 : 3600,
          legs: [{
            from_stop_id: days[0].stops[0].id, to_stop_id: days[0].stops[1].id, mode: "walk", provider: "valhalla", is_estimate: false,
            distance_meters: optimized ? 900 : 1900, duration_seconds: optimized ? 600 : 1320,
            geometry_geojson: { type: "LineString", coordinates: optimized ? [[135.7649, 35.005], [135.775, 35.003]] : [[135.7649, 35.005], [135.785, 34.9949]] },
            external_maps_url: "https://maps.google.com",
          }],
        } satisfies DayRouteResponse));
      }
      return Promise.resolve(json({ error: { code: "NOT_FOUND", message: "Not found" } }, 404));
    });

    render(<MemoryRouter initialEntries={["/trips/trip-kyoto"]}><Routes><Route path="/trips/:tripId" element={<TripWorkspace initialTab="day-planner" />} /></Routes></MemoryRouter>);
    expect(await screen.findByText(/1 hr · 5\.2 km/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^selected day$/i }));

    const map = vi.mocked(maplibregl.Map).mock.results[0]!.value as ReturnType<typeof import("../test/setup").createMockMapInstance>;
    await waitFor(() => {
      const src = map.getSource("day-route-source") as { data?: { features?: Array<{ geometry?: { coordinates?: number[][] } }> } } | undefined;
      expect(src?.data?.features?.[0]?.geometry?.coordinates?.[1]).toEqual([135.785, 34.9949]);
    });

    await user.click(screen.getByRole("button", { name: /optimize day order/i }));
    const dialog = await screen.findByRole("dialog", { name: /optimize day order/i });
    expect(await within(dialog).findByText(/saves 12 min · 1\.1 km/i)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: /apply order/i }));

    await waitFor(() => expect(screen.queryByRole("dialog", { name: /optimize day order/i })).not.toBeInTheDocument());
    expect(await screen.findByText(/48 min · 4\.1 km/i)).toBeInTheDocument();
    const stopItems = within(screen.getByRole("list", { name: /day 1 stops/i })).getAllByRole("listitem");
    expect(stopItems.map((el) => el.textContent)).toSatisfy(
      ([a, b, c, d]: string[]) => a.includes("Nishiki Market") && b.includes("Gion Corner") && c.includes("Kiyomizu-dera") && d.includes("Fushimi Inari"),
    );
    await waitFor(() => {
      const src = map.getSource("day-route-source") as { data?: { features?: Array<{ geometry?: { coordinates?: number[][] } }> } } | undefined;
      expect(src?.data?.features?.[0]?.geometry?.coordinates?.[1]).toEqual([135.775, 35.003]);
    });
  });
});
