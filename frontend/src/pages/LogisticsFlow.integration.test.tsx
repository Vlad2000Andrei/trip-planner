import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as maplibregl from "maplibre-gl";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import type { DayRouteResponse, DayWithStops, OptimizeDayResponse } from "../api/days";
import type { Accommodation, Transport } from "../api/logistics";
import type { Place } from "../api/places";
import type { TripSummary } from "../api/trips";

const urlOf = (input: RequestInfo | URL) => (typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const trip: TripSummary = {
  id: "trip-kyoto", title: "Kyoto Autumn", description: null, start_date: "2099-10-12", end_date: "2099-10-14",
  center_lat: 35.0116, center_lng: 135.7681, default_zoom: 13, status: "upcoming", day_count: 3, place_count: 0,
  accommodation_count: 0, transport_count: 0, created_at: "t", updated_at: "t",
};
const baseDay: DayWithStops = {
  id: "d-1", trip_id: trip.id, date: "2099-10-12", day_number: 1, title: null, default_travel_mode: "walk",
  notes: null, stops: [], staying_accommodations: [], check_out_accommodations: [], transports: [], created_at: "t", updated_at: "t",
};

describe("Logistics flow integration", () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => { vi.unstubAllGlobals(); fetchMock.mockReset(); });

  const baseReply = (url: string, onDays: () => void): Response | null => {
    if (url === "/api/v1/health") return json({ status: "ok", database: "ok", version: "0.1.0" });
    if (url === `/api/v1/trips/${trip.id}`) return json(trip);
    if (url === `/api/v1/trips/${trip.id}/places`) return json([]);
    if (url === `/api/v1/trips/${trip.id}/days`) { onDays(); return json([baseDay]); }
    return null;
  };

  it("creates via Photon, copies ref, focuses map, edits to ungeocoded, deletes, and resyncs days", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    let stays: Accommodation[] = [];
    let daysCalls = 0;

    fetchMock.mockImplementation((input, init) => {
      const [url, method] = [urlOf(input), init?.method ?? "GET"];
      const base = baseReply(url, () => { daysCalls += 1; });
      if (base) return Promise.resolve(base);
      if (url.startsWith("/api/v1/geo/search")) return Promise.resolve(json([{ name: "Hotel Kanra Kyoto", address: "190 Kitamachi", neighborhood: "Shimogyo", lat: 34.991, lng: 135.759, osm_type: "node", osm_id: 99, category_hint: "other" }]));
      if (url === `/api/v1/trips/${trip.id}/transports` && method === "GET") return Promise.resolve(json([]));
      if (url === `/api/v1/trips/${trip.id}/accommodations` && method === "GET") return Promise.resolve(json(stays));
      if (url === `/api/v1/trips/${trip.id}/accommodations` && method === "POST") { stays = [{ id: "acc-1", trip_id: trip.id, ...JSON.parse(String(init?.body)), created_at: "t", updated_at: "t" }]; return Promise.resolve(json(stays[0], 201)); }
      if (url === "/api/v1/accommodations/acc-1" && method === "PATCH") { stays = [{ ...stays[0], ...JSON.parse(String(init?.body)) }]; return Promise.resolve(json(stays[0])); }
      if (url === "/api/v1/accommodations/acc-1" && method === "DELETE") { stays = []; return Promise.resolve(new Response(null, { status: 204 })); }
      return Promise.resolve(json({ error: { code: "NOT_FOUND", message: "Not found" } }, 404));
    });

    render(<MemoryRouter initialEntries={[`/trips/${trip.id}`]}><App /></MemoryRouter>);
    await screen.findByRole("heading", { name: "Kyoto Autumn" });
    await user.click(screen.getByRole("tab", { name: "Logistics" }));
    expect(await screen.findByText(/no stays added yet/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /add your first stay/i }));
    const modal = screen.getByRole("dialog", { name: /add stay/i });
    await user.type(within(modal).getByLabelText(/address search/i), "Kanra");
    await user.click(await within(modal).findByRole("option", { name: /hotel kanra kyoto/i }));
    fireEvent.change(within(modal).getByLabelText(/check-in date/i), { target: { value: "2099-10-12" } });
    fireEvent.change(within(modal).getByLabelText(/check-out date/i), { target: { value: "2099-10-14" } });
    await user.type(within(modal).getByLabelText(/booking reference/i), "KANRA-42");
    await user.click(within(modal).getByRole("button", { name: /^add stay$/i }));

    expect(await screen.findByRole("heading", { name: "Hotel Kanra Kyoto" })).toBeInTheDocument();
    await waitFor(() => expect(daysCalls).toBe(2));
    await user.click(screen.getByRole("button", { name: /copy booking reference/i }));
    expect(writeText).toHaveBeenCalledWith("KANRA-42");

    const mapInstance = vi.mocked(maplibregl.Map).mock.results[0]?.value;
    await user.click(screen.getByRole("button", { name: /focus on map/i }));
    expect(mapInstance.easeTo).toHaveBeenCalledWith({ center: [135.759, 34.991] });

    await user.click(screen.getByRole("button", { name: /edit hotel kanra kyoto/i }));
    const editModal = screen.getByRole("dialog", { name: /edit stay/i });
    await user.click(within(editModal).getByRole("button", { name: /clear coordinates/i }));
    await user.click(within(editModal).getByRole("button", { name: /save changes/i }));

    expect(await screen.findByText("Ungeocoded")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /focus on map/i })).not.toBeInTheDocument();
    await waitFor(() => expect(daysCalls).toBe(3));

    await user.click(screen.getByRole("button", { name: /delete hotel kanra kyoto/i }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: /delete stay/i }));
    expect(await screen.findByText(/no stays added yet/i)).toBeInTheDocument();
    await waitFor(() => expect(daysCalls).toBe(4));
  });

  it("creates transport via dual Photon hubs, copies PNR, focuses map, edits to ungeocoded, deletes, and resyncs days", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    let transports: Transport[] = [];
    let daysCalls = 0;

    fetchMock.mockImplementation((input, init) => {
      const [url, method] = [urlOf(input), init?.method ?? "GET"];
      const base = baseReply(url, () => { daysCalls += 1; });
      if (base) return Promise.resolve(base);
      if (url === `/api/v1/trips/${trip.id}/accommodations`) return Promise.resolve(json([]));
      if (url.startsWith("/api/v1/geo/search")) {
        const isTokyo = url.includes("Tokyo");
        return Promise.resolve(json([{ name: isTokyo ? "Tokyo Station" : "Kyoto Station", address: "Japan", neighborhood: null, lat: isTokyo ? 35.6812 : 34.9858, lng: isTokyo ? 139.7671 : 135.7588, osm_type: "node", osm_id: isTokyo ? 1 : 2, category_hint: "other" }]));
      }
      if (url === `/api/v1/trips/${trip.id}/transports` && method === "GET") return Promise.resolve(json(transports));
      if (url === `/api/v1/trips/${trip.id}/transports` && method === "POST") { transports = [{ id: "tr-1", trip_id: trip.id, ...JSON.parse(String(init?.body)), created_at: "t", updated_at: "t" }]; return Promise.resolve(json(transports[0], 201)); }
      if (url === "/api/v1/transports/tr-1" && method === "PATCH") { transports = [{ ...transports[0], ...JSON.parse(String(init?.body)) }]; return Promise.resolve(json(transports[0])); }
      if (url === "/api/v1/transports/tr-1" && method === "DELETE") { transports = []; return Promise.resolve(new Response(null, { status: 204 })); }
      return Promise.resolve(json({ error: { code: "NOT_FOUND", message: "Not found" } }, 404));
    });

    render(<MemoryRouter initialEntries={[`/trips/${trip.id}`]}><App /></MemoryRouter>);
    await screen.findByRole("heading", { name: "Kyoto Autumn" });
    await user.click(screen.getByRole("tab", { name: "Logistics" }));
    expect(await screen.findByText(/no transports added yet/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /add your first transport/i }));
    const modal = screen.getByRole("dialog", { name: /add transport/i });
    await user.selectOptions(within(modal).getByLabelText(/mode/i), "train");
    await user.type(within(modal).getByLabelText(/title/i), "Shinkansen Nozomi");
    await user.type(within(modal).getByLabelText(/origin hub search/i), "Tokyo");
    await user.click(await within(modal).findByRole("option", { name: /tokyo station/i }));
    await user.type(within(modal).getByLabelText(/destination hub search/i), "Kyoto");
    await user.click(await within(modal).findByRole("option", { name: /kyoto station/i }));
    fireEvent.change(within(modal).getByLabelText(/departure date/i), { target: { value: "2099-10-12" } });
    await user.type(within(modal).getByLabelText(/booking reference/i), "PNR-77");
    await user.click(within(modal).getByRole("button", { name: /^add transport$/i }));

    expect(await screen.findByRole("heading", { name: "Shinkansen Nozomi" })).toBeInTheDocument();
    await waitFor(() => expect(daysCalls).toBe(2));
    await user.click(screen.getByRole("button", { name: /copy booking reference/i }));
    expect(writeText).toHaveBeenCalledWith("PNR-77");

    const mapInstance = vi.mocked(maplibregl.Map).mock.results[0]?.value;
    await user.click(screen.getByRole("button", { name: /focus on map/i }));
    expect(mapInstance.easeTo).toHaveBeenCalledWith({ center: [139.7671, 35.6812] });

    await user.click(screen.getByRole("button", { name: /edit shinkansen nozomi/i }));
    const editModal = screen.getByRole("dialog", { name: /edit transport/i });
    await user.click(within(editModal).getByRole("button", { name: /clear origin coordinates/i }));
    await user.click(within(editModal).getByRole("button", { name: /clear destination coordinates/i }));
    await user.click(within(editModal).getByRole("button", { name: /save changes/i }));

    expect(await screen.findByText("Ungeocoded")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /focus on map/i })).not.toBeInTheDocument();
    await waitFor(() => expect(daysCalls).toBe(3));

    await user.click(screen.getByRole("button", { name: /delete shinkansen nozomi/i }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: /delete transport/i }));
    expect(await screen.findByText(/no transports added yet/i)).toBeInTheDocument();
    await waitFor(() => expect(daysCalls).toBe(4));
  });

  it("surfaces stay/transport in Day Planner & TripMap and wires Anchor route to stay into /route and /optimize", async () => {
    const user = userEvent.setup();
    const p1: Place = {
      id: "p-1", trip_id: trip.id, name: "Nishiki Market", category: "food", priority: "must_do", status: "shortlist",
      lat: 35.005, lng: 135.7649, address: null, neighborhood: "Nakagyo", url: null, estimated_duration_min: 90, tags: [], notes: null,
      scheduled_days: [{ day_id: "d-1", date: "2099-10-12", day_number: 1, stop_id: "s-1" }], created_at: "t", updated_at: "t",
    };
    const mkStop = (id: string, pos: number): DayWithStops["stops"][number] => ({
      id, day_id: "d-1", place_id: "p-1", position: pos, start_time: null, duration_min: null, travel_mode_to_next: null, notes: null, place: p1, created_at: "t", updated_at: "t",
    });
    const stay: Accommodation = {
      id: "acc-1", trip_id: trip.id, name: "Hotel Kanra Kyoto", address: "190 Kitamachi", lat: 34.991, lng: 135.759,
      check_in_date: "2099-10-12", check_in_time: "15:00", check_out_date: "2099-10-14", check_out_time: "11:00",
      booking_ref: "KANRA-42", url: null, notes: null, created_at: "t", updated_at: "t",
    };
    const tr: Transport = {
      id: "tr-1", trip_id: trip.id, mode: "train", title: "Shinkansen Nozomi", carrier: "JR", reference_number: "23", booking_ref: "PNR-77",
      departure_location: "Tokyo Station", departure_lat: 35.6812, departure_lng: 139.7671,
      arrival_location: "Kyoto Station", arrival_lat: 34.9858, arrival_lng: 135.7588,
      departure_date: "2099-10-12", departure_time: "08:30", arrival_date: "2099-10-12", arrival_time: "10:45", notes: null, created_at: "t", updated_at: "t",
    };
    let stays: Accommodation[] = [];
    let transports: Transport[] = [];
    const baseStops = [mkStop("s-1", 0), mkStop("s-2", 1), mkStop("s-3", 2)];

    fetchMock.mockImplementation((input, init) => {
      const [url, method] = [urlOf(input), init?.method ?? "GET"];
      if (url === "/api/v1/health") return Promise.resolve(json({ status: "ok", database: "ok", version: "0.1.0" }));
      if (url === `/api/v1/trips/${trip.id}`) return Promise.resolve(json(trip));
      if (url === `/api/v1/trips/${trip.id}/places`) return Promise.resolve(json([p1]));
      if (url === `/api/v1/trips/${trip.id}/accommodations` && method === "GET") return Promise.resolve(json(stays));
      if (url === `/api/v1/trips/${trip.id}/accommodations` && method === "POST") { stays = [stay]; return Promise.resolve(json(stay, 201)); }
      if (url === `/api/v1/trips/${trip.id}/transports` && method === "GET") return Promise.resolve(json(transports));
      if (url === `/api/v1/trips/${trip.id}/transports` && method === "POST") { transports = [tr]; return Promise.resolve(json(tr, 201)); }
      if (url === `/api/v1/trips/${trip.id}/days`) {
        return Promise.resolve(json([{
          ...baseDay, stops: baseStops,
          staying_accommodations: stays.map((s) => ({ ...s, is_check_in: true })),
          transports: transports.map((t) => ({ ...t, day_role: "same_day" })),
        }]));
      }
      if (url.startsWith("/api/v1/days/d-1/route")) {
        const anchored = url.includes("include_hotel_anchors=true");
        const mkLeg = (kind: DayRouteResponse["legs"][number]["kind"], from: string, to: string): DayRouteResponse["legs"][number] => ({
          kind, from_stop_id: from, to_stop_id: to, mode: "walk", provider: "valhalla", is_estimate: false,
          distance_meters: kind === "stop" ? 400 : 950, duration_seconds: kind === "stop" ? 300 : 660,
          geometry_geojson: { type: "LineString", coordinates: [[135.759, 34.991], [135.7649, 35.005]] }, external_maps_url: "https://maps.google.com",
        });
        const legs = [
          ...(anchored ? [mkLeg("hotel_start", "acc-1", "s-1")] : []),
          mkLeg("stop", "s-1", "s-2"),
          ...(anchored ? [mkLeg("hotel_end", "s-3", "acc-1")] : []),
        ];
        return Promise.resolve(json({ day_id: "d-1", date: "2099-10-12", default_travel_mode: "walk", total_distance_meters: anchored ? 2300 : 400, total_duration_seconds: anchored ? 1620 : 300, legs }));
      }
      if (url.startsWith("/api/v1/days/d-1/optimize")) {
        const resp: OptimizeDayResponse = { day_id: "d-1", applied: false, unchanged: true, current_stop_ids: ["s-1", "s-2", "s-3"], optimized_stop_ids: ["s-1", "s-2", "s-3"], current_distance_meters: 2300, current_duration_seconds: 1620, optimized_distance_meters: 2300, optimized_duration_seconds: 1620, saved_distance_meters: 0, saved_duration_seconds: 0, stops: baseStops };
        return Promise.resolve(json(resp));
      }
      return Promise.resolve(json({ error: { code: "NOT_FOUND", message: "Not found" } }, 404));
    });

    render(<MemoryRouter initialEntries={[`/trips/${trip.id}`]}><App /></MemoryRouter>);
    await screen.findByRole("heading", { name: "Kyoto Autumn" });
    await user.click(screen.getByRole("tab", { name: "Logistics" }));
    await user.click(screen.getByRole("button", { name: /add your first stay/i }));
    const stayDlg = screen.getByRole("dialog", { name: /add stay/i });
    await user.type(within(stayDlg).getByLabelText(/stay name/i), "Hotel Kanra Kyoto");
    fireEvent.change(within(stayDlg).getByLabelText(/check-in date/i), { target: { value: "2099-10-12" } });
    fireEvent.change(within(stayDlg).getByLabelText(/check-out date/i), { target: { value: "2099-10-14" } });
    await user.type(within(stayDlg).getByLabelText(/latitude/i), "34.991");
    await user.type(within(stayDlg).getByLabelText(/longitude/i), "135.759");
    await user.click(within(stayDlg).getByRole("button", { name: /^add stay$/i }));
    expect(await screen.findByRole("heading", { name: "Hotel Kanra Kyoto" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /add your first transport/i }));
    const trDlg = screen.getByRole("dialog", { name: /add transport/i });
    await user.type(within(trDlg).getByLabelText(/title/i), "Shinkansen Nozomi");
    fireEvent.change(within(trDlg).getByLabelText(/departure date/i), { target: { value: "2099-10-12" } });
    await user.type(within(trDlg).getByLabelText(/origin latitude/i), "35.6812");
    await user.type(within(trDlg).getByLabelText(/origin longitude/i), "139.7671");
    await user.type(within(trDlg).getByLabelText(/destination latitude/i), "34.9858");
    await user.type(within(trDlg).getByLabelText(/destination longitude/i), "135.7588");
    await user.click(within(trDlg).getByRole("button", { name: /^add transport$/i }));
    expect(await screen.findByRole("heading", { name: "Shinkansen Nozomi" })).toBeInTheDocument();

    const mapInstance = vi.mocked(maplibregl.Map).mock.results[0]?.value;
    await waitFor(() => expect(mapInstance.addSource).toHaveBeenCalledWith("transport-arcs-source", expect.anything()));

    await user.click(screen.getByRole("tab", { name: "Day Planner" }));
    expect(await screen.findByText("Check-in")).toBeInTheDocument();
    expect(screen.getByText("Same day")).toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: /anchor route to stay/i }));
    expect(await screen.findByText(/hotel kanra kyoto → nishiki market/i)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/days/d-1/route?include_hotel_anchors=true", expect.any(Object));

    await user.click(screen.getByRole("button", { name: /optimize day order/i }));
    expect(await screen.findByText(/anchored to staying accommodation/i)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/days/d-1/optimize?apply=false&include_hotel_anchors=true", expect.objectContaining({ method: "POST" }));
  });
});
