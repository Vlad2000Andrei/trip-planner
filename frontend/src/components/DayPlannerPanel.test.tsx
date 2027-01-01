import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { DayRouteResponse, DayStop, DayWithStops } from "../api/days";
import type { Accommodation, DayTransport } from "../api/logistics";
import { DayPlannerPanel } from "./DayPlannerPanel";

const ts = "2026-05-01T00:00:00Z";
const stopA: DayStop = {
  id: "s-1", day_id: "d-1", place_id: "p-1", position: 0, start_time: "09:00", duration_min: 60, travel_mode_to_next: "transit", notes: "Ticket ready", created_at: ts, updated_at: ts,
  place: { id: "p-1", trip_id: "t-1", name: "Nishiki Market", category: "food", priority: "must_do", status: "shortlist", lat: 35.005, lng: 135.7649, address: null, neighborhood: "Nakagyo", url: null, estimated_duration_min: 90, tags: [], notes: "Eat early", created_at: ts, updated_at: ts },
};
const stopB: DayStop = {
  ...stopA, id: "s-2", place_id: "p-2", position: 1, start_time: null, duration_min: null, travel_mode_to_next: null, notes: null,
  place: { ...stopA.place, id: "p-2", name: "Weekenders Coffee", category: "coffee", estimated_duration_min: 30, notes: null },
};
const days: DayWithStops[] = [
  { id: "d-1", trip_id: "t-1", date: "2099-10-12", day_number: 1, title: "Central Kyoto", default_travel_mode: "walk", notes: "Comfy shoes", stops: [stopA, stopB], staying_accommodations: [], check_out_accommodations: [], transports: [], created_at: ts, updated_at: ts },
  { id: "d-2", trip_id: "t-1", date: "2099-10-13", day_number: 2, title: null, default_travel_mode: "bike", notes: null, stops: [], staying_accommodations: [], check_out_accommodations: [], transports: [], created_at: ts, updated_at: ts },
];

describe("DayPlannerPanel", () => {
  it("renders draft empty state when trip has no days", () => {
    render(<DayPlannerPanel days={[]} activeDayId={null} onSelectDay={vi.fn()} onUpdateDay={vi.fn()} onUpdateStop={vi.fn()} onRemoveStop={vi.fn()} onReorderStops={vi.fn()} />);
    expect(screen.getByText(/no trip dates set yet/i)).toBeInTheDocument();
  });

  it("renders day tabs, switches days, and updates day travel mode and metadata", async () => {
    const user = userEvent.setup();
    const onSelectDay = vi.fn();
    const onUpdateDay = vi.fn().mockResolvedValue(undefined);
    const { rerender } = render(<DayPlannerPanel days={days} activeDayId="d-1" onSelectDay={onSelectDay} onUpdateDay={onUpdateDay} onUpdateStop={vi.fn()} onRemoveStop={vi.fn()} onReorderStops={vi.fn()} />);

    expect(screen.getByRole("tab", { name: /day 1/i })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Nishiki Market")).toBeInTheDocument();
    expect(screen.getByText("Flexible")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText(/default travel mode/i), "drive");
    expect(onUpdateDay).toHaveBeenCalledWith("d-1", { default_travel_mode: "drive" });

    const titleInput = screen.getByLabelText(/day title/i);
    await user.clear(titleInput);
    await user.type(titleInput, "Gion Walk");
    await user.click(screen.getByRole("button", { name: /save day/i }));
    expect(onUpdateDay).toHaveBeenCalledWith("d-1", { title: "Gion Walk", notes: "Comfy shoes" });

    await user.click(screen.getByRole("tab", { name: /day 2/i }));
    expect(onSelectDay).toHaveBeenCalledWith("d-2");
    rerender(<DayPlannerPanel days={days} activeDayId="d-2" onSelectDay={onSelectDay} onUpdateDay={onUpdateDay} onUpdateStop={vi.fn()} onRemoveStop={vi.fn()} onReorderStops={vi.fn()} />);
    expect(screen.getByText(/no stops scheduled for day 2/i)).toBeInTheDocument();
  });

  it("edits, clears overrides, focuses, and removes a stop", async () => {
    const user = userEvent.setup();
    const [onUpdateStop, onRemoveStop, onSelectPlace] = [vi.fn().mockResolvedValue(undefined), vi.fn().mockResolvedValue(undefined), vi.fn()];
    render(<DayPlannerPanel days={days} activeDayId="d-1" onSelectDay={vi.fn()} onSelectPlace={onSelectPlace} onUpdateDay={vi.fn()} onUpdateStop={onUpdateStop} onRemoveStop={onRemoveStop} onReorderStops={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: /focus nishiki market/i }));
    expect(onSelectPlace).toHaveBeenCalledWith("p-1");

    await user.click(screen.getByRole("button", { name: /edit nishiki market/i }));
    const card = screen.getByText("Nishiki Market").closest("li")!;
    await user.clear(within(card).getByLabelText(/start time/i));
    await user.clear(within(card).getByLabelText(/duration/i));
    await user.selectOptions(within(card).getByLabelText(/travel mode to next/i), "");
    await user.clear(within(card).getByLabelText(/stop notes/i));
    await user.click(within(card).getByRole("button", { name: /^save$/i }));
    expect(onUpdateStop).toHaveBeenCalledWith("s-1", { start_time: null, duration_min: null, travel_mode_to_next: null, notes: null });

    await user.click(screen.getByRole("button", { name: /remove weekenders coffee from day/i }));
    expect(onRemoveStop).toHaveBeenCalledWith(stopB);
  });

  it("reorders stops via keyboard sensors and shows alert toast when reorder fails", async () => {
    const user = userEvent.setup();
    const onReorderStops = vi.fn().mockRejectedValueOnce(new Error("Reorder failed"));
    const rectSpy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const li = this.closest("li");
      const idx = li?.parentElement ? Array.from(li.parentElement.children).indexOf(li) : 0;
      const top = Math.max(0, idx) * 100;
      return { top, bottom: top + 80, left: 0, right: 300, width: 300, height: 80, x: 0, y: top, toJSON: () => ({}) };
    });
    try {
      render(<DayPlannerPanel days={days} activeDayId="d-1" onSelectDay={vi.fn()} onUpdateDay={vi.fn()} onUpdateStop={vi.fn()} onRemoveStop={vi.fn()} onReorderStops={onReorderStops} />);
      const handle = screen.getByRole("button", { name: /reorder nishiki market/i });
      handle.focus();
      await user.keyboard(" {ArrowDown} ");
      expect(onReorderStops).toHaveBeenCalledWith("d-1", [expect.objectContaining({ id: "s-2", position: 0 }), expect.objectContaining({ id: "s-1", position: 1 })]);
      expect(await screen.findByRole("alert")).toHaveTextContent(/reorder failed/i);
    } finally {
      rectSpy.mockRestore();
    }
  });

  it("disables Edit/Remove during pending reorder and disables drag handle during pending remove", async () => {
    const user = userEvent.setup();
    let resolveReorder!: () => void;
    let resolveRemove!: () => void;
    const onReorderStops = vi.fn(() => new Promise<void>((r) => { resolveReorder = r; }));
    const onRemoveStop = vi.fn(() => new Promise<void>((r) => { resolveRemove = r; }));
    const rectSpy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const li = this.closest("li");
      const idx = li?.parentElement ? Array.from(li.parentElement.children).indexOf(li) : 0;
      const top = Math.max(0, idx) * 100;
      return { top, bottom: top + 80, left: 0, right: 300, width: 300, height: 80, x: 0, y: top, toJSON: () => ({}) };
    });
    try {
      render(<DayPlannerPanel days={days} activeDayId="d-1" onSelectDay={vi.fn()} onUpdateDay={vi.fn()} onUpdateStop={vi.fn()} onRemoveStop={onRemoveStop} onReorderStops={onReorderStops} />);
      const handle = screen.getByRole("button", { name: /reorder nishiki market/i });
      handle.focus();
      await user.keyboard(" {ArrowDown} ");
      expect(screen.getByRole("button", { name: /edit nishiki market/i })).toBeDisabled();
      expect(screen.getByRole("button", { name: /remove nishiki market from day/i })).toBeDisabled();
      resolveReorder();
      expect(await screen.findByRole("button", { name: /edit nishiki market/i })).toBeEnabled();

      await user.click(screen.getByRole("button", { name: /remove nishiki market from day/i }));
      expect(screen.getByRole("button", { name: /reorder weekenders coffee/i })).toBeDisabled();
      resolveRemove();
      expect(await screen.findByRole("button", { name: /reorder weekenders coffee/i })).toBeEnabled();
    } finally {
      rectSpy.mockRestore();
    }
  });

  it("disables Optimize Day Order with helper text when < 3 stops and enables it when >= 3 stops", async () => {
    const user = userEvent.setup();
    const onOptimizeDay = vi.fn();
    const { rerender } = render(<DayPlannerPanel days={days} activeDayId="d-1" onSelectDay={vi.fn()} onUpdateDay={vi.fn()} onUpdateStop={vi.fn()} onRemoveStop={vi.fn()} onReorderStops={vi.fn()} onOptimizeDay={onOptimizeDay} />);

    expect(screen.getByRole("button", { name: /optimize day order/i })).toBeDisabled();
    expect(screen.getByText(/add at least 3 stops to optimize route order/i)).toBeInTheDocument();

    const stopC: DayStop = { ...stopB, id: "s-3", place_id: "p-3", position: 2, place: { ...stopB.place, id: "p-3", name: "Kiyomizu-dera" } };
    const threeStopDays = [{ ...days[0], stops: [stopA, stopB, stopC] }, days[1]];
    rerender(<DayPlannerPanel days={threeStopDays} activeDayId="d-1" onSelectDay={vi.fn()} onUpdateDay={vi.fn()} onUpdateStop={vi.fn()} onRemoveStop={vi.fn()} onReorderStops={vi.fn()} onOptimizeDay={onOptimizeDay} />);

    const optBtn = screen.getByRole("button", { name: /optimize day order/i });
    expect(optBtn).toBeEnabled();
    expect(screen.queryByText(/add at least 3 stops to optimize route order/i)).not.toBeInTheDocument();
    await user.click(optBtn);
    expect(onOptimizeDay).toHaveBeenCalledTimes(1);
  });

  it("renders accommodation banner, anchor toggle states, hotel_start/hotel_end legs, and transport cards", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const stayGeo: Accommodation = {
      id: "acc-1", trip_id: "t-1", name: "Hotel Kanra Kyoto", address: "190 Kitamachi", lat: 34.991, lng: 135.759,
      check_in_date: "2099-10-12", check_in_time: "15:00", check_out_date: "2099-10-14", check_out_time: "11:00",
      booking_ref: "KANRA-42", url: null, notes: null, created_at: ts, updated_at: ts,
    };
    const stayOut: Accommodation = { ...stayGeo, id: "acc-0", name: "Tokyo Inn", check_in_date: "2099-10-10", check_out_date: "2099-10-12", booking_ref: "TYO-9" };
    const transports: DayTransport[] = [
      { id: "tr-1", trip_id: "t-1", mode: "train", title: "Shinkansen Nozomi", carrier: "JR Central", reference_number: "Nozomi 23", booking_ref: "PNR-77", departure_location: "Tokyo Station", departure_lat: 35.68, departure_lng: 139.77, arrival_location: "Kyoto Station", arrival_lat: 34.99, arrival_lng: 135.76, departure_date: "2099-10-12", departure_time: "08:30", arrival_date: "2099-10-12", arrival_time: "10:45", notes: null, day_role: "same_day", created_at: ts, updated_at: ts },
      { id: "tr-2", trip_id: "t-1", mode: "bus", title: "Airport Limousine", carrier: null, reference_number: null, booking_ref: null, departure_location: "KIX", departure_lat: null, departure_lng: null, arrival_location: "Kyoto", arrival_lat: null, arrival_lng: null, departure_date: "2099-10-12", departure_time: "12:00", arrival_date: "2099-10-13", arrival_time: "13:30", notes: null, day_role: "departure", created_at: ts, updated_at: ts },
    ];
    const dayUngeocoded: DayWithStops = {
      ...days[0], stops: [stopA], staying_accommodations: [{ ...stayGeo, lat: null, lng: null, is_check_in: false }],
      check_out_accommodations: [stayOut], transports,
    };
    const dayGeocoded: DayWithStops = {
      ...days[0], stops: [stopA], staying_accommodations: [{ ...stayGeo, is_check_in: true }],
      check_out_accommodations: [stayOut], transports,
    };
    const anchoredRoute: DayRouteResponse = {
      day_id: "d-1", date: "2099-10-12", default_travel_mode: "walk", total_distance_meters: 1900, total_duration_seconds: 1320,
      legs: [
        { kind: "hotel_start", from_stop_id: "acc-1", to_stop_id: "s-1", mode: "walk", provider: "valhalla", is_estimate: false, distance_meters: 950, duration_seconds: 660, geometry_geojson: { type: "LineString", coordinates: [[135.759, 34.991], [135.7649, 35.005]] }, external_maps_url: "https://maps.google.com" },
        { kind: "hotel_end", from_stop_id: "s-1", to_stop_id: "acc-1", mode: "walk", provider: "valhalla", is_estimate: false, distance_meters: 950, duration_seconds: 660, geometry_geojson: { type: "LineString", coordinates: [[135.7649, 35.005], [135.759, 34.991]] }, external_maps_url: "https://maps.google.com" },
      ],
    };

    const onToggle = vi.fn();
    const onFocusStay = vi.fn();
    const onFocusTransport = vi.fn();
    const { rerender } = render(
      <DayPlannerPanel days={[dayUngeocoded]} activeDayId="d-1" includeHotelAnchors onToggleHotelAnchors={onToggle}
        onFocusStay={onFocusStay} onFocusTransport={onFocusTransport}
        onSelectDay={vi.fn()} onUpdateDay={vi.fn()} onUpdateStop={vi.fn()} onRemoveStop={vi.fn()} onReorderStops={vi.fn()} />,
    );

    expect(screen.getByText("Staying")).toBeInTheDocument();
    expect(screen.getByText("Check-out")).toBeInTheDocument();
    const disabledToggle = screen.getByRole("checkbox", { name: /anchor route to stay/i });
    expect(disabledToggle).toBeDisabled();
    expect(disabledToggle).not.toBeChecked();
    expect(screen.getByText(/add coordinates to your staying accommodation/i)).toBeInTheDocument();

    expect(screen.getByText("Same day")).toBeInTheDocument();
    expect(screen.getByText("Departure")).toBeInTheDocument();
    expect(screen.getByText("Shinkansen Nozomi")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /copy booking reference for shinkansen nozomi/i }));
    expect(writeText).toHaveBeenCalledWith("PNR-77");
    await user.click(screen.getByRole("button", { name: /focus shinkansen nozomi on map/i }));
    expect(onFocusTransport).toHaveBeenCalledWith(transports[0]);

    rerender(
      <DayPlannerPanel days={[dayGeocoded]} activeDayId="d-1" dayRoute={anchoredRoute} includeHotelAnchors onToggleHotelAnchors={onToggle}
        onFocusStay={onFocusStay} onFocusTransport={onFocusTransport}
        onSelectDay={vi.fn()} onUpdateDay={vi.fn()} onUpdateStop={vi.fn()} onRemoveStop={vi.fn()} onReorderStops={vi.fn()} />,
    );
    expect(screen.getByText("Check-in")).toBeInTheDocument();
    const enabledToggle = screen.getByRole("checkbox", { name: /anchor route to stay/i });
    expect(enabledToggle).toBeEnabled();
    expect(enabledToggle).toBeChecked();
    await user.click(enabledToggle);
    expect(onToggle).toHaveBeenCalledWith(false);
    await user.click(screen.getByRole("button", { name: /focus hotel kanra kyoto on map/i }));
    expect(onFocusStay).toHaveBeenCalled();

    expect(screen.getByText(/hotel kanra kyoto → nishiki market/i)).toBeInTheDocument();
    expect(screen.getByText(/nishiki market → hotel kanra kyoto/i)).toBeInTheDocument();
    expect(screen.getByText(/22 min · 1\.9 km/i)).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});
