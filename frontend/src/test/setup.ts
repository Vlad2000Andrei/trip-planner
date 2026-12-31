import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

afterEach(() => {
  cleanup();
});

export function createMockMapInstance() {
  const canvas = { style: { cursor: "" } as CSSStyleDeclaration };
  return {
    on: vi.fn(),
    off: vi.fn(),
    once: vi.fn(),
    addControl: vi.fn(),
    removeControl: vi.fn(),
    addSource: vi.fn(),
    getSource: vi.fn(),
    addLayer: vi.fn(),
    getLayer: vi.fn(),
    removeLayer: vi.fn(),
    removeSource: vi.fn(),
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
