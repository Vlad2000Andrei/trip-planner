import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as maplibregl from "maplibre-gl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DayRouteResponse, DayWithStops } from "../api/days";
import type { Accommodation, Transport } from "../api/logistics";
import type { Place } from "../api/places";
import { TripMap } from "./TripMap";

const makePlace = (overrides: Partial<Place> = {}): Place => ({
  id: "p-1", trip_id: "t-1", name: "Weekenders Coffee", category: "coffee", priority: "must_do", status: "shortlist",
  lat: 35.006, lng: 135.763, address: "560 Honeyanocho", neighborhood: "Nakagyo",
  url: "https://weekenders.example.com", estimated_duration_min: 30, tags: ["espresso"], notes: null,
  scheduled_days: [{ day_id: "d-1", date: "2099-10-12", day_number: 1, stop_id: "s-1" }],
  created_at: "2026-05-01T00:00:00Z", updated_at: "2026-05-01T00:00:00Z",
  ...overrides,
});

const latestMap = () => {
  const res = vi.mocked(maplibregl.Map).mock.results;
  return res[res.length - 1]!.value as ReturnType<typeof import("../test/setup").createMockMapInstance>;
};

const markers = () => vi.mocked(maplibregl.Marker).mock.results.map((r) => r.value as {
  setLngLat: ReturnType<typeof vi.fn>; addTo: ReturnType<typeof vi.fn>; remove: ReturnType<typeof vi.fn>; getElement: () => HTMLDivElement;
});

const pinButton = (idx: number) => markers()[idx].getElement().querySelector("button") as HTMLButtonElement;
const activeUserMarkers = () =>
  markers().filter((m) => m.remove.mock.calls.length === 0 && m.getElement().querySelector('[data-testid="user-location-marker"]'));

const findMapClickHandlers = (map: ReturnType<typeof latestMap>) =>
  map.on.mock.calls.filter(([ev]) => ev === "click").map(([, cb]) => cb as (e: unknown) => void);

describe("TripMap", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it("renders category-coded markers, updates on changes, fits bounds once per fitKey, and removes on unmount", async () => {
    const user = userEvent.setup();
    const p1 = makePlace({ id: "p-1", category: "coffee" });
    const p2 = makePlace({ id: "p-2", name: "Nishiki Market", category: "food", lat: 35.005, lng: 135.765, scheduled_days: [] });

    const { rerender, unmount } = render(<TripMap places={[]} tripCenter={{ lat: 35.0116, lng: 135.7681 }} tripZoom={13} fitKey="t-1" />);
    const map = latestMap();
    expect(map.fitBounds).not.toHaveBeenCalled();

    rerender(<TripMap places={[p1, p2]} tripCenter={{ lat: 35.0116, lng: 135.7681 }} tripZoom={13} fitKey="t-1" />);
    expect(maplibregl.Marker).toHaveBeenCalledTimes(2);
    expect(pinButton(0).dataset.category).toBe("coffee");
    expect(pinButton(1).dataset.category).toBe("food");
    expect(pinButton(0).querySelector("svg")).not.toBeNull();
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    expect(map.fitBounds).toHaveBeenCalledWith([[135.763, 35.005], [135.765, 35.006]], expect.objectContaining({ padding: 56, maxZoom: 15 }));

    // Updating a place updates marker position & metadata without recreating, and does not re-fit bounds.
    const p1Moved = makePlace({ id: "p-1", name: "Weekenders Roastery", category: "drinks", lat: 35.01, lng: 135.77 });
    rerender(<TripMap places={[p1Moved]} tripCenter={{ lat: 35.0116, lng: 135.7681 }} tripZoom={13} fitKey="t-1" />);
    expect(maplibregl.Marker).toHaveBeenCalledTimes(2);
    expect(markers()[0].setLngLat).toHaveBeenLastCalledWith([135.77, 35.01]);
    expect(pinButton(0).dataset.category).toBe("drinks");
    expect(pinButton(0)).toHaveAttribute("aria-label", expect.stringContaining("Weekenders Roastery"));
    expect(markers()[1].remove).toHaveBeenCalledTimes(1);
    expect(map.fitBounds).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: /fit pins/i }));
    expect(map.fitBounds).toHaveBeenCalledTimes(2);

    unmount();
    expect(markers()[0].remove).toHaveBeenCalledTimes(1);
  });

  it("syncs hover/selection without mutating Marker root transform, clears stale popover, and handles BaseMap retry", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const onHover = vi.fn();
    const onEdit = vi.fn();
    const place = makePlace({ name: "<img src=x onerror=alert(1)>", url: "javascript:alert(1)" });
    const place2 = makePlace({ id: "p-2", name: "Kurasu", lat: 34.99, lng: 135.75 });

    const { rerender } = render(
      <TripMap places={[place, place2]} fitKey="t-1" selectedPlaceId={null} hoveredPlaceId={null} onSelectPlace={onSelect} onHoverPlace={onHover} onEditPlace={onEdit} />,
    );
    const map = latestMap();
    const wrapperEl = markers()[0].getElement();
    const pinEl = pinButton(0);

    fireEvent.mouseEnter(pinEl);
    expect(onHover).toHaveBeenCalledWith("p-1");
    fireEvent.mouseLeave(pinEl);
    expect(onHover).toHaveBeenLastCalledWith(null);

    rerender(<TripMap places={[place, place2]} fitKey="t-1" selectedPlaceId="p-1" hoveredPlaceId="p-1" onSelectPlace={onSelect} onHoverPlace={onHover} onEditPlace={onEdit} />);
    expect(pinEl.dataset.selected).toBe("true");
    expect(pinEl.dataset.hovered).toBe("true");
    expect(pinEl.style.transform).toBe("scale(1.25)");
    expect(wrapperEl.style.transform).toBe("");
    expect(wrapperEl.className).not.toContain("transition-transform");
    expect(map.easeTo).toHaveBeenCalledWith({ center: [place.lng, place.lat] });

    await user.click(pinEl);
    expect(onSelect).toHaveBeenCalledWith(place);
    const popover = screen.getByRole("dialog", { name: place.name });
    expect(within(popover).getByText(place.name)).toBeInTheDocument();
    expect(popover.querySelector("img")).toBeNull();
    expect(within(popover).queryByRole("link")).not.toBeInTheDocument();
    expect(within(popover).getByText("Day 1")).toBeInTheDocument();

    // Selecting another place closes stale popover from place 1.
    rerender(<TripMap places={[place, place2]} fitKey="t-1" selectedPlaceId="p-2" hoveredPlaceId={null} onSelectPlace={onSelect} onHoverPlace={onHover} onEditPlace={onEdit} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(pinEl);
    expect(screen.getByRole("dialog", { name: place.name })).toBeInTheDocument();
    await user.click(within(screen.getByRole("dialog", { name: place.name })).getByRole("button", { name: /^edit$/i }));
    expect(onEdit).toHaveBeenCalledWith(place);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(pinEl);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /close pin details/i }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(pinEl);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    // Regression: BaseMap tile error + Retry replaces map instance and re-mounts markers + fitBounds.
    const errorCb = map.on.mock.calls.find(([ev]) => ev === "error")?.[1] as ((e: unknown) => void) | undefined;
    act(() => { errorCb?.({ error: new Error("Tile error") }); });
    await user.click(screen.getByRole("button", { name: /retry/i }));
    const retriedMap = latestMap();
    expect(retriedMap).not.toBe(map);
    expect(markers()[0].remove).toHaveBeenCalled();
    expect(maplibregl.Marker).toHaveBeenCalledTimes(4);
    expect(markers()[2].addTo).toHaveBeenCalledWith(retriedMap);
    expect(retriedMap.fitBounds).toHaveBeenCalledTimes(1);
  });

  it("handles drop-pin mode cursor, map click capture, marker click isolation, and Escape cancel", async () => {
    const user = userEvent.setup();
    const onToggleDropPin = vi.fn();
    const onDropPin = vi.fn();
    const place = makePlace();

    const { rerender } = render(
      <TripMap places={[place]} dropPinMode={false} onToggleDropPin={onToggleDropPin} onDropPin={onDropPin} />,
    );
    const map = latestMap();
    expect(map.getCanvas().style.cursor).toBe("");

    await user.click(screen.getByRole("button", { name: /drop pin on map/i }));
    expect(onToggleDropPin).toHaveBeenCalledTimes(1);

    rerender(<TripMap places={[place]} dropPinMode={true} onToggleDropPin={onToggleDropPin} onDropPin={onDropPin} />);
    expect(map.getCanvas().style.cursor).toBe("crosshair");
    expect(screen.getByText(/click anywhere on the map to drop a pin/i)).toBeInTheDocument();

    const clickHandlers = findMapClickHandlers(map);
    expect(clickHandlers.length).toBeGreaterThan(0);
    const handler = clickHandlers[clickHandlers.length - 1]!;

    // Clicking over a marker element is ignored by drop-pin handler.
    act(() => {
      handler({ lngLat: { lat: 35.0, lng: 135.7 }, originalEvent: { target: pinButton(0) } });
    });
    expect(onDropPin).not.toHaveBeenCalled();

    act(() => {
      handler({ lngLat: { lat: 35.0123456, lng: 135.7654321 } });
    });
    expect(onDropPin).toHaveBeenCalledWith({ lat: 35.012346, lng: 135.765432 });

    await user.keyboard("{Escape}");
    expect(onToggleDropPin).toHaveBeenCalledTimes(2);

    rerender(<TripMap places={[place]} dropPinMode={false} onToggleDropPin={onToggleDropPin} onDropPin={onDropPin} />);
    expect(map.getCanvas().style.cursor).toBe("");
    expect(map.off).toHaveBeenCalledWith("click", handler);
  });

  it("toggles filter modes, renders numbered pins, syncs/clears mode-styled route layers, and handles style load & unmount", async () => {
    const user = userEvent.setup();
    const p1 = makePlace({ id: "p-1", name: "Nishiki Market", category: "food", lat: 35.005, lng: 135.7649 });
    const p2 = makePlace({ id: "p-2", name: "Weekenders Coffee", category: "coffee", lat: 35.006, lng: 135.763 });
    const pFar = makePlace({ id: "p-3", name: "Arashiyama", category: "activity", lat: 35.017, lng: 135.6713, scheduled_days: [] });
    const ts = "2026-05-01T00:00:00Z";
    const day1: DayWithStops = {
      id: "d-1", trip_id: "t-1", date: "2099-10-12", day_number: 1, title: null, default_travel_mode: "walk", notes: null,
      stops: [
        { id: "s-1", day_id: "d-1", place_id: "p-1", position: 0, start_time: null, duration_min: null, travel_mode_to_next: null, notes: null, place: p1, created_at: ts, updated_at: ts },
        { id: "s-2", day_id: "d-1", place_id: "p-2", position: 1, start_time: null, duration_min: null, travel_mode_to_next: null, notes: null, place: p2, created_at: ts, updated_at: ts },
      ],
      staying_accommodations: [], check_out_accommodations: [], transports: [], created_at: ts, updated_at: ts,
    };
    const route1: DayRouteResponse = {
      day_id: "d-1", date: "2099-10-12", default_travel_mode: "walk", total_distance_meters: 250, total_duration_seconds: 180,
      legs: [{ from_stop_id: "s-1", to_stop_id: "s-2", mode: "walk", provider: "valhalla", is_estimate: false, distance_meters: 250, duration_seconds: 180, geometry_geojson: { type: "LineString", coordinates: [[135.7649, 35.005], [135.763, 35.006]] }, external_maps_url: "https://maps.google.com" }],
    };

    const { rerender, unmount } = render(<TripMap places={[p1, p2, pFar]} activeDay={null} dayRoute={null} />);
    expect(screen.getByRole("button", { name: /^all places$/i })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /^selected day$/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /^day \+ nearby unscheduled$/i })).toBeDisabled();

    const map = latestMap();
    map.isStyleLoaded.mockReturnValue(false);

    rerender(<TripMap places={[p1, p2, pFar]} activeDay={day1} dayRoute={route1} />);
    await user.click(screen.getByRole("button", { name: /^selected day$/i }));
    expect(screen.getByRole("button", { name: /^selected day$/i })).toHaveAttribute("aria-pressed", "true");
    expect(pinButton(0).dataset.stopNumber).toBe("1");
    expect(pinButton(1).dataset.stopNumber).toBe("2");
    expect(markers()[2].remove).toHaveBeenCalled();

    // Style not loaded yet -> route source/layers deferred until 'load'.
    expect(map.addSource).not.toHaveBeenCalled();
    map.isStyleLoaded.mockReturnValue(true);
    const loadCbs = map.on.mock.calls.filter(([ev]) => ev === "load").map(([, cb]) => cb as () => void);
    act(() => { loadCbs.forEach((cb) => cb()); });

    expect(map.addSource).toHaveBeenCalledWith("day-route-source", expect.objectContaining({ type: "geojson" }));
    const layerIds = map.addLayer.mock.calls.map(([layer]) => (layer as { id: string }).id);
    expect(layerIds).toEqual(expect.arrayContaining(["day-route-walk", "day-route-bike", "day-route-drive", "day-route-transit", "day-route-estimate"]));

    const route2: DayRouteResponse = { ...route1, legs: [{ ...route1.legs[0], mode: "transit", is_estimate: true }] };
    rerender(<TripMap places={[p1, p2, pFar]} activeDay={day1} dayRoute={route2} />);
    const src = map.getSource("day-route-source") as { setData: ReturnType<typeof vi.fn>; data: { features: Array<{ properties: { mode: string; is_dashed: boolean } }> } };
    expect(src.setData).toHaveBeenCalled();
    expect(src.data.features[0]?.properties).toMatchObject({ mode: "transit", is_dashed: true });

    // Switching back to All Places clears route data and reverts numbered badges.
    await user.click(screen.getByRole("button", { name: /^all places$/i }));
    expect(src.data.features).toEqual([]);
    expect(pinButton(0).dataset.stopNumber).toBeUndefined();

    unmount();
    expect(map.removeLayer).toHaveBeenCalledWith("day-route-walk");
    expect(map.removeSource).toHaveBeenCalledWith("day-route-source");
  });

  it("renders faded nearby unscheduled pins in Day + Nearby Unscheduled mode and supports 1-click Add to Day", async () => {
    const user = userEvent.setup();
    const ts = "2026-05-01T00:00:00Z";
    const p1 = makePlace({ id: "p-1", name: "Nishiki Market", lat: 35.005, lng: 135.7649 });
    const pNear = makePlace({ id: "p-near", name: "Nearby Cafe", category: "coffee", lat: 35.006, lng: 135.763, scheduled_days: [] });
    const pFar = makePlace({ id: "p-far", name: "Far Temple", lat: 35.017, lng: 135.6713, scheduled_days: [] });
    const day1: DayWithStops = {
      id: "d-1", trip_id: "t-1", date: "2099-10-12", day_number: 1, title: null, default_travel_mode: "walk", notes: null,
      stops: [{ id: "s-1", day_id: "d-1", place_id: "p-1", position: 0, start_time: null, duration_min: null, travel_mode_to_next: null, notes: null, place: p1, created_at: ts, updated_at: ts }],
      staying_accommodations: [], check_out_accommodations: [], transports: [], created_at: ts, updated_at: ts,
    };
    const onAddToDay = vi.fn().mockRejectedValueOnce(new Error("Already scheduled")).mockResolvedValueOnce(undefined);

    render(<TripMap places={[p1, pNear, pFar]} activeDay={day1} onAddToDay={onAddToDay} />);
    await user.click(screen.getByRole("button", { name: /^day \+ nearby unscheduled$/i }));

    const nearbyBtn = markers().map((m) => m.getElement().querySelector("button")!).find((b) => b.dataset.placeId === "p-near")!;
    expect(nearbyBtn.dataset.faded).toBe("true");
    expect(nearbyBtn.style.opacity).toBe("0.55");
    const activeMarkers = markers().filter((m) => m.remove.mock.calls.length === 0);
    expect(activeMarkers.some((m) => m.getElement().querySelector("button")?.dataset.placeId === "p-far")).toBe(false);

    await user.click(nearbyBtn);
    const popover = screen.getByRole("dialog", { name: "Nearby Cafe" });
    await user.click(within(popover).getByRole("button", { name: /add to day/i }));
    expect(onAddToDay).toHaveBeenCalledWith("p-near");
    expect(await within(popover).findByRole("alert")).toHaveTextContent(/already scheduled/i);

    await user.click(within(popover).getByRole("button", { name: /add to day/i }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("renders stay pins with popover, transport hub pins, curved arcs, and 1-stop anchored routes with clean unmount", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const ts = "2026-05-01T00:00:00Z";
    const p1 = makePlace({ id: "p-1", name: "Nishiki Market", lat: 35.005, lng: 135.7649 });
    const stay: Accommodation = {
      id: "acc-1", trip_id: "t-1", name: "Hotel Kanra Kyoto", address: "190 Kitamachi", lat: 34.991, lng: 135.759,
      check_in_date: "2099-10-12", check_in_time: "15:00", check_out_date: "2099-10-14", check_out_time: "11:00",
      booking_ref: "KANRA-42", url: "https://kanra.example.com", notes: null, created_at: ts, updated_at: ts,
    };
    const tr1: Transport = {
      id: "tr-1", trip_id: "t-1", mode: "train", title: "Shinkansen Nozomi", carrier: "JR", reference_number: "23", booking_ref: "PNR-77",
      departure_location: "Tokyo Station", departure_lat: 35.6812, departure_lng: 139.7671,
      arrival_location: "Kyoto Station", arrival_lat: 34.9858, arrival_lng: 135.7588,
      departure_date: "2099-10-12", departure_time: "08:30", arrival_date: "2099-10-12", arrival_time: "10:45", notes: null, created_at: ts, updated_at: ts,
    };
    const day1: DayWithStops = {
      id: "d-1", trip_id: "t-1", date: "2099-10-12", day_number: 1, title: null, default_travel_mode: "walk", notes: null,
      stops: [{ id: "s-1", day_id: "d-1", place_id: "p-1", position: 0, start_time: null, duration_min: null, travel_mode_to_next: null, notes: null, place: p1, created_at: ts, updated_at: ts }],
      staying_accommodations: [{ ...stay, is_check_in: true }], check_out_accommodations: [],
      transports: [{ ...tr1, day_role: "same_day" }], created_at: ts, updated_at: ts,
    };
    const anchoredRoute: DayRouteResponse = {
      day_id: "d-1", date: "2099-10-12", default_travel_mode: "walk", total_distance_meters: 1900, total_duration_seconds: 1320,
      legs: [{ kind: "hotel_start", from_stop_id: "acc-1", to_stop_id: "s-1", mode: "walk", provider: "valhalla", is_estimate: false, distance_meters: 950, duration_seconds: 660, geometry_geojson: { type: "LineString", coordinates: [[135.759, 34.991], [135.7649, 35.005]] }, external_maps_url: "https://maps.google.com" }],
    };

    const { unmount } = render(
      <TripMap places={[p1]} accommodations={[stay]} transports={[tr1]} activeDay={day1} dayRoute={anchoredRoute} filterMode="day" />,
    );
    const map = latestMap();
    const stayBtn = markers().map((m) => m.getElement().querySelector("button")!).find((b) => b.dataset.pinType === "stay")!;
    const hubBtns = markers().map((m) => m.getElement().querySelector("button")!).filter((b) => b.dataset.pinType === "transport-hub");
    expect(stayBtn.dataset.stayId).toBe("acc-1");
    expect(hubBtns).toHaveLength(2);
    expect(map.addSource).toHaveBeenCalledWith("transport-arcs-source", expect.objectContaining({ type: "geojson" }));
    expect(map.addSource).toHaveBeenCalledWith("day-route-source", expect.objectContaining({ type: "geojson" }));
    expect(map.addLayer).toHaveBeenCalledWith(expect.objectContaining({ id: "transport-arcs-layer", source: "transport-arcs-source" }));

    await user.click(stayBtn);
    const stayDialog = screen.getByRole("dialog", { name: "Hotel Kanra Kyoto" });
    await user.click(within(stayDialog).getByRole("button", { name: /copy booking reference/i }));
    expect(writeText).toHaveBeenCalledWith("KANRA-42");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(hubBtns[0]!);
    expect(screen.getByRole("dialog", { name: /tokyo station/i })).toBeInTheDocument();

    unmount();
    expect(map.removeLayer).toHaveBeenCalledWith("transport-arcs-layer");
    expect(map.removeSource).toHaveBeenCalledWith("transport-arcs-source");
    vi.unstubAllGlobals();
  });

  it("renders and removes live userCoords marker, avoids redundant easeTo, and filters activeCategories cleanly", async () => {
    const user = userEvent.setup();
    const p1 = makePlace({ id: "p-1", name: "Weekenders Coffee", category: "coffee", lat: 35.006, lng: 135.763 });
    const p2 = makePlace({ id: "p-2", name: "Nishiki Market", category: "food", lat: 35.005, lng: 135.7649 });

    const { rerender, unmount } = render(<TripMap places={[p1, p2]} userCoords={null} />);
    const map = latestMap();
    expect(maplibregl.Marker).toHaveBeenCalledTimes(2);
    expect(activeUserMarkers()).toHaveLength(0);

    rerender(<TripMap places={[p1, p2]} userCoords={{ lat: 35.0055, lng: 135.764 }} />);
    expect(activeUserMarkers()).toHaveLength(1);
    expect(activeUserMarkers()[0]!.setLngLat).toHaveBeenLastCalledWith([135.764, 35.0055]);
    expect(map.easeTo).toHaveBeenCalledTimes(1);
    expect(map.easeTo).toHaveBeenLastCalledWith({ center: [135.764, 35.0055] });

    // New object identity with identical coords does not re-trigger easeTo.
    rerender(<TripMap places={[p1, p2]} userCoords={{ lat: 35.0055, lng: 135.764 }} />);
    expect(map.easeTo).toHaveBeenCalledTimes(1);

    // Open popover on p1, then filter it out via activeCategories -> clears popover so re-enabling does not reopen it.
    await user.click(pinButton(0));
    expect(screen.getByRole("dialog", { name: "Weekenders Coffee" })).toBeInTheDocument();
    rerender(<TripMap places={[p1, p2]} userCoords={{ lat: 35.0055, lng: 135.764 }} activeCategories={["food"]} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    rerender(<TripMap places={[p1, p2]} userCoords={{ lat: 35.0055, lng: 135.764 }} activeCategories={[]} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    rerender(<TripMap places={[p1, p2]} userCoords={null} />);
    expect(activeUserMarkers()).toHaveLength(0);
    unmount();
  });
});
