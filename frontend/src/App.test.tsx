import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as maplibregl from "maplibre-gl";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { OPENFREEMAP_STYLE_URL } from "./components/mapConfig";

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

  it("renders header, healthy badge, and BaseMap with OpenFreeMap tiles when /api/v1/health returns 200", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ status: "ok", database: "ok", version: "0.1.0" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    renderApp();

    expect(screen.getByRole("heading", { name: /trip planner/i })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/checking api/i);
    expect(
      screen.getByRole("region", { name: /interactive map/i }),
    ).toBeInTheDocument();
    expect(maplibregl.Map).toHaveBeenCalledWith(
      expect.objectContaining({
        style: OPENFREEMAP_STYLE_URL,
      }),
    );

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(/api healthy/i);
    });
    expect(screen.getByRole("status")).toHaveTextContent("v0.1.0");
  });

  it("renders degraded badge when /api/v1/health returns 503 error envelope", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: "SERVICE_UNAVAILABLE",
            message: "Database is unavailable",
          },
        }),
        { status: 503, headers: { "Content-Type": "application/json" } },
      ),
    );

    renderApp();

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(/api unavailable/i);
    });
    expect(screen.getByRole("status")).toHaveTextContent(
      /database is unavailable/i,
    );
  });

  it("renders unavailable badge on network error and retries on click", async () => {
    const user = userEvent.setup();
    fetchMock
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ status: "ok", database: "ok", version: "0.1.0" }),
          { status: 200 },
        ),
      );

    renderApp();

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(/api unavailable/i);
    });

    await user.click(screen.getByRole("button", { name: /retry/i }));

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(/api healthy/i);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("aborts in-flight health request cleanly on unmount", () => {
    let capturedSignal: AbortSignal | undefined;
    fetchMock.mockImplementation((_input, init) => {
      capturedSignal = init?.signal ?? undefined;
      return new Promise<Response>(() => {});
    });

    const { unmount } = renderApp();
    expect(capturedSignal?.aborted).toBe(false);

    unmount();
    expect(capturedSignal?.aborted).toBe(true);
  });

  it("provides a working reusable maplibre-gl mock in test setup", async () => {
    const maplibregl = await vi.importMock<{
      Map: ReturnType<typeof vi.fn>;
      NavigationControl: ReturnType<typeof vi.fn>;
    }>("maplibre-gl");
    const container = document.createElement("div");
    const map = new maplibregl.Map({
      container,
      style: "https://tiles.openfreemap.org/styles/liberty",
      center: [0, 0],
      zoom: 2,
    });
    const nav = new maplibregl.NavigationControl();
    map.addControl(nav);
    map.remove();

    expect(maplibregl.Map).toHaveBeenCalled();
    expect(map.addControl).toHaveBeenCalledWith(nav);
    expect(map.remove).toHaveBeenCalled();
  });
});
