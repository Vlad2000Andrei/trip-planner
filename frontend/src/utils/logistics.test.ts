import { describe, expect, it } from "vitest";
import type { Accommodation } from "../api/logistics";
import { accommodationToFormValues, calculateStayNights, formatStayDateRange, formatStayTimes, hasStayCoords, sortAccommodationsChronologically, validateAccommodationForm, type AccommodationFormValues } from "./logistics";

const mkStay = (overrides: Partial<Accommodation> = {}): Accommodation => ({
  id: "a-1", trip_id: "t-1", name: "Hotel Kanra", address: "Nakagyo-ku, Kyoto", lat: 34.991, lng: 135.759,
  check_in_date: "2099-10-12", check_in_time: "15:00", check_out_date: "2099-10-15", check_out_time: "11:00",
  booking_ref: "KAN-123", url: "https://hotelkanra.jp", notes: "Late check-in",
  created_at: "2026-05-01T00:00:00Z", updated_at: "2026-05-01T00:00:00Z", ...overrides,
});

describe("logistics utils", () => {
  it("sorts accommodations chronologically without mutating input", () => {
    const input = [
      mkStay({ id: "3", name: "Zed", check_in_date: "2099-10-15", check_out_date: "2099-10-18" }),
      mkStay({ id: "2", name: "Beta", check_in_date: "2099-10-12", check_out_date: "2099-10-16" }),
      mkStay({ id: "1", name: "Alpha", check_in_date: "2099-10-12", check_out_date: "2099-10-14" }),
    ];
    expect(sortAccommodationsChronologically(input).map((s) => s.id)).toEqual(["1", "2", "3"]);
    expect(input[0].id).toBe("3");
  });

  it("formats stay nights, date ranges, check-in/out times, and coord checks", () => {
    expect([calculateStayNights("2099-10-12", "2099-10-15"), calculateStayNights("2099-10-12", "2099-10-13"), calculateStayNights("2099-10-12", "2099-10-12"), calculateStayNights("2099-10-15", "2099-10-12"), calculateStayNights("2099-02-30", "2099-03-01")]).toEqual([3, 1, 0, null, null]);
    expect(formatStayDateRange("2099-10-12", "2099-10-15")).toBe("Oct 12 – Oct 15, 2099 · 3 nights");
    expect(formatStayDateRange("2099-10-12", "2099-10-13")).toBe("Oct 12 – Oct 13, 2099 · 1 night");
    expect(formatStayDateRange("2099-10-12", "2099-10-12")).toBe("Oct 12, 2099 · Day use");
    expect([formatStayTimes("15:00", "11:00"), formatStayTimes("15:00", null), formatStayTimes(null, "11:00"), formatStayTimes(null, null)]).toEqual(["Check-in 15:00 · Check-out 11:00", "Check-in 15:00", "Check-out 11:00", null]);
    expect([hasStayCoords({ lat: 0, lng: 0 }), hasStayCoords({ lat: null, lng: null }), hasStayCoords({ lat: 35, lng: null }), hasStayCoords({ lat: Number.NaN, lng: 135 })]).toEqual([true, false, false, false]);
  });

  it("validates valid geocoded and ungeocoded accommodation forms", () => {
    const valid = validateAccommodationForm({ ...accommodationToFormValues(mkStay()), name: "  Ace Hotel Kyoto  ", address: "  ", bookingRef: "  ACE-99  ", notes: "" });
    expect(valid).toEqual({
      errors: {},
      payload: { name: "Ace Hotel Kyoto", address: null, lat: 34.991, lng: 135.759, check_in_date: "2099-10-12", check_in_time: "15:00", check_out_date: "2099-10-15", check_out_time: "11:00", booking_ref: "ACE-99", url: "https://hotelkanra.jp", notes: null },
    });
    const ungeocoded = validateAccommodationForm({ ...accommodationToFormValues(null), name: "Ryokan Draft", checkInDate: "2099-10-12", checkOutDate: "2099-10-12" });
    expect(ungeocoded.errors).toEqual({});
    expect([ungeocoded.payload?.lat, ungeocoded.payload?.lng]).toEqual([null, null]);
  });

  it.each<[Partial<AccommodationFormValues>, keyof AccommodationFormValues]>([
    [{ name: "   " }, "name"], [{ name: "x".repeat(201) }, "name"], [{ checkInDate: "" }, "checkInDate"], [{ checkInDate: "2099-02-30" }, "checkInDate"],
    [{ checkOutDate: "2099-10-11" }, "checkOutDate"], [{ checkInTime: "24:00" }, "checkInTime"], [{ checkOutTime: "9:00" }, "checkOutTime"],
    [{ lat: "35.0", lng: "" }, "lng"], [{ lat: "", lng: "135.7" }, "lat"], [{ lat: "91", lng: "135.7" }, "lat"], [{ lat: "35.0", lng: "-181" }, "lng"],
    [{ url: "javascript:alert(1)" }, "url"], [{ url: "https://user:pass@example.com" }, "url"], [{ url: `https://a.com/${"x".repeat(2048)}` }, "url"],
    [{ address: "x".repeat(501) }, "address"], [{ bookingRef: "x".repeat(101) }, "bookingRef"], [{ notes: "x".repeat(2001) }, "notes"],
  ])("rejects invalid form patch %o on field %s", (patch, field) => {
    const res = validateAccommodationForm({ ...accommodationToFormValues(mkStay()), ...patch });
    expect(res.payload).toBeNull();
    expect(res.errors[field]).toBeTruthy();
  });
});
