import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as maplibregl from "maplibre-gl";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import type { GeoResult } from "../api/geo";
import type { TripSummary } from "../api/trips";
import { OPENFREEMAP_STYLE_URL } from "../components/mapConfig";

const urlOf = (input: RequestInfo | URL) =>
  typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const kyotoTrip: TripSummary = {
  id: "550e8400-e29b-41d4-a716-446655440000",
  title: "Kyoto Autumn",
  description: "Temples and gardens",
  start_date: "2099-10-12",
  end_date: "2099-10-18",
  center_lat: 35.0116,
  center_lng: 135.7681,
  default_zoom: 13,
  status: "upcoming",
  day_count: 7,
  place_count: 4,
  accommodation_count: 1,
  transport_count: 2,
  created_at: "2026-05-01T00:00:00Z",
  updated_at: "2026-05-01T00:00:00Z",
};

const osakaGeo: GeoResult = {
  name: "Osaka", address: "Osaka Prefecture, Japan", neighborhood: null,
  lat: 34.6937, lng: 135.5023, osm_type: "R", osm_id: 2, category_hint: "city",
};

describe("Trips Home -> Trip Workspace integration", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("navigates from a TripsHome card to /trips/:tripId and back to /", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation((input) => {
      const url = urlOf(input);
      if (url === "/api/v1/health") return Promise.resolve(json({ status: "ok", database: "ok", version: "0.1.0" }));
      if (url === "/api/v1/trips") return Promise.resolve(json([kyotoTrip]));
      if (url === `/api/v1/trips/${kyotoTrip.id}`) return Promise.resolve(json(kyotoTrip));
      if (url === `/api/v1/trips/${kyotoTrip.id}/places`) return Promise.resolve(json([]));
      return Promise.resolve(json({ error: { code: "NOT_FOUND", message: "Not found" } }, 404));
    });

    render(<MemoryRouter initialEntries={["/"]}><App /></MemoryRouter>);

    await user.click(await screen.findByRole("link", { name: /kyoto autumn/i }));
    expect(await screen.findByRole("heading", { name: /kyoto autumn/i })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /interactive map/i })).toBeInTheDocument();
    await waitFor(() => expect(maplibregl.Map).toHaveBeenCalledWith(expect.objectContaining({ style: OPENFREEMAP_STYLE_URL })));

    await user.click(screen.getByRole("link", { name: /back to trips/i }));
    expect(await screen.findByRole("heading", { name: /your trips/i })).toBeInTheDocument();
  });

  it("creates a trip via Photon search and edits an existing trip through the 409 force-confirm flow", async () => {
    const user = userEvent.setup();
    const createdOsaka: TripSummary = {
      ...kyotoTrip, id: "osaka-1", title: "Osaka Food Tour", start_date: "2099-11-01", end_date: "2099-11-04",
      center_lat: 34.6937, center_lng: 135.5023, day_count: 4, place_count: 0, accommodation_count: 0, transport_count: 0,
    };
    const shrunkKyoto: TripSummary = { ...kyotoTrip, end_date: "2099-10-16", day_count: 5 };

    fetchMock.mockImplementation((input, init) => {
      const url = urlOf(input);
      if (url === "/api/v1/health") return Promise.resolve(json({ status: "ok", database: "ok", version: "0.1.0" }));
      if (url === "/api/v1/trips" && (!init?.method || init.method === "GET")) return Promise.resolve(json([kyotoTrip]));
      if (url.startsWith("/api/v1/geo/search")) return Promise.resolve(json([osakaGeo]));
      if (url === "/api/v1/trips" && init?.method === "POST") return Promise.resolve(json(createdOsaka, 201));
      if (url === `/api/v1/trips/${kyotoTrip.id}` && init?.method === "PATCH") {
        return Promise.resolve(json({ error: { code: "DAY_HAS_STOPS", message: "Days have stops", details: { affected_days: [{ day_id: "d-7", date: "2099-10-18", stop_count: 2 }] } } }, 409));
      }
      if (url === `/api/v1/trips/${kyotoTrip.id}?force=true` && init?.method === "PATCH") return Promise.resolve(json(shrunkKyoto));
      return Promise.resolve(json({ error: { code: "NOT_FOUND", message: "Not found" } }, 404));
    });

    render(<MemoryRouter initialEntries={["/"]}><App /></MemoryRouter>);
    await screen.findByRole("link", { name: /kyoto autumn/i });

    await user.click(screen.getByRole("button", { name: /new trip/i }));
    const dialog = screen.getByRole("dialog", { name: /create trip/i });
    await user.type(within(dialog).getByLabelText(/destination search/i), "Osaka");
    await user.click(await within(dialog).findByRole("option", { name: /osaka/i }));
    await user.type(within(dialog).getByLabelText(/^title/i), "Osaka Food Tour");
    await user.type(within(dialog).getByLabelText(/start date/i), "2099-11-01");
    await user.type(within(dialog).getByLabelText(/end date/i), "2099-11-04");
    await user.click(within(dialog).getByRole("button", { name: /create trip/i }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("link", { name: /osaka food tour/i })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /edit kyoto autumn/i }));
    const editDialog = screen.getByRole("dialog", { name: /edit trip/i });
    const endInput = within(editDialog).getByLabelText(/end date/i);
    await user.clear(endInput);
    await user.type(endInput, "2099-10-16");
    await user.click(within(editDialog).getByRole("button", { name: /save changes/i }));

    const conflict = await within(editDialog).findByRole("alert");
    expect(conflict).toHaveTextContent(/2099-10-18/);
    await user.click(within(conflict).getByRole("button", { name: /confirm & remove stops/i }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText(/5 days/i)).toBeInTheDocument();
  });
});
