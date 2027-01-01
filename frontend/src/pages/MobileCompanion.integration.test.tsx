import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as maplibregl from "maplibre-gl";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import type { DayWithStops } from "../api/days";
import type { Accommodation, Transport } from "../api/logistics";
import type { Place } from "../api/places";
import type { TripSummary } from "../api/trips";

const urlOf = (input: RequestInfo | URL) =>
  typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const ts = "2026-05-01T00:00:00Z";
const trip: TripSummary = {
  id: "trip-kyoto", title: "Kyoto Autumn", description: null,
  start_date: "2099-10-12", end_date: "2099-10-13", center_lat: 35.0116, center_lng: 135.7681, default_zoom: 13,
  status: "upcoming", day_count: 2, place_count: 1, accommodation_count: 2, transport_count: 2, created_at: ts, updated_at: ts,
};
const places: Place[] = [{
  id: "p-1", trip_id: trip.id, name: "Weekenders Coffee", category: "coffee", priority: "must_do", status: "shortlist",
  lat: 35.006, lng: 135.763, address: "Nakagyo", neighborhood: "Nakagyo", url: null, estimated_duration_min: 30,
  tags: [], notes: null, scheduled_days: [{ day_id: "d-2", date: "2099-10-13", day_number: 2, stop_id: "s-1" }], created_at: ts, updated_at: ts,
}];
const stays: Accommodation[] = [
  { id: "stay-1", trip_id: trip.id, name: "Hotel Kanra Kyoto", address: "190 Kitamachi", lat: 34.9912, lng: 135.7591, check_in_date: "2099-10-12", check_in_time: "15:00", check_out_date: "2099-10-13", check_out_time: "11:00", booking_ref: "KANRA-42", url: "https://hotelkanra.jp", notes: null, created_at: ts, updated_at: ts },
  { id: "stay-2", trip_id: trip.id, name: "Draft Ryokan", address: "Gion", lat: null, lng: null, check_in_date: "2099-10-13", check_in_time: null, check_out_date: "2099-10-14", check_out_time: null, booking_ref: "RYO-99", url: null, notes: null, created_at: ts, updated_at: ts },
];
const transports: Transport[] = [
  { id: "tr-1", trip_id: trip.id, mode: "train", title: "Nozomi 23", carrier: "JR Central", reference_number: "Car 7", booking_ref: "PNR-7788", departure_location: "Tokyo Station", departure_lat: 35.6812, departure_lng: 139.7671, arrival_location: "Kyoto Station", arrival_lat: 34.9858, arrival_lng: 135.7588, departure_date: "2099-10-12", departure_time: "09:00", arrival_date: "2099-10-12", arrival_time: "11:15", notes: null, created_at: ts, updated_at: ts },
];
const days: DayWithStops[] = [
  { id: "d-1", trip_id: trip.id, date: "2099-10-12", day_number: 1, title: "Arrival", default_travel_mode: "walk", notes: null, stops: [], staying_accommodations: [], check_out_accommodations: [], transports: [], created_at: ts, updated_at: ts },
  {
    id: "d-2", trip_id: trip.id, date: "2099-10-13", day_number: 2, title: "Coffee Walk", default_travel_mode: "walk", notes: null,
    staying_accommodations: [], check_out_accommodations: [], transports: [],
    stops: [{ id: "s-1", day_id: "d-2", place_id: "p-1", position: 0, start_time: "09:30", duration_min: 30, travel_mode_to_next: null, notes: null, place: (({ scheduled_days: _, ...p }) => p)(places[0]!), created_at: ts, updated_at: ts }],
    created_at: ts, updated_at: ts,
  },
];

describe("Mobile companion 4-tab navigation integration", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
      matches: query.includes("767px"), media: query, onchange: null,
      addEventListener: vi.fn(), removeEventListener: vi.fn(),
      addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })));
    fetchMock.mockImplementation((input) => {
      const url = urlOf(input);
      if (url === "/api/v1/health") return Promise.resolve(json({ status: "ok", database: "ok", version: "0.1.0" }));
      if (url === `/api/v1/trips/${trip.id}`) return Promise.resolve(json(trip));
      if (url === `/api/v1/trips/${trip.id}/places`) return Promise.resolve(json(places));
      if (url === `/api/v1/trips/${trip.id}/days`) return Promise.resolve(json(days));
      if (url === `/api/v1/trips/${trip.id}/accommodations`) return Promise.resolve(json(stays));
      if (url === `/api/v1/trips/${trip.id}/transports`) return Promise.resolve(json(transports));
      return Promise.resolve(json({ error: { code: "NOT_FOUND", message: "Not found" } }, 404));
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => { vi.unstubAllGlobals(); fetchMock.mockReset(); });

  it("navigates across Today, Map, Shortlists, and Bookings at <768px while preserving state", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });

    render(<MemoryRouter initialEntries={[`/trips/${trip.id}`]}><App /></MemoryRouter>);

    const nav = await screen.findByRole("navigation", { name: /mobile navigation/i });
    expect(screen.queryByRole("tablist", { name: /workspace sections/i })).not.toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: "Today" })).toHaveAttribute("aria-current", "page");

    expect(await screen.findByText(/no stops scheduled for day 1 yet/i)).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /day 2/i }));
    expect(await screen.findByText("Weekenders Coffee")).toBeInTheDocument();

    await user.click(within(nav).getByRole("button", { name: "Map" }));
    expect(within(nav).getByRole("button", { name: "Map" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("group", { name: /map filter/i })).toBeInTheDocument();

    await user.click(within(nav).getByRole("button", { name: "Shortlists" }));
    expect(within(nav).getByRole("button", { name: "Shortlists" })).toHaveAttribute("aria-current", "page");
    expect(await screen.findByText("Weekenders Coffee")).toBeInTheDocument();

    await user.click(within(nav).getByRole("button", { name: "Bookings" }));
    expect(within(nav).getByRole("button", { name: "Bookings" })).toHaveAttribute("aria-current", "page");
    expect(await screen.findByRole("heading", { name: /^bookings$/i })).toBeInTheDocument();
    expect(screen.getByText("Hotel Kanra Kyoto")).toBeInTheDocument();
    expect(screen.getByText("Draft Ryokan")).toBeInTheDocument();
    expect(screen.getByText("Nozomi 23")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /copy booking reference for hotel kanra kyoto/i }));
    expect(writeText).toHaveBeenCalledWith("KANRA-42");
    expect(screen.getByRole("button", { name: /^copied$/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /open hotel kanra kyoto in google maps/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /open nozomi 23 departure in google maps/i })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /open draft ryokan in google maps/i })).not.toBeInTheDocument();

    await user.click(within(nav).getByRole("button", { name: "Today" }));
    expect(within(nav).getByRole("button", { name: "Today" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("tab", { name: /day 2/i })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Weekenders Coffee")).toBeInTheDocument();
  });

  it("tapping Near Me on Map updates user marker and Shortlists distance order, preserving manual sort toggle across tabs", async () => {
    const user = userEvent.setup();
    const farPlace: Place = { ...places[0]!, id: "p-far", name: "Arashiyama Bamboo", category: "activity", lat: 35.017, lng: 135.6713, scheduled_days: [] };
    const nearPlace: Place = { ...places[0]!, id: "p-near", name: "Kurasu Kyoto", category: "coffee", lat: 35.0052, lng: 135.7648, scheduled_days: [] };
    const multiPlaces = [farPlace, nearPlace];

    fetchMock.mockImplementation((input) => {
      const url = urlOf(input);
      if (url === "/api/v1/health") return Promise.resolve(json({ status: "ok", database: "ok", version: "0.1.0" }));
      if (url === `/api/v1/trips/${trip.id}`) return Promise.resolve(json(trip));
      if (url === `/api/v1/trips/${trip.id}/places`) return Promise.resolve(json(multiPlaces));
      if (url === `/api/v1/trips/${trip.id}/days`) return Promise.resolve(json(days));
      if (url === `/api/v1/trips/${trip.id}/accommodations`) return Promise.resolve(json(stays));
      if (url === `/api/v1/trips/${trip.id}/transports`) return Promise.resolve(json(transports));
      return Promise.resolve(json({ error: { code: "NOT_FOUND", message: "Not found" } }, 404));
    });

    const getCurrentPosition = vi.fn((onSuccess: PositionCallback) => {
      onSuccess({ coords: { latitude: 35.005, lng: 135.7649, longitude: 135.7649 } } as unknown as GeolocationPosition);
    });
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) }, geolocation: { getCurrentPosition } });

    render(<MemoryRouter initialEntries={[`/trips/${trip.id}`]}><App /></MemoryRouter>);
    const nav = await screen.findByRole("navigation", { name: /mobile navigation/i });
    expect(getCurrentPosition).not.toHaveBeenCalled();

    const activeUserMarkers = () =>
      vi.mocked(maplibregl.Marker).mock.results
        .map((r) => r.value as { remove: ReturnType<typeof vi.fn>; getElement: () => HTMLElement })
        .filter((m) => m.remove.mock.calls.length === 0 && m.getElement().querySelector('[data-testid="user-location-marker"]'));

    await user.click(within(nav).getByRole("button", { name: "Map" }));
    expect(getCurrentPosition).not.toHaveBeenCalled();
    expect(activeUserMarkers()).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: /near me/i }));
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(activeUserMarkers()).toHaveLength(1);

    await user.click(within(nav).getByRole("button", { name: "Shortlists" }));
    expect(await screen.findByTestId("distance-badge-p-near")).toHaveTextContent(/\d+ m/);
    expect(screen.getByTestId("distance-badge-p-far")).toHaveTextContent(/km/);
    const sortBtn = screen.getByRole("button", { name: /sort by distance/i });
    expect(sortBtn).toHaveAttribute("aria-pressed", "true");
    const listOrder = () => screen.getAllByRole("listitem").map((li) => li.dataset.placeId);
    expect(listOrder()).toEqual(["p-near", "p-far"]);

    await user.click(sortBtn);
    expect(sortBtn).toHaveAttribute("aria-pressed", "false");
    expect(listOrder()).toEqual(["p-far", "p-near"]);

    await user.click(within(nav).getByRole("button", { name: "Map" }));
    await user.click(within(nav).getByRole("button", { name: "Shortlists" }));
    expect(screen.getByRole("button", { name: /sort by distance/i })).toHaveAttribute("aria-pressed", "false");
    expect(listOrder()).toEqual(["p-far", "p-near"]);
  });
});
