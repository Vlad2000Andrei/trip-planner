import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DayWithStops } from "../api/days";
import type { Place } from "../api/places";
import type { TripSummary } from "../api/trips";
import { TripWorkspace } from "./TripWorkspace";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const urlOf = (input: RequestInfo | URL) => (typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);
const ts = "2026-05-01T00:00:00Z";

const trip: TripSummary = {
  id: "trip-kyoto", title: "Kyoto Autumn", description: null, start_date: "2099-10-12", end_date: "2099-10-13",
  center_lat: 35.0116, center_lng: 135.7681, default_zoom: 13, status: "upcoming", day_count: 2, place_count: 2,
  accommodation_count: 0, transport_count: 0, created_at: ts, updated_at: ts,
};
const initialPlaces: Place[] = [
  { id: "p-1", trip_id: "trip-kyoto", name: "Nishiki Market", category: "food", priority: "must_do", status: "shortlist", lat: 35.005, lng: 135.7649, address: null, neighborhood: "Nakagyo", url: null, estimated_duration_min: 90, tags: [], notes: null, scheduled_days: [{ day_id: "d-1", date: "2099-10-12", day_number: 1, stop_id: "s-1" }], created_at: ts, updated_at: ts },
  { id: "p-2", trip_id: "trip-kyoto", name: "Weekenders Coffee", category: "coffee", priority: "idea", status: "shortlist", lat: 35.006, lng: 135.763, address: null, neighborhood: "Nakagyo", url: null, estimated_duration_min: 30, tags: [], notes: null, scheduled_days: [{ day_id: "d-1", date: "2099-10-12", day_number: 1, stop_id: "s-2" }], created_at: ts, updated_at: ts },
];
const initialDays: DayWithStops[] = [
  {
    id: "d-1", trip_id: "trip-kyoto", date: "2099-10-12", day_number: 1, title: null, default_travel_mode: "walk", notes: null,
    stops: [
      { id: "s-1", day_id: "d-1", place_id: "p-1", position: 0, start_time: "10:00", duration_min: null, travel_mode_to_next: null, notes: null, place: initialPlaces[0], created_at: ts, updated_at: ts },
      { id: "s-2", day_id: "d-1", place_id: "p-2", position: 1, start_time: null, duration_min: null, travel_mode_to_next: null, notes: null, place: initialPlaces[1], created_at: ts, updated_at: ts },
    ],
    staying_accommodations: [], check_out_accommodations: [], transports: [], created_at: ts, updated_at: ts,
  },
  { id: "d-2", trip_id: "trip-kyoto", date: "2099-10-13", day_number: 2, title: null, default_travel_mode: "walk", notes: null, stops: [], staying_accommodations: [], check_out_accommodations: [], transports: [], created_at: ts, updated_at: ts },
];

describe("Day Planner flow integration", () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => { vi.unstubAllGlobals(); fetchMock.mockReset(); });

  it("updates day mode, edits stop, rolls back failed reorder then succeeds, and syncs removed stop to Shortlists", async () => {
    const user = userEvent.setup();
    const rectSpy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const li = this.closest("li");
      const idx = li?.parentElement ? Array.from(li.parentElement.children).indexOf(li) : 0;
      const top = Math.max(0, idx) * 100;
      return { top, bottom: top + 80, left: 0, right: 300, width: 300, height: 80, x: 0, y: top, toJSON: () => ({}) };
    });
    const days = structuredClone(initialDays);
    let failReorder = true;

    fetchMock.mockImplementation((input, init) => {
      const [url, method] = [urlOf(input), init?.method ?? "GET"];
      if (url === "/api/v1/trips/trip-kyoto") return Promise.resolve(json(trip));
      if (url === "/api/v1/trips/trip-kyoto/places") return Promise.resolve(json(initialPlaces));
      if (url === "/api/v1/trips/trip-kyoto/days") return Promise.resolve(json(days));
      if (url === "/api/v1/days/d-1" && method === "PATCH") { days[0] = { ...days[0], ...JSON.parse(String(init?.body)) }; return Promise.resolve(json(days[0])); }
      if (url === "/api/v1/stops/s-1" && method === "PATCH") { days[0].stops[0] = { ...days[0].stops[0], ...JSON.parse(String(init?.body)) }; return Promise.resolve(json(days[0].stops[0])); }
      if (url === "/api/v1/days/d-1/stops/reorder" && method === "PUT") {
        if (failReorder) { failReorder = false; return Promise.resolve(json({ error: { code: "VALIDATION_ERROR", message: "Reorder rejected" } }, 400)); }
        const { stop_ids } = JSON.parse(String(init?.body)) as { stop_ids: string[] };
        days[0].stops = stop_ids.map((id, idx) => ({ ...days[0].stops.find((s) => s.id === id)!, position: idx }));
        return Promise.resolve(json(days[0]));
      }
      if (url === "/api/v1/stops/s-2" && method === "DELETE") { days[0].stops = days[0].stops.filter((s) => s.id !== "s-2"); return Promise.resolve(new Response(null, { status: 204 })); }
      return Promise.resolve(json({ error: { code: "NOT_FOUND", message: "Not found" } }, 404));
    });

    try {
      render(<MemoryRouter initialEntries={["/trips/trip-kyoto"]}><Routes><Route path="/trips/:tripId" element={<TripWorkspace initialTab="day-planner" />} /></Routes></MemoryRouter>);
      expect(await screen.findByText("Nishiki Market")).toBeInTheDocument();

      await user.selectOptions(screen.getByLabelText(/default travel mode/i), "bike");
      await waitFor(() => expect(screen.getByLabelText(/default travel mode/i)).toHaveValue("bike"));

      await user.click(screen.getByRole("button", { name: /edit nishiki market/i }));
      const card = screen.getByText("Nishiki Market").closest("li")!;
      await user.clear(within(card).getByLabelText(/duration/i));
      await user.type(within(card).getByLabelText(/duration/i), "75");
      await user.click(within(card).getByRole("button", { name: /^save$/i }));
      await waitFor(() => expect(within(screen.getByText("Nishiki Market").closest("li")!).getByText("1h 15m")).toBeInTheDocument());

      const handle = screen.getByRole("button", { name: /reorder nishiki market/i });
      handle.focus();
      await user.keyboard(" {ArrowDown} ");
      expect(await screen.findByRole("alert")).toHaveTextContent(/reorder rejected/i);
      expect(screen.getAllByRole("listitem").map((el) => el.textContent)).toSatisfy(([a, b]: string[]) => a.includes("Nishiki Market") && b.includes("Weekenders Coffee"));

      handle.focus();
      await user.keyboard(" {ArrowDown} ");
      await waitFor(() => expect(screen.getAllByRole("listitem")[0]).toHaveTextContent("Weekenders Coffee"));

      await user.click(screen.getByRole("button", { name: /remove weekenders coffee from day/i }));
      await waitFor(() => expect(screen.queryByText("Weekenders Coffee")).not.toBeInTheDocument());

      await user.click(screen.getByRole("tab", { name: "Shortlists" }));
      expect(within(screen.getByText("Weekenders Coffee").closest("li")!).getByText("Unscheduled")).toBeInTheDocument();
    } finally {
      rectSpy.mockRestore();
    }
  });

  it("preserves reordered stops when an earlier PATCH /days/:id resolves later", async () => {
    const user = userEvent.setup();
    const rectSpy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const li = this.closest("li");
      const idx = li?.parentElement ? Array.from(li.parentElement.children).indexOf(li) : 0;
      const top = Math.max(0, idx) * 100;
      return { top, bottom: top + 80, left: 0, right: 300, width: 300, height: 80, x: 0, y: top, toJSON: () => ({}) };
    });
    const days = structuredClone(initialDays);
    let resolvePatchDay!: (r: Response) => void;

    fetchMock.mockImplementation((input, init) => {
      const [url, method] = [urlOf(input), init?.method ?? "GET"];
      if (url === "/api/v1/trips/trip-kyoto") return Promise.resolve(json(trip));
      if (url === "/api/v1/trips/trip-kyoto/places") return Promise.resolve(json(initialPlaces));
      if (url === "/api/v1/trips/trip-kyoto/days") return Promise.resolve(json(days));
      if (url === "/api/v1/days/d-1" && method === "PATCH") return new Promise<Response>((r) => { resolvePatchDay = r; });
      if (url === "/api/v1/days/d-1/stops/reorder" && method === "PUT") {
        const { stop_ids } = JSON.parse(String(init?.body)) as { stop_ids: string[] };
        days[0].stops = stop_ids.map((id, idx) => ({ ...days[0].stops.find((s) => s.id === id)!, position: idx }));
        return Promise.resolve(json(days[0]));
      }
      return Promise.resolve(json({ error: { code: "NOT_FOUND", message: "Not found" } }, 404));
    });

    try {
      render(<MemoryRouter initialEntries={["/trips/trip-kyoto"]}><Routes><Route path="/trips/:tripId" element={<TripWorkspace initialTab="day-planner" />} /></Routes></MemoryRouter>);
      expect(await screen.findByText("Nishiki Market")).toBeInTheDocument();

      await user.selectOptions(screen.getByLabelText(/default travel mode/i), "drive");
      const handle = screen.getByRole("button", { name: /reorder nishiki market/i });
      handle.focus();
      await user.keyboard(" {ArrowDown} ");
      await waitFor(() => expect(screen.getAllByRole("listitem")[0]).toHaveTextContent("Weekenders Coffee"));

      resolvePatchDay(json({ ...initialDays[0], default_travel_mode: "drive" }));
      await waitFor(() => expect(screen.getByLabelText(/default travel mode/i)).toHaveValue("drive"));
      expect(screen.getAllByRole("listitem")[0]).toHaveTextContent("Weekenders Coffee");
    } finally {
      rectSpy.mockRestore();
    }
  });
});
