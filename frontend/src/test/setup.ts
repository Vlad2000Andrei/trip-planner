import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

afterEach(() => {
  cleanup();
});

if (typeof window !== "undefined") {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(() => false),
    }),
  });
}

export function createMockMapInstance() {
  const canvas = { style: { cursor: "" } as CSSStyleDeclaration };
  const sources = new Map<string, { type: string; data: unknown; setData: ReturnType<typeof vi.fn> }>();
  const layers = new Map<string, unknown>();
  const listeners = new Map<string, Set<(e?: unknown) => void>>();
  const off = vi.fn((ev: string, cb: (e?: unknown) => void) => {
    listeners.get(ev)?.delete(cb);
  });
  const on = vi.fn((ev: string, cb: (e?: unknown) => void) => {
    if (!listeners.has(ev)) listeners.set(ev, new Set());
    listeners.get(ev)!.add(cb);
  });
  const once = vi.fn((ev: string, cb: (e?: unknown) => void) => {
    const wrapper = (e?: unknown) => {
      off(ev, wrapper);
      cb(e);
    };
    on(ev, wrapper);
  });
  return {
    on,
    off,
    once,
    addControl: vi.fn(),
    removeControl: vi.fn(),
    addSource: vi.fn((id: string, source: { type: string; data: unknown }) => {
      const entry = {
        ...source,
        setData: vi.fn((next: unknown) => {
          entry.data = next;
        }),
      };
      sources.set(id, entry);
      return entry;
    }),
    getSource: vi.fn((id: string) => sources.get(id)),
    addLayer: vi.fn((layer: { id: string }) => {
      layers.set(layer.id, layer);
    }),
    getLayer: vi.fn((id: string) => layers.get(id)),
    removeLayer: vi.fn((id: string) => {
      layers.delete(id);
    }),
    removeSource: vi.fn((id: string) => {
      sources.delete(id);
    }),
    isStyleLoaded: vi.fn(() => true),
    flyTo: vi.fn(),
    easeTo: vi.fn(),
    fitBounds: vi.fn(),
    resize: vi.fn(),
    setStyle: vi.fn(),
    getCanvas: vi.fn(() => canvas),
    remove: vi.fn(),
  };
}

const MockMap = vi.fn(() => createMockMapInstance());
const MockNavigationControl = vi.fn(() => ({}));
const MockMarker = vi.fn((options?: { element?: HTMLElement }) => {
  const el = options?.element ?? document.createElement("div");
  return {
    setLngLat: vi.fn().mockReturnThis(),
    setPopup: vi.fn().mockReturnThis(),
    addTo: vi.fn().mockReturnThis(),
    remove: vi.fn(),
    getElement: vi.fn(() => el),
  };
});
const MockPopup = vi.fn(() => ({
  setLngLat: vi.fn().mockReturnThis(),
  setDOMContent: vi.fn().mockReturnThis(),
  setHTML: vi.fn().mockReturnThis(),
  addTo: vi.fn().mockReturnThis(),
  remove: vi.fn(),
}));
const MockLngLatBounds = vi.fn(() => ({
  extend: vi.fn().mockReturnThis(),
  isEmpty: vi.fn(() => false),
}));

const maplibreMock = {
  Map: MockMap,
  NavigationControl: MockNavigationControl,
  Marker: MockMarker,
  Popup: MockPopup,
  LngLatBounds: MockLngLatBounds,
};

vi.mock("maplibre-gl", () => ({
  ...maplibreMock,
  default: maplibreMock,
}));
