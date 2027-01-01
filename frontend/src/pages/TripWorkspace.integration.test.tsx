import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as maplibregl from "maplibre-gl";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import type { Place } from "../api/places";
import type { TripSummary } from "../api/trips";
import { OPENFREEMAP_STYLE_URL } from "../components/mapConfig";

const urlOf = (input: RequestInfo | URL) =>
  typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const kyotoTrip: TripSummary = {
  id: "550e8400-e29b-41d4-a716-446655440000", title: "Kyoto Autumn", description: "Temples and gardens",
  start_date: "2099-10-12", end_date: "2099-10-18", center_lat: 35.0116, center_lng: 135.7681, default_zoom: 13,
  status: "upcoming", day_count: 7, place_count: 1, accommodation_count: 1, transport_count: 2,
  created_at: "2026-05-01T00:00:00Z", updated_at: "2026-05-01T00:00:00Z",
};

const kyotoPlace: Place = {
  id: "place-1", trip_id: kyotoTrip.id, name: "Kurasu Kyoto", category: "coffee", priority: "must_do", status: "shortlist",
  lat: 34.987, lng: 135.756, address: null, neighborhood: "Shimogyo", url: null, estimated_duration_min: 30,
  tags: ["espresso"], notes: null, scheduled_days: [{ day_id: "d-2", date: "2099-10-13", day_number: 2, stop_id: "s-1" }],
  created_at: "2026-05-01T00:00:00Z", updated_at: "2026-05-01T00:00:00Z",
};

describe("TripWorkspace route integration", () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => { vi.unstubAllGlobals(); fetchMock.mockReset(); });

  it("loads /trips/:tripId with trip & places, switches tabs, centers map, and returns to /", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation((input) => {
      const url = urlOf(input);
      if (url === "/api/v1/health") return Promise.resolve(json({ status: "ok", database: "ok", version: "0.1.0" }));
      if (url === "/api/v1/trips") return Promise.resolve(json([kyotoTrip]));
      if (url === `/api/v1/trips/${kyotoTrip.id}`) return Promise.resolve(json(kyotoTrip));
      if (url === `/api/v1/trips/${kyotoTrip.id}/places`) return Promise.resolve(json([kyotoPlace]));
      if (url === `/api/v1/trips/${kyotoTrip.id}/days`) return Promise.resolve(json([]));
      if (url === `/api/v1/trips/${kyotoTrip.id}/accommodations`) return Promise.resolve(json([]));
      return Promise.resolve(json({ error: { code: "NOT_FOUND", message: "Not found" } }, 404));
    });

    render(<MemoryRouter initialEntries={[`/trips/${kyotoTrip.id}`]}><App /></MemoryRouter>);

    expect(await screen.findByRole("heading", { name: "Kyoto Autumn" })).toBeInTheDocument();
    expect(await screen.findByText("Kurasu Kyoto")).toBeInTheDocument();
    expect(screen.getByText("Day 2")).toBeInTheDocument();
    expect(maplibregl.Map).toHaveBeenCalledWith(expect.objectContaining({ style: OPENFREEMAP_STYLE_URL }));
    const mapInstance = vi.mocked(maplibregl.Map).mock.results[0]?.value;
    await waitFor(() => expect(mapInstance.easeTo).toHaveBeenCalledWith({ center: [kyotoTrip.center_lng, kyotoTrip.center_lat], zoom: kyotoTrip.default_zoom }));

    await user.click(screen.getByRole("tab", { name: "Day Planner" }));
    expect(screen.getByRole("tabpanel")).toHaveTextContent(/no trip dates set yet/i);
    await user.click(screen.getByRole("tab", { name: "Logistics" }));
    expect(screen.getByRole("tabpanel")).toHaveTextContent(/no stays added yet/i);

    await user.click(screen.getByRole("link", { name: /back to trips/i }));
    expect(await screen.findByRole("heading", { name: /your trips/i })).toBeInTheDocument();
  });

  it("renders Trip not found on /trips/:missingId and navigates back to /", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation((input) => {
      const url = urlOf(input);
      if (url === "/api/v1/health") return Promise.resolve(json({ status: "ok", database: "ok", version: "0.1.0" }));
      if (url === "/api/v1/trips") return Promise.resolve(json([]));
      return Promise.resolve(json({ error: { code: "NOT_FOUND", message: "Trip not found" } }, 404));
    });

    render(<MemoryRouter initialEntries={["/trips/missing-id"]}><App /></MemoryRouter>);
    expect(await screen.findByRole("heading", { name: /trip not found/i })).toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: /return to all trips/i }));
    expect(await screen.findByRole("heading", { name: /no trips yet/i })).toBeInTheDocument();
  });

  it("syncs shortlist cards with map pins/popovers and creates a place via click-to-drop-pin", async () => {
    const user = userEvent.setup();
    let places = [kyotoPlace];
    fetchMock.mockImplementation((input, init) => {
      const url = urlOf(input);
      const method = init?.method ?? "GET";
      if (url === "/api/v1/health") return Promise.resolve(json({ status: "ok", database: "ok", version: "0.1.0" }));
      if (url === `/api/v1/trips/${kyotoTrip.id}`) return Promise.resolve(json(kyotoTrip));
      if (url === `/api/v1/trips/${kyotoTrip.id}/places` && method === "GET") return Promise.resolve(json(places));
      if (url === `/api/v1/trips/${kyotoTrip.id}/places` && method === "POST") {
        const body = JSON.parse(String(init?.body));
        const created: Place = { id: "place-2", trip_id: kyotoTrip.id, ...body, scheduled_days: [], created_at: "2026-05-02T00:00:00Z", updated_at: "2026-05-02T00:00:00Z" };
        places = [created, ...places];
        return Promise.resolve(json(created, 201));
      }
      return Promise.resolve(json({ error: { code: "NOT_FOUND", message: "Not found" } }, 404));
    });

    render(
      <MemoryRouter initialEntries={[`/trips/${kyotoTrip.id}`]}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Kurasu Kyoto")).toBeInTheDocument();
    const mapInstance = vi.mocked(maplibregl.Map).mock.results[0]!.value;
    const pinEl = vi.mocked(maplibregl.Marker).mock.results[0]!.value.getElement().querySelector("button")!;
    const card = screen.getByText("Kurasu Kyoto").closest("li")!;

    fireEvent.mouseEnter(card);
    expect(pinEl.dataset.hovered).toBe("true");
    fireEvent.mouseLeave(card);
    expect(pinEl.dataset.hovered).toBeUndefined();

    fireEvent.mouseEnter(pinEl);
    expect(card.dataset.hovered).toBe("true");
    fireEvent.mouseLeave(pinEl);
    expect(card.dataset.hovered).toBeUndefined();

    await user.click(screen.getByRole("button", { name: /focus kurasu kyoto/i }));
    expect(pinEl.dataset.selected).toBe("true");
    expect(mapInstance.easeTo).toHaveBeenCalledWith({ center: [kyotoPlace.lng, kyotoPlace.lat] });

    await user.click(pinEl);
    const popover = screen.getByRole("dialog", { name: "Kurasu Kyoto" });
    await user.click(within(popover).getByRole("button", { name: /^edit$/i }));
    const editModal = screen.getByRole("dialog", { name: /edit place/i });
    expect(within(editModal).getByDisplayValue("Kurasu Kyoto")).toBeInTheDocument();
    await user.click(within(editModal).getByRole("button", { name: /cancel/i }));

    await user.click(screen.getByRole("button", { name: /drop pin on map/i }));
    const clickCall = mapInstance.on.mock.calls.find(([ev]: [string]) => ev === "click");
    expect(clickCall).toBeDefined();
    act(() => {
      clickCall![1]({ lngLat: { lat: 35.012345, lng: 135.765432 } });
    });

    const addModal = screen.getByRole("dialog", { name: /add place/i });
    expect(within(addModal).getByLabelText(/latitude/i)).toHaveValue("35.012345");
    expect(within(addModal).getByLabelText(/longitude/i)).toHaveValue("135.765432");
    await user.type(within(addModal).getByLabelText(/^name/i), "Secret Viewpoint");
    await user.click(within(addModal).getByRole("button", { name: /add place/i }));

    expect(await screen.findByText("Secret Viewpoint")).toBeInTheDocument();
    expect(vi.mocked(maplibregl.Marker)).toHaveBeenCalledTimes(2);
  });
});
