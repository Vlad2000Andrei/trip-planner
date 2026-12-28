import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as maplibregl from "maplibre-gl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMockMapInstance } from "../test/setup";
import { BaseMap } from "./BaseMap";
import {
  DEFAULT_MAP_CENTER,
  DEFAULT_MAP_ZOOM,
  OPENFREEMAP_STYLE_URL,
} from "./mapConfig";

type MapInstanceMock = ReturnType<typeof createMockMapInstance>;

function getLatestMapInstance(): MapInstanceMock {
  const results = vi.mocked(maplibregl.Map).mock.results;
  const last = results[results.length - 1];
  if (!last || last.type !== "return") {
    throw new Error("Expected a mocked Map instance");
  }
  return last.value as unknown as MapInstanceMock;
}

function findMapHandler(
  map: MapInstanceMock,
  eventName: string,
): ((event?: unknown) => void) | undefined {
  const call = map.on.mock.calls.find(([event]) => event === eventName);
  return call?.[1] as ((event?: unknown) => void) | undefined;
}

describe("BaseMap", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.mocked(maplibregl.Map).mockImplementation(
      () => createMockMapInstance() as unknown as maplibregl.Map,
    );
  });

  it("initializes MapLibre with OpenFreeMap style, default center/zoom, and navigation control", () => {
    render(<BaseMap />);

    expect(
      screen.getByRole("region", { name: /interactive map/i }),
    ).toBeInTheDocument();

    expect(maplibregl.Map).toHaveBeenCalledTimes(1);
    expect(maplibregl.Map).toHaveBeenCalledWith(
      expect.objectContaining({
        container: expect.any(HTMLElement),
        style: OPENFREEMAP_STYLE_URL,
        center: DEFAULT_MAP_CENTER,
        zoom: DEFAULT_MAP_ZOOM,
      }),
    );

    const map = getLatestMapInstance();
    expect(maplibregl.NavigationControl).toHaveBeenCalledWith(
      expect.objectContaining({ visualizePitch: true }),
    );
    const navInstance = vi.mocked(maplibregl.NavigationControl).mock.results[0]
      ?.value;
    expect(map.addControl).toHaveBeenCalledWith(navInstance, "top-right");
    expect(map.easeTo).not.toHaveBeenCalled();
  });

  it("accepts custom center, zoom, styleUrl, and calls onMapReady on load", () => {
    const onMapReady = vi.fn();
    render(
      <BaseMap
        center={[135.7681, 35.0116]}
        zoom={12}
        styleUrl="https://example.test/style.json"
        onMapReady={onMapReady}
      />,
    );

    expect(maplibregl.Map).toHaveBeenCalledWith(
      expect.objectContaining({
        style: "https://example.test/style.json",
        center: [135.7681, 35.0116],
        zoom: 12,
      }),
    );

    const map = getLatestMapInstance();
    const loadHandler = findMapHandler(map, "load");
    expect(loadHandler).toBeDefined();

    act(() => {
      loadHandler?.();
    });
    expect(onMapReady).toHaveBeenCalledWith(map);
  });

  it("updates camera via easeTo only when center or zoom changes after mount", () => {
    const { rerender } = render(<BaseMap center={[10, 20]} zoom={5} />);
    const map = getLatestMapInstance();
    expect(map.easeTo).not.toHaveBeenCalled();

    // Passing a new array with identical coordinates should not trigger easeTo.
    rerender(<BaseMap center={[10, 20]} zoom={5} />);
    expect(map.easeTo).not.toHaveBeenCalled();

    rerender(<BaseMap center={[139.7, 35.68]} zoom={11} />);
    expect(map.easeTo).toHaveBeenCalledWith({
      center: [139.7, 35.68],
      zoom: 11,
    });
  });

  it("resizes the map on ResizeObserver and window resize, and cleans up on unmount", () => {
    let observerCallback: ResizeObserverCallback | undefined;
    const observe = vi.fn();
    const disconnect = vi.fn();
    const MockResizeObserver = vi.fn((cb: ResizeObserverCallback) => {
      observerCallback = cb;
      return { observe, unobserve: vi.fn(), disconnect };
    });
    vi.stubGlobal("ResizeObserver", MockResizeObserver);

    const { unmount } = render(<BaseMap />);
    const map = getLatestMapInstance();

    expect(observe).toHaveBeenCalledTimes(1);

    act(() => {
      observerCallback?.([], {} as ResizeObserver);
    });
    expect(map.resize).toHaveBeenCalledTimes(1);

    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(map.resize).toHaveBeenCalledTimes(2);

    unmount();
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(map.off).toHaveBeenCalledWith("load", expect.any(Function));
    expect(map.off).toHaveBeenCalledWith("error", expect.any(Function));
    expect(map.remove).toHaveBeenCalledTimes(1);
  });

  it("shows a non-blocking fallback banner on map tile/style error and supports dismiss and retry", async () => {
    const user = userEvent.setup();
    render(<BaseMap />);
    const firstMap = getLatestMapInstance();
    const errorHandler = findMapHandler(firstMap, "error");
    expect(errorHandler).toBeDefined();

    act(() => {
      errorHandler?.({ error: new Error("Failed to fetch vector tiles") });
    });

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/map tiles unavailable/i);
    expect(alert).toHaveTextContent(/failed to fetch vector tiles/i);

    await user.click(screen.getByRole("button", { name: /dismiss/i }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    act(() => {
      errorHandler?.({ error: new Error("Style load failed") });
    });
    expect(screen.getByRole("alert")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /retry/i }));

    expect(firstMap.remove).toHaveBeenCalledTimes(1);
    expect(maplibregl.Map).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows non-blocking fallback when MapLibre throws synchronously (e.g. WebGL unsupported)", () => {
    vi.mocked(maplibregl.Map).mockImplementation(() => {
      throw new Error("Failed to initialize WebGL");
    });

    render(<BaseMap />);

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/unable to initialize map/i);
    expect(alert).toHaveTextContent(/failed to initialize webgl/i);
  });
});
