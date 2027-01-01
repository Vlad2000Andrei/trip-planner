import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as maplibregl from "maplibre-gl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Place } from "../api/places";
import type { GeolocationState } from "../hooks/useGeolocation";
import { MobileMapView } from "./MobileMapView";

const ts = "2026-05-01T00:00:00Z";
const places: Place[] = [
  { id: "p-1", trip_id: "t-1", name: "Nishiki Food", category: "food", priority: "must_do", status: "shortlist", lat: 35.005, lng: 135.7649, address: null, neighborhood: null, url: null, estimated_duration_min: 60, tags: [], notes: null, scheduled_days: [], created_at: ts, updated_at: ts },
  { id: "p-2", trip_id: "t-1", name: "Weekenders Coffee", category: "coffee", priority: "idea", status: "shortlist", lat: 35.006, lng: 135.763, address: null, neighborhood: null, url: null, estimated_duration_min: 30, tags: [], notes: null, scheduled_days: [], created_at: ts, updated_at: ts },
  { id: "p-3", trip_id: "t-1", name: "Bar K6", category: "drinks", priority: "backup", status: "shortlist", lat: 35.008, lng: 135.77, address: null, neighborhood: null, url: null, estimated_duration_min: 60, tags: [], notes: null, scheduled_days: [], created_at: ts, updated_at: ts },
];

const makeGeo = (over: Partial<GeolocationState> = {}): GeolocationState => ({
  status: "idle", coords: null, errorMessage: null, errorKind: null,
  requestLocation: vi.fn(), clearLocation: vi.fn(), ...over,
});

const activeMarkers = () =>
  vi.mocked(maplibregl.Marker).mock.results
    .map((r) => r.value as { remove: ReturnType<typeof vi.fn>; getElement: () => HTMLElement })
    .filter((m) => m.remove.mock.calls.length === 0);

const activePlaceIds = () =>
  activeMarkers()
    .map((m) => m.getElement().querySelector("button")?.dataset.placeId)
    .filter((id): id is string => Boolean(id))
    .sort();

const activeUserMarkers = () =>
  activeMarkers().filter((m) => m.getElement().querySelector('[data-testid="user-location-marker"]'));

describe("MobileMapView", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it("renders Near Me (>=44px) and category toggles without auto-prompting GPS, and filters pins by category", async () => {
    const user = userEvent.setup();
    const geo = makeGeo();
    render(<MobileMapView places={places} geolocation={geo} onRequestLocation={geo.requestLocation} onClearLocation={geo.clearLocation} />);

    expect(geo.requestLocation).not.toHaveBeenCalled();
    const nearMeBtn = screen.getByRole("button", { name: /near me/i });
    expect(nearMeBtn.className).toContain("min-h-[44px]");
    expect(nearMeBtn.className).toContain("min-w-[44px]");

    await user.click(nearMeBtn);
    expect(geo.requestLocation).toHaveBeenCalledTimes(1);

    expect(activePlaceIds()).toEqual(["p-1", "p-2", "p-3"]);

    const foodBtn = screen.getByRole("button", { name: "Food" });
    const coffeeBtn = screen.getByRole("button", { name: "Coffee" });
    expect(screen.getByRole("button", { name: "Drinks" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "Things to Do" })).toHaveAttribute("aria-pressed", "false");

    await user.click(coffeeBtn);
    expect(coffeeBtn).toHaveAttribute("aria-pressed", "true");
    expect(activePlaceIds()).toEqual(["p-2"]);

    await user.click(foodBtn);
    expect(activePlaceIds()).toEqual(["p-1", "p-2"]);

    await user.click(coffeeBtn);
    await user.click(foodBtn);
    expect(activePlaceIds()).toEqual(["p-1", "p-2", "p-3"]);
  });

  it("renders live user marker with Turn off action when ready, and dismissible non-blocking error banner", async () => {
    const user = userEvent.setup();
    const readyGeo = makeGeo({ status: "ready", coords: { lat: 35.0055, lng: 135.764 } });
    const { rerender } = render(<MobileMapView places={places} geolocation={readyGeo} onRequestLocation={readyGeo.requestLocation} onClearLocation={readyGeo.clearLocation} />);

    expect(activeUserMarkers()).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: /turn off location/i }));
    expect(readyGeo.clearLocation).toHaveBeenCalledTimes(1);

    const errorGeo = makeGeo({ status: "error", errorKind: "denied", errorMessage: "Location permission denied." });
    rerender(<MobileMapView places={places} geolocation={errorGeo} onRequestLocation={errorGeo.requestLocation} onClearLocation={errorGeo.clearLocation} />);
    expect(activeUserMarkers()).toHaveLength(0);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/location permission denied/i);

    await user.click(screen.getByRole("button", { name: /retry location/i }));
    expect(errorGeo.requestLocation).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: /dismiss location error/i }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("group", { name: /category filters/i })).toBeInTheDocument();
  });
});
