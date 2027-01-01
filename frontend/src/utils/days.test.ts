import { describe, expect, it } from "vitest";
import type { DayStop, DayWithStops } from "../api/days";
import type { Place } from "../api/places";
import { addStopToDay, addStopToPlaces, formatDayTabDate, mapOptimizeStops, removeStopFromDay, removeStopFromPlaces, reorderStopList, validateDayMetaForm, validateStopEditForm } from "./days";

const ts = "2026-05-01T00:00:00Z";
const makeStop = (id: string, position: number): DayStop => ({
  id, day_id: "d-1", place_id: `p-${id}`, position, start_time: null, duration_min: null, travel_mode_to_next: null, notes: null, created_at: ts, updated_at: ts,
  place: { id: `p-${id}`, trip_id: "t-1", name: `Place ${id}`, category: "food", priority: "idea", status: "shortlist", lat: 35, lng: 135, address: null, neighborhood: null, url: null, estimated_duration_min: 45, tags: [], notes: null, created_at: ts, updated_at: ts },
});
const sampleDay: DayWithStops = {
  id: "d-1", trip_id: "t-1", date: "2099-10-12", day_number: 1, title: null, default_travel_mode: "walk", notes: null,
  stops: [makeStop("s1", 0), makeStop("s2", 1), makeStop("s3", 2)],
  staying_accommodations: [], check_out_accommodations: [], transports: [], created_at: ts, updated_at: ts,
};

describe("days utils", () => {
  it("reorderStopList moves items and re-indexes positions, returning null on no-op/missing", () => {
    expect(reorderStopList(sampleDay.stops, "s1", "s3")?.map((s) => [s.id, s.position])).toEqual([["s2", 0], ["s3", 1], ["s1", 2]]);
    expect(reorderStopList(sampleDay.stops, "s3", "s1")?.map((s) => [s.id, s.position])).toEqual([["s3", 0], ["s1", 1], ["s2", 2]]);
    expect(reorderStopList(sampleDay.stops, "s1", "s1")).toBeNull();
    expect(reorderStopList(sampleDay.stops, "s1", "missing")).toBeNull();
  });

  it("removeStopFromDay compacts positions and removeStopFromPlaces unlinks scheduled_days", () => {
    expect(removeStopFromDay(sampleDay, "s2").stops.map((s) => [s.id, s.position])).toEqual([["s1", 0], ["s3", 1]]);
    const places: Place[] = [{ ...sampleDay.stops[0].place, scheduled_days: [{ day_id: "d-1", date: "2099-10-12", day_number: 1, stop_id: "s1" }, { day_id: "d-2", date: "2099-10-13", day_number: 2, stop_id: "s9" }] }];
    expect(removeStopFromPlaces(places, "s1")[0].scheduled_days).toEqual([{ day_id: "d-2", date: "2099-10-13", day_number: 2, stop_id: "s9" }]);
  });

  it("addStopToDay and addStopToPlaces append cleanly without duplicating existing stop IDs", () => {
    const newStop = makeStop("s4", 3);
    const updatedDay = addStopToDay(sampleDay, newStop);
    expect(updatedDay.stops.map((s) => s.id)).toEqual(["s1", "s2", "s3", "s4"]);
    expect(addStopToDay(updatedDay, newStop).stops).toHaveLength(4);

    const places: Place[] = [{ ...newStop.place, scheduled_days: [] }];
    const withStop = addStopToPlaces(places, sampleDay, newStop);
    expect(withStop[0].scheduled_days).toEqual([{ day_id: "d-1", date: "2099-10-12", day_number: 1, stop_id: "s4" }]);
    expect(addStopToPlaces(withStop, sampleDay, newStop)[0].scheduled_days).toHaveLength(1);
  });

  it("formatDayTabDate formats ISO dates in UTC without timezone drift", () => {
    expect(formatDayTabDate("2099-10-12")).toBe("Mon, Oct 12");
    expect(formatDayTabDate("bad-date")).toBe("bad-date");
  });

  it("validateStopEditForm and validateDayMetaForm enforce backend bounds and null clears", () => {
    expect(validateStopEditForm({ startTime: "", durationMin: "", travelModeToNext: "", notes: "   " })).toEqual({
      errors: {}, payload: { start_time: null, duration_min: null, travel_mode_to_next: null, notes: null },
    });
    expect(validateStopEditForm({ startTime: " 09:45 ", durationMin: "90", travelModeToNext: "transit", notes: " Book ahead " })).toEqual({
      errors: {}, payload: { start_time: "09:45", duration_min: 90, travel_mode_to_next: "transit", notes: "Book ahead" },
    });
    const bad = validateStopEditForm({ startTime: "24:00", durationMin: "0", travelModeToNext: "", notes: "x".repeat(2001) });
    expect(bad.payload).toBeNull();
    expect(bad.errors.startTime && bad.errors.durationMin && bad.errors.notes).toBeTruthy();

    expect(validateDayMetaForm({ title: "  ", notes: "  " })).toEqual({ errors: {}, payload: { title: null, notes: null } });
    expect(validateDayMetaForm({ title: "x".repeat(201), notes: "x".repeat(2001) }).payload).toBeNull();
  });

  it("mapOptimizeStops resolves stop names from primary and fallback stops", () => {
    const s1 = makeStop("s1", 0);
    const s2Updated = { ...makeStop("s2", 1), start_time: "14:00", place: { ...makeStop("s2", 1).place, name: "Updated Two" } };
    const mapped = mapOptimizeStops(["s2", "s1", "s-missing"], [s2Updated], [s1]);
    expect(mapped).toEqual([
      { stopId: "s2", name: "Updated Two", startTime: "14:00", originalPosition: 1 },
      { stopId: "s1", name: "Place s1", startTime: null, originalPosition: 0 },
      { stopId: "s-missing", name: "Stop s-missing", startTime: null, originalPosition: null },
    ]);
  });
});
