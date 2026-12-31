import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as maplibregl from "maplibre-gl";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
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
});
