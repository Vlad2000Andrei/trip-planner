import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as maplibregl from "maplibre-gl";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Place } from "../api/places";
import type { TripSummary } from "../api/trips";
import { DEFAULT_MAP_CENTER, DEFAULT_MAP_ZOOM } from "../components/mapConfig";
import { TripWorkspace } from "./TripWorkspace";

const urlOf = (input: RequestInfo | URL) =>
  typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const kyotoTrip: TripSummary = {
  id: "trip-kyoto", title: "Kyoto Autumn", description: "Temples and tea",
  start_date: "2099-10-12", end_date: "2099-10-18", center_lat: 35.0116, center_lng: 135.7681, default_zoom: 13,
  status: "upcoming", day_count: 7, place_count: 2, accommodation_count: 1, transport_count: 1,
  created_at: "2026-05-01T00:00:00Z", updated_at: "2026-05-01T00:00:00Z",
};

const samplePlaces: Place[] = [
  {
    id: "p-1", trip_id: "trip-kyoto", name: "Weekenders Coffee", category: "coffee", priority: "must_do", status: "shortlist",
    lat: 35.006, lng: 135.763, address: null, neighborhood: "Nakagyo", url: null, estimated_duration_min: 30, tags: [], notes: null,
    scheduled_days: [], created_at: "2026-05-01T00:00:00Z", updated_at: "2026-05-01T00:00:00Z",
  },
  {
    id: "p-2", trip_id: "trip-kyoto", name: "Nishiki Market", category: "food", priority: "idea", status: "shortlist",
    lat: 35.005, lng: 135.7649, address: null, neighborhood: null, url: null, estimated_duration_min: 90, tags: [], notes: null,
    scheduled_days: [{ day_id: "d-1", date: "2099-10-12", day_number: 1, stop_id: "s-1" }, { day_id: "d-3", date: "2099-10-14", day_number: 3, stop_id: "s-2" }],
    created_at: "2026-05-01T00:00:00Z", updated_at: "2026-05-01T00:00:00Z",
  },
];

const renderWorkspace = (path = "/trips/trip-kyoto", props?: { onAddPlace?: () => void }) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/trips/:tripId" element={<TripWorkspace {...props} />} />
      </Routes>
    </MemoryRouter>,
  );

describe("TripWorkspace", () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => { vi.unstubAllGlobals(); fetchMock.mockReset(); });

  it("renders split-screen shell, header, places summary, and centers BaseMap on trip coordinates", async () => {
    const user = userEvent.setup();
    const onAddPlace = vi.fn();
    fetchMock.mockImplementation((input) => {
      const url = urlOf(input);
      if (url === "/api/v1/trips/trip-kyoto") return Promise.resolve(json(kyotoTrip));
      if (url === "/api/v1/trips/trip-kyoto/places") return Promise.resolve(json(samplePlaces));
      return Promise.resolve(json({ error: { code: "NOT_FOUND", message: "Not found" } }, 404));
    });

    renderWorkspace("/trips/trip-kyoto", { onAddPlace });
    expect(screen.getByRole("status", { name: /loading trip/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /add place/i })).toBeDisabled();

    expect(await screen.findByRole("heading", { name: "Kyoto Autumn" })).toBeInTheDocument();
    expect(screen.getByText(/oct 12 – oct 18, 2099/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /back to trips/i })).toHaveAttribute("href", "/");

    const addBtn = screen.getByRole("button", { name: /add place/i });
    expect(addBtn).toBeEnabled();
    await user.click(addBtn);
    expect(onAddPlace).toHaveBeenCalledTimes(1);

    const panel = screen.getByRole("tabpanel");
    expect(within(panel).getByText(/2 saved places/i)).toBeInTheDocument();
    expect(within(panel).getByText("Weekenders Coffee")).toBeInTheDocument();
    expect(within(panel).getByText("Unscheduled")).toBeInTheDocument();
    expect(within(panel).getByText("Nishiki Market")).toBeInTheDocument();
    expect(within(panel).getByText("Day 1, Day 3")).toBeInTheDocument();

    const mapInstance = vi.mocked(maplibregl.Map).mock.results[0]?.value;
    await waitFor(() => expect(mapInstance.easeTo).toHaveBeenCalledWith({ center: [kyotoTrip.center_lng, kyotoTrip.center_lat], zoom: kyotoTrip.default_zoom }));
  });

  it("handles zero coordinates (0, 0) without falling back to default center", async () => {
    fetchMock.mockImplementation((input) =>
      urlOf(input) === "/api/v1/trips/trip-zero"
        ? Promise.resolve(json({ ...kyotoTrip, id: "trip-zero", center_lat: 0, center_lng: 0, default_zoom: 10 }))
        : Promise.resolve(json([])),
    );
    renderWorkspace("/trips/trip-zero");
    await screen.findByRole("heading", { name: "Kyoto Autumn" });
    const mapInstance = vi.mocked(maplibregl.Map).mock.results[0]?.value;
    await waitFor(() => expect(mapInstance.easeTo).toHaveBeenCalledWith({ center: [0, 0], zoom: 10 }));
    expect([0, 0]).not.toEqual(DEFAULT_MAP_CENTER);
  });

  it("keeps default map center/zoom when trip has null coordinates", async () => {
    fetchMock.mockImplementation((input) =>
      urlOf(input) === "/api/v1/trips/trip-draft"
        ? Promise.resolve(json({ ...kyotoTrip, id: "trip-draft", start_date: null, end_date: null, center_lat: null, center_lng: null, default_zoom: DEFAULT_MAP_ZOOM }))
        : Promise.resolve(json([])),
    );
    renderWorkspace("/trips/trip-draft");
    await screen.findByRole("heading", { name: "Kyoto Autumn" });
    expect(screen.getByText(/draft \(no dates\)/i)).toBeInTheDocument();
    expect(maplibregl.Map).toHaveBeenCalledWith(expect.objectContaining({ center: DEFAULT_MAP_CENTER, zoom: DEFAULT_MAP_ZOOM }));
    expect(vi.mocked(maplibregl.Map).mock.results[0]?.value.easeTo).not.toHaveBeenCalled();
  });

  it("switches tabs via click and keyboard arrows and shows M3/M4 placeholders", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation((input) =>
      urlOf(input) === "/api/v1/trips/trip-kyoto" ? Promise.resolve(json(kyotoTrip)) : Promise.resolve(json([])),
    );
    renderWorkspace();
    await screen.findByRole("heading", { name: "Kyoto Autumn" });

    const shortlistsTab = screen.getByRole("tab", { name: "Shortlists" });
    const dayPlannerTab = screen.getByRole("tab", { name: "Day Planner" });
    const logisticsTab = screen.getByRole("tab", { name: "Logistics" });

    expect(shortlistsTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveTextContent(/no saved places yet/i);

    await user.click(dayPlannerTab);
    expect(dayPlannerTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveTextContent(/no trip dates set yet/i);

    dayPlannerTab.focus();
    await user.keyboard("{ArrowRight}{ArrowRight}");
    expect(logisticsTab).toHaveFocus();
    expect(logisticsTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveTextContent(/no stays added yet/i);
  });

  it("renders dedicated 404 Trip not found state and generic error with retry", async () => {
    const user = userEvent.setup();
    let tripCalls = 0;
    fetchMock.mockImplementation((input) => {
      const url = urlOf(input);
      if (url === "/api/v1/trips/missing") return Promise.resolve(json({ error: { code: "NOT_FOUND", message: "Trip missing not found" } }, 404));
      if (url === "/api/v1/trips/trip-kyoto") {
        tripCalls += 1;
        return tripCalls === 1 ? Promise.resolve(json({ error: { code: "INTERNAL", message: "Database busy" } }, 500)) : Promise.resolve(json(kyotoTrip));
      }
      return Promise.resolve(json([]));
    });

    const first = renderWorkspace("/trips/missing");
    expect(await screen.findByRole("heading", { name: /trip not found/i })).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Day Planner" }));
    expect(screen.getByRole("heading", { name: /trip not found/i })).toBeInTheDocument();
    first.unmount();

    renderWorkspace("/trips/trip-kyoto");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/database busy/i);
    await user.click(within(alert).getByRole("button", { name: /retry/i }));
    expect(await screen.findByRole("heading", { name: "Kyoto Autumn" })).toBeInTheDocument();
  });

  it("allows retrying failed places load without losing loaded trip", async () => {
    const user = userEvent.setup();
    let placesCalls = 0;
    fetchMock.mockImplementation((input) => {
      const url = urlOf(input);
      if (url === "/api/v1/trips/trip-kyoto") return Promise.resolve(json(kyotoTrip));
      if (url === "/api/v1/trips/trip-kyoto/days") return Promise.resolve(json([]));
      placesCalls += 1;
      return placesCalls === 1
        ? Promise.resolve(json({ error: { code: "INTERNAL", message: "Places unavailable" } }, 500))
        : Promise.resolve(json(samplePlaces));
    });

    renderWorkspace();
    expect(await screen.findByRole("heading", { name: "Kyoto Autumn" })).toBeInTheDocument();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/places unavailable/i);
    await user.click(within(alert).getByRole("button", { name: /retry/i }));
    expect(await screen.findByText("Weekenders Coffee")).toBeInTheDocument();
  });

  it("aborts in-flight trip and places requests on tripId change and unmount", async () => {
    const user = userEvent.setup();
    const signals: AbortSignal[] = [];
    fetchMock.mockImplementation((_input, init) => {
      if (init?.signal) signals.push(init.signal);
      return new Promise<Response>(() => {});
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={["/trips/t-1"]}>
        <Link to="/trips/t-2">Switch trip</Link>
        <Routes>
          <Route path="/trips/:tripId" element={<TripWorkspace />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(signals).toHaveLength(5);
    expect(signals.every((s) => !s.aborted)).toBe(true);

    await user.click(screen.getByRole("link", { name: /switch trip/i }));
    expect(signals.slice(0, 5).every((s) => s.aborted)).toBe(true);
    expect(signals).toHaveLength(10);
    expect(signals.slice(5, 10).every((s) => !s.aborted)).toBe(true);

    unmount();
    expect(signals.every((s) => s.aborted)).toBe(true);
  });

  it("switches cleanly between desktop split-screen and <768px mobile 4-tab companion shell", async () => {
    const user = userEvent.setup();
    let isMobile = true;
    const listeners = new Set<(e: MediaQueryListEvent) => void>();
    vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
      get matches() { return isMobile; },
      media: query, onchange: null,
      addEventListener: (_: string, cb: (e: MediaQueryListEvent) => void) => listeners.add(cb),
      removeEventListener: (_: string, cb: (e: MediaQueryListEvent) => void) => listeners.delete(cb),
      addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })));
    let daysCalls = 0;
    fetchMock.mockImplementation((input) => {
      const url = urlOf(input);
      if (url === "/api/v1/trips/missing") return Promise.resolve(json({ error: { code: "NOT_FOUND", message: "Missing" } }, 404));
      if (url === "/api/v1/trips/trip-kyoto") return Promise.resolve(json(kyotoTrip));
      if (url === "/api/v1/trips/trip-kyoto/places") return Promise.resolve(json(samplePlaces));
      if (url === "/api/v1/trips/trip-kyoto/days") {
        daysCalls += 1;
        if (daysCalls === 1) return Promise.resolve(json({ error: { code: "INTERNAL", message: "Days unavailable" } }, 500));
        return Promise.resolve(json([{
          id: "d-1", trip_id: "trip-kyoto", date: "2099-10-12", day_number: 1, title: "Day One",
          default_travel_mode: "walk", notes: null, stops: [], staying_accommodations: [],
          check_out_accommodations: [], transports: [], created_at: "2026-05-01T00:00:00Z", updated_at: "2026-05-01T00:00:00Z",
        }]));
      }
      return Promise.resolve(json([]));
    });

    const missing = renderWorkspace("/trips/missing");
    expect(await screen.findByRole("heading", { name: /trip not found/i })).toBeInTheDocument();
    missing.unmount();

    renderWorkspace();
    const workspaceHeader = screen.getByRole("banner");
    expect(workspaceHeader.className).toContain("pl-[calc(1rem+env(safe-area-inset-left))]");
    expect(workspaceHeader.className).toContain("pr-[calc(1rem+env(safe-area-inset-right))]");
    expect(await screen.findByRole("navigation", { name: /mobile navigation/i })).toBeInTheDocument();
    expect(screen.queryByRole("tablist", { name: /workspace sections/i })).not.toBeInTheDocument();
    const mobileContent = workspaceHeader.nextElementSibling?.firstElementChild as HTMLElement;
    expect(mobileContent.className).toContain("pl-[calc(1rem+env(safe-area-inset-left))]");
    expect(mobileContent.className).toContain("pr-[calc(1rem+env(safe-area-inset-right))]");
    expect(mobileContent.className).toContain("pb-[calc(5rem+env(safe-area-inset-bottom))]");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/days unavailable/i);
    await user.click(within(alert).getByRole("button", { name: /retry/i }));
    expect(await screen.findByText(/no stops scheduled for day 1 yet/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Shortlists" }));
    expect(await screen.findByText("Weekenders Coffee")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /focus weekenders coffee/i }));
    expect(screen.getByRole("group", { name: /map filter/i })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Bookings" }));
    expect(screen.getByRole("heading", { name: /bookings/i })).toBeInTheDocument();

    await act(async () => {
      isMobile = false;
      for (const cb of listeners) cb({ matches: false } as MediaQueryListEvent);
    });
    expect(screen.queryByRole("navigation", { name: /mobile navigation/i })).not.toBeInTheDocument();
    expect(screen.getByRole("tablist", { name: /workspace sections/i })).toBeInTheDocument();
  });
});
