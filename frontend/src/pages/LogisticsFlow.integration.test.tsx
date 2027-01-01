import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as maplibregl from "maplibre-gl";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import type { DayWithStops } from "../api/days";
import type { Accommodation, Transport } from "../api/logistics";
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

describe("Logistics accommodations flow integration", () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => { vi.unstubAllGlobals(); fetchMock.mockReset(); });

  it("creates via Photon, copies ref, focuses map, edits to ungeocoded, deletes, and resyncs days", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    let stays: Accommodation[] = [];
    let daysCalls = 0;

    fetchMock.mockImplementation((input, init) => {
      const [url, method] = [urlOf(input), init?.method ?? "GET"];
      if (url === "/api/v1/health") return Promise.resolve(json({ status: "ok", database: "ok", version: "0.1.0" }));
      if (url === `/api/v1/trips/${trip.id}`) return Promise.resolve(json(trip));
      if (url === `/api/v1/trips/${trip.id}/places`) return Promise.resolve(json([]));
      if (url === `/api/v1/trips/${trip.id}/days`) { daysCalls += 1; return Promise.resolve(json([baseDay])); }
      if (url.startsWith("/api/v1/geo/search")) return Promise.resolve(json([{ name: "Hotel Kanra Kyoto", address: "190 Kitamachi", neighborhood: "Shimogyo", lat: 34.991, lng: 135.759, osm_type: "node", osm_id: 99, category_hint: "other" }]));
      if (url === `/api/v1/trips/${trip.id}/accommodations` && method === "GET") return Promise.resolve(json(stays));
      if (url === `/api/v1/trips/${trip.id}/transports` && method === "GET") return Promise.resolve(json([]));
      if (url === `/api/v1/trips/${trip.id}/accommodations` && method === "POST") {
        const created: Accommodation = { id: "acc-1", trip_id: trip.id, ...JSON.parse(String(init?.body)), created_at: "t", updated_at: "t" };
        stays = [created]; return Promise.resolve(json(created, 201));
      }
      if (url === "/api/v1/accommodations/acc-1" && method === "PATCH") {
        stays = stays.map((s) => (s.id === "acc-1" ? { ...s, ...JSON.parse(String(init?.body)) } : s));
        return Promise.resolve(json(stays[0]));
      }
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
      if (url === "/api/v1/health") return Promise.resolve(json({ status: "ok", database: "ok", version: "0.1.0" }));
      if (url === `/api/v1/trips/${trip.id}`) return Promise.resolve(json(trip));
      if (url === `/api/v1/trips/${trip.id}/places` || url === `/api/v1/trips/${trip.id}/accommodations`) return Promise.resolve(json([]));
      if (url === `/api/v1/trips/${trip.id}/days`) { daysCalls += 1; return Promise.resolve(json([baseDay])); }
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
});
