import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GeoResult } from "../api/geo";
import type { Place } from "../api/places";
import type { TripSummary } from "../api/trips";
import { TripWorkspace } from "./TripWorkspace";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const urlOf = (input: RequestInfo | URL) => (typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);

const kyotoTrip: TripSummary = {
  id: "trip-kyoto", title: "Kyoto Autumn", description: null, start_date: "2099-10-12", end_date: "2099-10-18",
  center_lat: 35.0116, center_lng: 135.7681, default_zoom: 13, status: "upcoming", day_count: 7, place_count: 1,
  accommodation_count: 0, transport_count: 0, created_at: "2026-05-01T00:00:00Z", updated_at: "2026-05-01T00:00:00Z",
};
const initialPlace: Place = {
  id: "place-1", trip_id: "trip-kyoto", name: "Fushimi Inari", category: "activity", priority: "must_do", status: "shortlist",
  lat: 34.9671, lng: 135.7727, address: null, neighborhood: "Fushimi", url: null, estimated_duration_min: 120, tags: ["shrine"], notes: "Go early",
  scheduled_days: [{ day_id: "d-1", date: "2099-10-12", day_number: 1, stop_id: "s-1" }],
  created_at: "2026-05-01T00:00:00Z", updated_at: "2026-05-01T00:00:00Z",
};
const geoMatch: GeoResult = {
  name: "Weekenders Coffee", address: "560 Honeyanocho, Kyoto", neighborhood: "Nakagyo",
  lat: 35.006, lng: 135.763, osm_type: "N", osm_id: 99, category_hint: "coffee",
};

describe("Shortlists flow integration", () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => { vi.unstubAllGlobals(); fetchMock.mockReset(); });

  it("creates via Photon search, filters, edits, and deletes a place in TripWorkspace", async () => {
    const user = userEvent.setup();
    let createdPlace: Place | null = null;
    fetchMock.mockImplementation((input, init) => {
      const url = urlOf(input);
      const method = init?.method ?? "GET";
      if (url === "/api/v1/trips/trip-kyoto") return Promise.resolve(json(kyotoTrip));
      if (url === "/api/v1/trips/trip-kyoto/places" && method === "GET") return Promise.resolve(json([initialPlace]));
      if (url.startsWith("/api/v1/geo/search")) return Promise.resolve(json([geoMatch]));
      if (url === "/api/v1/trips/trip-kyoto/places" && method === "POST") {
        createdPlace = { id: "place-2", trip_id: "trip-kyoto", ...JSON.parse(String(init?.body)), scheduled_days: [], created_at: "2026-05-02T00:00:00Z", updated_at: "2026-05-02T00:00:00Z" };
        return Promise.resolve(json(createdPlace, 201));
      }
      if (url === "/api/v1/places/place-2" && method === "PATCH") return Promise.resolve(json({ ...createdPlace!, ...JSON.parse(String(init?.body)) }));
      if (url === "/api/v1/places/place-2" && method === "DELETE") return Promise.resolve(new Response(null, { status: 204 }));
      return Promise.resolve(json({ error: { code: "NOT_FOUND", message: "Not found" } }, 404));
    });

    render(<MemoryRouter initialEntries={["/trips/trip-kyoto"]}><Routes><Route path="/trips/:tripId" element={<TripWorkspace />} /></Routes></MemoryRouter>);
    expect(await screen.findByText("Fushimi Inari")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /add place/i }));
    const dialog = screen.getByRole("dialog", { name: /add place/i });
    await user.type(within(dialog).getByLabelText(/place search/i), "Weekenders");
    const option = await within(dialog).findByRole("option", { name: /weekenders coffee/i });
    expect(fetchMock.mock.calls.some(([u]) => urlOf(u).includes("lat=35.0116&lng=135.7681"))).toBe(true);

    await user.click(option);
    await user.type(within(dialog).getByLabelText(/tags/i), "espresso");
    await user.click(within(dialog).getByRole("button", { name: /add place/i }));
    expect(await screen.findByText("Weekenders Coffee")).toBeInTheDocument();
    expect(screen.getByText("Unscheduled")).toBeInTheDocument();

    await user.click(screen.getByLabelText(/unscheduled only/i));
    expect(screen.queryByText("Fushimi Inari")).not.toBeInTheDocument();
    await user.click(screen.getByLabelText(/unscheduled only/i));

    await user.click(screen.getByRole("button", { name: /edit weekenders coffee/i }));
    const editDialog = screen.getByRole("dialog", { name: /edit place/i });
    const nameInput = within(editDialog).getByLabelText(/^name/i);
    await user.clear(nameInput);
    await user.type(nameInput, "Weekenders Roastery");
    await user.click(within(editDialog).getByRole("button", { name: /save changes/i }));
    expect(await screen.findByText("Weekenders Roastery")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /delete weekenders roastery/i }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: /delete place/i }));
    await waitFor(() => expect(screen.queryByText("Weekenders Roastery")).not.toBeInTheDocument());
    expect(screen.getByText("Fushimi Inari")).toBeInTheDocument();
  });
});
