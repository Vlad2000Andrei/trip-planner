import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { DayRouteResponse, DayWithStops } from "../api/days";
import { MobileTodayView } from "./MobileTodayView";

const ts = "2026-05-01T00:00:00Z";
const days: DayWithStops[] = [
  {
    id: "d-1", trip_id: "t-1", date: "2099-10-12", day_number: 1, title: "Arrival", default_travel_mode: "walk", notes: null,
    stops: [], staying_accommodations: [], check_out_accommodations: [], transports: [], created_at: ts, updated_at: ts,
  },
  {
    id: "d-2", trip_id: "t-1", date: "2099-10-13", day_number: 2, title: "Higashiyama", default_travel_mode: "walk", notes: "Early start",
    staying_accommodations: [{
      id: "acc-1", trip_id: "t-1", name: "Hotel Kanra Kyoto", address: "190 Kitamachi", lat: 34.9912, lng: 135.7591,
      check_in_date: "2099-10-12", check_in_time: "15:00", check_out_date: "2099-10-15", check_out_time: "11:00",
      booking_ref: "KNR-998", url: null, notes: null, is_check_in: false, created_at: ts, updated_at: ts,
    }],
    check_out_accommodations: [],
    transports: [{
      id: "tr-1", trip_id: "t-1", mode: "train", title: "Nozomi 21", carrier: "JR Central", reference_number: "N21",
      booking_ref: "SHINK-42", departure_location: "Tokyo", departure_lat: 35.6812, departure_lng: 139.7671,
      arrival_location: "Kyoto", arrival_lat: 34.9858, arrival_lng: 135.7588, departure_date: "2099-10-13",
      departure_time: "08:30", arrival_date: "2099-10-13", arrival_time: "10:45", notes: null, day_role: "same_day", created_at: ts, updated_at: ts,
    }],
    stops: [
      {
        id: "s-1", day_id: "d-2", place_id: "p-1", position: 0, start_time: "11:00", duration_min: 60, travel_mode_to_next: "transit", notes: "Go early",
        place: { id: "p-1", trip_id: "t-1", name: "清水寺 Kiyomizu-dera", category: "activity", priority: "must_do", status: "shortlist", lat: 34.9949, lng: 135.785, address: "1-294 Kiyomizu", neighborhood: "Higashiyama", url: null, estimated_duration_min: 60, tags: [], notes: null, created_at: ts, updated_at: ts },
        created_at: ts, updated_at: ts,
      },
      {
        id: "s-2", day_id: "d-2", place_id: "p-2", position: 1, start_time: null, duration_min: 45, travel_mode_to_next: null, notes: null,
        place: { id: "p-2", trip_id: "t-1", name: "Nishiki Market", category: "food", priority: "idea", status: "shortlist", lat: 35.005, lng: 135.7649, address: null, neighborhood: "Nakagyo", url: null, estimated_duration_min: 45, tags: [], notes: null, created_at: ts, updated_at: ts },
        created_at: ts, updated_at: ts,
      },
    ],
    created_at: ts, updated_at: ts,
  },
];

const sampleRoute: DayRouteResponse = {
  day_id: "d-2", date: "2099-10-13", default_travel_mode: "walk", total_distance_meters: 2400, total_duration_seconds: 900,
  legs: [{
    kind: "stop", from_stop_id: "s-1", to_stop_id: "s-2", mode: "transit", provider: "valhalla", is_estimate: true,
    distance_meters: 2400, duration_seconds: 900, external_maps_url: "https://www.google.com/maps/dir/?api=1",
    geometry_geojson: { type: "LineString", coordinates: [[135.785, 34.9949], [135.7649, 35.005]] },
  }],
};

describe("MobileTodayView", () => {
  it("defaults to matching todayIso day, renders stays/transports/stops with Maps deep-links & >=44px copy buttons", async () => {
    const user = userEvent.setup();
    const onSelectDay = vi.fn();
    render(<MobileTodayView days={days} activeDayId={null} dayRoute={sampleRoute} todayIso="2099-10-13" onSelectDay={onSelectDay} />);

    expect(screen.getByRole("tab", { name: /day 2/i })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Hotel Kanra Kyoto")).toBeInTheDocument();
    expect(screen.getByText("Nozomi 21")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /copy booking reference for hotel kanra kyoto/i }).className).toContain("min-h-[44px]");
    expect(screen.getByRole("button", { name: /copy booking reference for nozomi 21/i }).className).toContain("min-h-[44px]");

    const googleLinks = screen.getAllByRole("link", { name: /google maps/i });
    const appleLinks = screen.getAllByRole("link", { name: /apple maps/i });
    expect(googleLinks[1]).toHaveAttribute("target", "_blank");
    expect(googleLinks[1]).toHaveAttribute("rel", "noopener noreferrer");
    expect(googleLinks[1]!.getAttribute("href")).toContain("travelmode=walking");
    expect(googleLinks[2]!.getAttribute("href")).toContain("travelmode=transit");
    expect(appleLinks[2]!.getAttribute("href")).toContain("dirflg=r");
    expect(screen.getByText(/transit · 15 min · 2\.4 km/i)).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /day 1/i }));
    expect(onSelectDay).toHaveBeenCalledWith("d-1");
  });

  it("ignores stale dayRoute belonging to a different day", () => {
    const dayWithStops = { ...days[1]!, id: "d-1", day_number: 1 };
    render(<MobileTodayView days={[dayWithStops]} activeDayId="d-1" dayRoute={sampleRoute} onSelectDay={vi.fn()} />);
    expect(screen.getByText("清水寺 Kiyomizu-dera")).toBeInTheDocument();
    expect(screen.queryByText(/transit · 15 min/i)).not.toBeInTheDocument();
  });

  it("falls back to Day 1 when todayIso is outside trip range and distinguishes empty day vs draft trip", async () => {
    const user = userEvent.setup();
    const onOpenTab = vi.fn();
    const { rerender } = render(<MobileTodayView days={days} activeDayId={null} todayIso="2025-01-01" onSelectDay={vi.fn()} onOpenTab={onOpenTab} />);
    expect(screen.getByRole("tab", { name: /day 1/i })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText(/no stops scheduled for day 1 yet/i)).toBeInTheDocument();

    rerender(<MobileTodayView days={[]} activeDayId={null} todayIso="2025-01-01" onSelectDay={vi.fn()} onOpenTab={onOpenTab} />);
    expect(screen.getByText(/no trip dates set yet/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /browse shortlists/i }));
    await user.click(screen.getByRole("button", { name: /view bookings/i }));
    expect(onOpenTab).toHaveBeenNthCalledWith(1, "shortlists");
    expect(onOpenTab).toHaveBeenNthCalledWith(2, "bookings");
  });
});
