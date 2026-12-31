import { describe, expect, it } from "vitest";
import { ApiError } from "../api/client";
import type { TripSummary } from "../api/trips";
import { extractDayHasStopsConflict, tripToFormValues, validateTripForm, type TripFormValues } from "./tripForm";

const base = (over: Partial<TripFormValues> = {}): TripFormValues => ({
  title: "Kyoto Autumn",
  description: "",
  startDate: "",
  endDate: "",
  centerLat: "",
  centerLng: "",
  defaultZoom: "12",
  ...over,
});

describe("tripForm helpers", () => {
  it("hydrates form values for create and edit modes (including 0 coords)", () => {
    expect(tripToFormValues()).toEqual({ title: "", description: "", startDate: "", endDate: "", centerLat: "", centerLng: "", defaultZoom: "12" });
    const trip = { id: "t-1", title: "Lisbon", description: null, start_date: "2026-09-01", end_date: "2026-09-05", center_lat: 0, center_lng: 0, default_zoom: 13 } as TripSummary;
    expect(tripToFormValues(trip)).toEqual({ title: "Lisbon", description: "", startDate: "2026-09-01", endDate: "2026-09-05", centerLat: "0", centerLng: "0", defaultZoom: "13" });
  });

  it("validates title trimming and 200-char Unicode limit", () => {
    expect(validateTripForm(base({ title: "   " })).errors.title).toMatch(/required/i);
    expect(validateTripForm(base({ title: "😀".repeat(201) })).errors.title).toMatch(/200/);
    const ok = validateTripForm(base({ title: `  ${"😀".repeat(200)}  `, description: "  " }));
    expect(ok.errors).toEqual({});
    expect(ok.payload).toEqual({ title: "😀".repeat(200), description: null, start_date: null, end_date: null, center_lat: null, center_lng: null, default_zoom: 12 });
  });

  it("validates paired dates, calendar validity, order, and 365-day span", () => {
    expect(validateTripForm(base({ startDate: "2026-10-01" })).errors.endDate).toBeDefined();
    expect(validateTripForm(base({ endDate: "2026-10-01" })).errors.startDate).toBeDefined();
    expect(validateTripForm(base({ startDate: "2026-02-30", endDate: "2026-03-01" })).errors.startDate).toBeDefined();
    expect(validateTripForm(base({ startDate: "2026-10-10", endDate: "2026-10-05" })).errors.endDate).toBeDefined();
    expect(validateTripForm(base({ startDate: "2026-01-01", endDate: "2027-01-01" })).errors.endDate).toMatch(/365/);
    const maxOk = validateTripForm(base({ startDate: "2026-01-01", endDate: "2026-12-31" }));
    expect(maxOk.errors).toEqual({});
    expect(maxOk.payload).toMatchObject({ start_date: "2026-01-01", end_date: "2026-12-31" });
  });

  it("validates coordinate pairing, whitespace-only vs zero, WGS-84 bounds, and zoom", () => {
    expect(validateTripForm(base({ centerLat: "   ", centerLng: "  ", defaultZoom: "  " })).payload).toMatchObject({ center_lat: null, center_lng: null, default_zoom: 12 });
    expect(validateTripForm(base({ centerLat: "0", centerLng: "0", defaultZoom: "1" })).payload).toMatchObject({ center_lat: 0, center_lng: 0, default_zoom: 1 });
    expect(validateTripForm(base({ centerLat: "35.0" })).errors.centerLng).toBeDefined();
    expect(validateTripForm(base({ centerLat: "abc" })).errors).toMatchObject({ centerLat: expect.any(String), centerLng: expect.any(String) });
    expect(validateTripForm(base({ centerLng: "135.0" })).errors.centerLat).toBeDefined();
    expect(validateTripForm(base({ centerLat: "90.1", centerLng: "0" })).errors.centerLat).toBeDefined();
    expect(validateTripForm(base({ centerLat: "0", centerLng: "-180.1" })).errors.centerLng).toBeDefined();
    expect(validateTripForm(base({ defaultZoom: "20.5" })).errors.defaultZoom).toBeDefined();
    expect(validateTripForm(base({ defaultZoom: "0.5" })).errors.defaultZoom).toBeDefined();
  });

  it("extracts DAY_HAS_STOPS conflicts and returns null for malformed or empty details", () => {
    const validErr = new ApiError(409, "DAY_HAS_STOPS", "Conflict", { affected_days: [{ day_id: "d-1", date: "2026-10-18", stop_count: 2 }] });
    expect(extractDayHasStopsConflict(validErr)).toEqual([{ day_id: "d-1", date: "2026-10-18", stop_count: 2 }]);
    expect(extractDayHasStopsConflict(new ApiError(409, "DAY_HAS_STOPS", "Empty", { affected_days: [] }))).toBeNull();
    expect(extractDayHasStopsConflict(new ApiError(409, "DAY_HAS_STOPS", "Bad", { affected_days: [{ date: "2026-10-18" }] }))).toBeNull();
    expect(extractDayHasStopsConflict(new ApiError(400, "VALIDATION_ERROR", "Bad"))).toBeNull();
  });
});
