import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as maplibregl from "maplibre-gl";
import { beforeEach, describe, expect, it, vi } from "vitest";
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
});
