import { describe, expect, it } from "vitest";
import type { TripSummary } from "../api/trips";
import { classifyTripStatus, formatTripDateRange, getLocalTodayIso, groupTripsByStatus } from "./trips";

const makeTrip = (overrides: Partial<TripSummary> = {}): TripSummary => ({
  id: "trip-1",
  title: "Sample Trip",
  description: null,
  start_date: null,
  end_date: null,
  center_lat: null,
  center_lng: null,
  default_zoom: 12,
  status: "draft",
  day_count: 0,
  place_count: 0,
  accommodation_count: 0,
  transport_count: 0,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  ...overrides,
});

describe("trip helpers", () => {
  it("formats local calendar date as YYYY-MM-DD", () => {
    expect(getLocalTodayIso(new Date(2026, 5, 5, 23, 59, 0))).toBe("2026-06-05");
  });

  it("classifies future, in-progress, boundary today, past, and draft trips", () => {
    const today = "2026-06-10";
    expect(classifyTripStatus(makeTrip({ start_date: "2026-06-15", end_date: "2026-06-20" }), today)).toBe("upcoming");
    expect(classifyTripStatus(makeTrip({ start_date: "2026-06-05", end_date: "2026-06-12" }), today)).toBe("upcoming");
    expect(classifyTripStatus(makeTrip({ start_date: "2026-06-05", end_date: "2026-06-10" }), today)).toBe("upcoming");
    expect(classifyTripStatus(makeTrip({ start_date: "2026-06-01", end_date: "2026-06-09" }), today)).toBe("past");
    expect(classifyTripStatus(makeTrip({ start_date: null, end_date: null }), today)).toBe("draft");
  });

  it("groups and sorts trips accurately without mutating input", () => {
    const trips: TripSummary[] = [
      makeTrip({ id: "u-late", start_date: "2026-09-01", end_date: "2026-09-05" }),
      makeTrip({ id: "u-soon", start_date: "2026-06-12", end_date: "2026-06-18" }),
      makeTrip({ id: "d-old", updated_at: "2026-01-01T10:00:00Z" }),
      makeTrip({ id: "d-new", updated_at: "2026-05-01T10:00:00Z" }),
      makeTrip({ id: "p-older", start_date: "2025-04-01", end_date: "2025-04-05" }),
      makeTrip({ id: "p-recent", start_date: "2026-05-01", end_date: "2026-05-10" }),
    ];
    const snapshot = [...trips];
    const grouped = groupTripsByStatus(trips, "2026-06-10");

    expect(trips).toEqual(snapshot);
    expect(grouped.upcoming.map((t) => t.id)).toEqual(["u-soon", "u-late"]);
    expect(grouped.draft.map((t) => t.id)).toEqual(["d-new", "d-old"]);
    expect(grouped.past.map((t) => t.id)).toEqual(["p-recent", "p-older"]);
    expect(groupTripsByStatus([], "2026-06-10")).toEqual({ upcoming: [], draft: [], past: [] });
  });

  it("formats draft, single-day, same-year, and cross-year ranges without TZ shift", () => {
    expect(formatTripDateRange(null, null)).toBe("Draft (no dates)");
    expect(formatTripDateRange("2026-10-12", "2026-10-12")).toBe("Oct 12, 2026");
    expect(formatTripDateRange("2026-10-12", "2026-10-18")).toBe("Oct 12 – Oct 18, 2026");
    expect(formatTripDateRange("2026-12-28", "2027-01-04")).toBe("Dec 28, 2026 – Jan 4, 2027");
  });
});
