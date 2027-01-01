import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DayRouteResponse, DayStop, DayWithStops, TravelMode } from "../api/days";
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
});
