import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as maplibregl from "maplibre-gl";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { OPENFREEMAP_STYLE_URL } from "./components/mapConfig";

const urlOf = (input: RequestInfo | URL) =>
  typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function renderApp(initialPath = "/") {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <App />
    </MemoryRouter>,
  );
}

describe("App", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("renders header, healthy badge, and TripsHome on / when /api/v1/health returns 200", async () => {
    fetchMock.mockImplementation((input) =>
      Promise.resolve(
        urlOf(input) === "/api/v1/trips"
          ? json([])
          : json({ status: "ok", database: "ok", version: "0.1.0" }),
      ),
    );
    renderApp("/");

    expect(screen.getByRole("heading", { name: /trip planner/i })).toBeInTheDocument();
    const header = screen.getByRole("banner");
    expect(header.className).toContain("env(safe-area-inset-top)");
    expect(header.className).toContain("env(safe-area-inset-left)");
    expect(header.className).toContain("env(safe-area-inset-right)");
    const apiStatus = screen.getByRole("status", { name: /api status/i });
    expect(apiStatus).toHaveTextContent(/checking api/i);

    await waitFor(() => expect(apiStatus).toHaveTextContent(/api healthy/i));
    expect(apiStatus).toHaveTextContent("v0.1.0");
    expect(await screen.findByRole("heading", { name: /no trips yet/i })).toBeInTheDocument();
  });

  it("renders TripWorkspace with BaseMap and OpenFreeMap tiles on /trips/:tripId", async () => {
    fetchMock.mockImplementation((input) => {
      const url = urlOf(input);
      if (url === "/api/v1/trips/trip-42") {
        return Promise.resolve(
          json({ id: "trip-42", title: "Tokyo Winter", description: null, start_date: "2099-01-10", end_date: "2099-01-15", center_lat: 35.6762, center_lng: 139.6503, default_zoom: 12, status: "upcoming", day_count: 6, place_count: 0, accommodation_count: 0, transport_count: 0, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" }),
        );
      }
      if (url === "/api/v1/trips/trip-42/places") return Promise.resolve(json([]));
      return Promise.resolve(json({ status: "ok", database: "ok", version: "0.1.0" }));
    });
    renderApp("/trips/trip-42");

    expect(screen.getByRole("region", { name: /interactive map/i })).toBeInTheDocument();
    expect(maplibregl.Map).toHaveBeenCalledWith(expect.objectContaining({ style: OPENFREEMAP_STYLE_URL }));
    expect(await screen.findByRole("heading", { name: /tokyo winter/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /back to trips/i })).toHaveAttribute("href", "/");
  });

  it("renders degraded badge when /api/v1/health returns 503 error envelope", async () => {
    fetchMock.mockImplementation((input) =>
      Promise.resolve(
        urlOf(input) === "/api/v1/trips"
          ? json([])
          : json({ error: { code: "SERVICE_UNAVAILABLE", message: "Database is unavailable" } }, 503),
      ),
    );
    renderApp();

    const apiStatus = screen.getByRole("status", { name: /api status/i });
    await waitFor(() => expect(apiStatus).toHaveTextContent(/api unavailable/i));
    expect(apiStatus).toHaveTextContent(/database is unavailable/i);
  });

  it("renders unavailable badge on network error and retries on click", async () => {
    const user = userEvent.setup();
    let healthCalls = 0;
    fetchMock.mockImplementation((input) => {
      if (urlOf(input) === "/api/v1/trips") return Promise.resolve(json([]));
      healthCalls += 1;
      return healthCalls === 1
        ? Promise.reject(new TypeError("Failed to fetch"))
        : Promise.resolve(json({ status: "ok", database: "ok", version: "0.1.0" }));
    });
    renderApp();

    const apiStatus = screen.getByRole("status", { name: /api status/i });
    await waitFor(() => expect(apiStatus).toHaveTextContent(/api unavailable/i));
    await user.click(screen.getByRole("button", { name: /retry/i }));
    await waitFor(() => expect(apiStatus).toHaveTextContent(/api healthy/i));
    expect(healthCalls).toBe(2);
  });

  it("aborts in-flight health request cleanly on unmount", () => {
    let healthSignal: AbortSignal | undefined;
    fetchMock.mockImplementation((input, init) => {
      if (urlOf(input) === "/api/v1/health") healthSignal = init?.signal ?? undefined;
      return new Promise<Response>(() => {});
    });
    const { unmount } = renderApp();
    expect(healthSignal?.aborted).toBe(false);
    unmount();
    expect(healthSignal?.aborted).toBe(true);
  });

  it("provides a working reusable maplibre-gl mock in test setup", async () => {
    const mockedMaplibre = await vi.importMock<{ Map: ReturnType<typeof vi.fn>; NavigationControl: ReturnType<typeof vi.fn> }>("maplibre-gl");
    const map = new mockedMaplibre.Map({ container: document.createElement("div"), style: OPENFREEMAP_STYLE_URL, center: [0, 0], zoom: 2 });
    const nav = new mockedMaplibre.NavigationControl();
    map.addControl(nav);
    map.remove();
    expect(mockedMaplibre.Map).toHaveBeenCalled();
    expect(map.addControl).toHaveBeenCalledWith(nav);
    expect(map.remove).toHaveBeenCalled();
  });
});
