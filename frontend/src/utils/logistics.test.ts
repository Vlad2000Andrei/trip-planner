import { describe, expect, it } from "vitest";
import type { Accommodation, Transport } from "../api/logistics";
import {
  accommodationToFormValues,
  calculateStayNights,
  formatStayDateRange,
  formatStayTimes,
  formatTransportCarrierRef,
  formatTransportRoute,
  formatTransportSchedule,
  getTransportFocusPoint,
  getTransportHubTargets,
  getTransportModeMeta,
  hasAnyTransportCoords,
  hasStayCoords,
  sortAccommodationsChronologically,
  sortTransportsChronologically,
  transportToFormValues,
  validateAccommodationForm,
  validateTransportForm,
  type AccommodationFormValues,
  type TransportFormValues,
} from "./logistics";

const mkStay = (overrides: Partial<Accommodation> = {}): Accommodation => ({
  id: "a-1", trip_id: "t-1", name: "Hotel Kanra", address: "Nakagyo-ku, Kyoto", lat: 34.991, lng: 135.759,
  check_in_date: "2099-10-12", check_in_time: "15:00", check_out_date: "2099-10-15", check_out_time: "11:00",
  booking_ref: "KAN-123", url: "https://hotelkanra.jp", notes: "Late check-in",
  created_at: "2026-05-01T00:00:00Z", updated_at: "2026-05-01T00:00:00Z", ...overrides,
});

const mkTransport = (overrides: Partial<Transport> = {}): Transport => ({
  id: "tr-1", trip_id: "t-1", mode: "train", title: "Tokyo → Kyoto Shinkansen", carrier: "JR Central",
  reference_number: "Nozomi 23", booking_ref: "PNR-77", departure_location: "Tokyo Station",
  departure_lat: 35.6812, departure_lng: 139.7671, arrival_location: "Kyoto Station",
  arrival_lat: 34.9858, arrival_lng: 135.7588, departure_date: "2099-10-12", departure_time: "09:00",
  arrival_date: "2099-10-12", arrival_time: "11:15", notes: "Car 7",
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

  it("sorts transports chronologically and formats mode, route, carrier, schedule, and focus point", () => {
    const input = [
      mkTransport({ id: "3", title: "Taxi", departure_date: "2099-10-13", departure_time: "08:00" }),
      mkTransport({ id: "2", title: "Afternoon Bus", departure_date: "2099-10-12", departure_time: "14:00" }),
      mkTransport({ id: "1", title: "Untimed Ferry", departure_date: "2099-10-12", departure_time: null }),
    ];
    expect(sortTransportsChronologically(input).map((t) => t.id)).toEqual(["1", "2", "3"]);
    expect(getTransportModeMeta("ferry").label).toBe("Ferry");
    expect(formatTransportCarrierRef(mkTransport())).toBe("JR Central · Nozomi 23");
    expect(formatTransportCarrierRef(mkTransport({ carrier: null, reference_number: null }))).toBeNull();
    expect(formatTransportRoute(mkTransport())).toBe("Tokyo Station → Kyoto Station");
    expect(formatTransportRoute(mkTransport({ arrival_location: null }))).toBe("From Tokyo Station");
    expect(formatTransportRoute(mkTransport({ departure_location: null, arrival_location: null }))).toBeNull();
    expect(formatTransportSchedule(mkTransport())).toBe("Oct 12, 2099 · 09:00 → 11:15");
    expect(formatTransportSchedule(mkTransport({ departure_date: "2099-10-12", departure_time: "23:30", arrival_date: "2099-10-13", arrival_time: "06:15" }))).toBe("Oct 12, 2099 23:30 → Oct 13, 2099 06:15");
    expect(formatTransportSchedule(mkTransport({ arrival_date: null, departure_time: null, arrival_time: null }))).toBe("Oct 12, 2099");
    expect(getTransportFocusPoint(mkTransport({ departure_lat: 0, departure_lng: 0 }))).toEqual({ lat: 0, lng: 0 });
    expect(getTransportFocusPoint(mkTransport({ departure_lat: null, departure_lng: null }))).toEqual({ lat: 34.9858, lng: 135.7588 });
    expect(hasAnyTransportCoords(mkTransport({ departure_lat: null, departure_lng: null, arrival_lat: null, arrival_lng: null }))).toBe(false);
  });

  it("extracts geocoded transport hub MapsTargets including (0, 0) and omits ungeocoded hubs", () => {
    expect(getTransportHubTargets(mkTransport())).toEqual([
      { kind: "departure", roleLabel: "Departure", hubLabel: "Tokyo Station", target: { name: "Tokyo Station", lat: 35.6812, lng: 139.7671 } },
      { kind: "arrival", roleLabel: "Arrival", hubLabel: "Kyoto Station", target: { name: "Kyoto Station", lat: 34.9858, lng: 135.7588 } },
    ]);
    expect(getTransportHubTargets(mkTransport({ departure_lat: 0, departure_lng: 0, departure_location: "  ", arrival_lat: null, arrival_lng: null }))).toEqual([
      { kind: "departure", roleLabel: "Departure", hubLabel: "Departure", target: { name: "Tokyo → Kyoto Shinkansen", lat: 0, lng: 0 } },
    ]);
    expect(getTransportHubTargets(mkTransport({ departure_lat: null, departure_lng: null, arrival_location: null }))).toEqual([
      { kind: "arrival", roleLabel: "Arrival", hubLabel: "Arrival", target: { name: "Tokyo → Kyoto Shinkansen", lat: 34.9858, lng: 135.7588 } },
    ]);
    expect(getTransportHubTargets(mkTransport({ departure_lat: null, departure_lng: null, arrival_lat: null, arrival_lng: null }))).toEqual([]);
  });

  it("validates valid geocoded, single-hub, overnight, and ungeocoded transport forms", () => {
    const valid = validateTransportForm({ ...transportToFormValues(mkTransport()), title: "  Nozomi 23  ", notes: "  " });
    expect(valid.errors).toEqual({});
    expect(valid.payload).toMatchObject({ mode: "train", title: "Nozomi 23", departure_lat: 35.6812, arrival_lat: 34.9858, notes: null });

    const overnight = validateTransportForm({
      ...transportToFormValues(null), mode: "flight", title: "Red-eye", departureDate: "2099-10-12",
      departureTime: "23:30", arrivalDate: "", arrivalTime: "06:15",
    });
    expect(overnight.errors).toEqual({});
    expect(overnight.payload).toMatchObject({ arrival_date: null, departure_lat: null, arrival_lat: null });
  });

  it.each<[Partial<TransportFormValues>, keyof TransportFormValues]>([
    [{ title: "   " }, "title"], [{ title: "x".repeat(201) }, "title"], [{ mode: "rocket" as never }, "mode"],
    [{ departureDate: "" }, "departureDate"], [{ departureDate: "2099-02-30" }, "departureDate"],
    [{ arrivalDate: "2099-02-30" }, "arrivalDate"], [{ arrivalDate: "2099-10-11" }, "arrivalDate"],
    [{ departureTime: "24:00" }, "departureTime"], [{ arrivalTime: "9:00" }, "arrivalTime"], [{ arrivalTime: "08:59" }, "arrivalTime"],
    [{ departureLat: "35.0", departureLng: "" }, "departureLng"], [{ departureLat: "", departureLng: "139.0" }, "departureLat"],
    [{ departureLat: "91", departureLng: "139.0" }, "departureLat"], [{ arrivalLat: "35.0", arrivalLng: "" }, "arrivalLng"],
    [{ arrivalLat: "", arrivalLng: "135.7" }, "arrivalLat"], [{ arrivalLat: "35.0", arrivalLng: "-181" }, "arrivalLng"],
    [{ carrier: "x".repeat(201) }, "carrier"], [{ referenceNumber: "x".repeat(101) }, "referenceNumber"],
    [{ bookingRef: "x".repeat(101) }, "bookingRef"], [{ departureLocation: "x".repeat(501) }, "departureLocation"],
    [{ arrivalLocation: "x".repeat(501) }, "arrivalLocation"], [{ notes: "x".repeat(2001) }, "notes"],
  ])("rejects invalid transport patch %o on field %s", (patch, field) => {
    const res = validateTransportForm({ ...transportToFormValues(mkTransport()), ...patch });
    expect(res.payload).toBeNull();
    expect(res.errors[field]).toBeTruthy();
  });
});
