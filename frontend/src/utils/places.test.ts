import { describe, expect, it } from "vitest";
import type { Place } from "../api/places";
import { CATEGORY_META, DEFAULT_PLACE_FILTER, formatDuration, formatScheduledBadge, formatTagsInput, geoCategoryToPlaceCategory, isSafeHttpUrl, matchesPlaceFilter, parseTagsInput, placeToFormValues, rankShortlistPlaces, validatePlaceForm, type PlaceFormValues } from "./places";

const makePlace = (over: Partial<Place> = {}): Place => ({
  id: "p-1", trip_id: "t-1", name: "Kurasu Kyoto", category: "coffee", priority: "must_do", status: "shortlist",
  lat: 34.987, lng: 135.756, address: "552 Higashiaburanokojicho", neighborhood: "Shimogyo",
  url: "https://kurasu.kyoto", estimated_duration_min: 45, tags: ["espresso", "morning"], notes: "Try the matcha latte",
  scheduled_days: [], created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z", ...over,
});
const baseForm = (over: Partial<PlaceFormValues> = {}): PlaceFormValues => ({
  name: "Kurasu Kyoto", category: "coffee", priority: "idea", status: "shortlist", lat: "34.987", lng: "135.756",
  address: "", neighborhood: "", url: "", estimatedDurationMin: "", tagsText: "", notes: "", ...over,
});

describe("places helpers", () => {
  it("exposes category metadata, geo hint mapping, badges, and duration formatting", () => {
    expect(Object.keys(CATEGORY_META)).toEqual(["food", "coffee", "drinks", "activity", "other"]);
    expect(geoCategoryToPlaceCategory("coffee")).toBe("coffee");
    expect(geoCategoryToPlaceCategory("unknown")).toBeNull();
    expect(geoCategoryToPlaceCategory(null)).toBeNull();
    expect(formatScheduledBadge(makePlace())).toBe("Unscheduled");
    expect(formatScheduledBadge(makePlace({ scheduled_days: [{ day_id: "d-1", date: "2026-10-12", day_number: 1, stop_id: "s-1" }, { day_id: "d-3", date: "2026-10-14", day_number: 3, stop_id: "s-2" }] }))).toBe("Day 1, Day 3");
    expect(formatDuration(null)).toBeNull();
    expect(formatDuration(30)).toBe("30m");
    expect(formatDuration(60)).toBe("1h");
    expect(formatDuration(90)).toBe("1h 30m");
  });

  it("parses and deduplicates tags case-insensitively while preserving first-seen order", () => {
    expect(parseTagsInput("  Rainy-Day , , book-ahead , rainy-day , CASH-ONLY , Book-Ahead ")).toEqual(["Rainy-Day", "book-ahead", "CASH-ONLY"]);
    expect(formatTagsInput(["espresso", "morning"])).toBe("espresso, morning");
  });

  it("filters places across category, priority, status, unscheduledOnly, and keyword fields", () => {
    const scheduled = makePlace({
      id: "p-2", name: "Nishiki Market", category: "food", priority: "idea", status: "visited",
      neighborhood: "Nakagyo", address: "609 Nishidaimonjicho", tags: ["street-food"], notes: "Great skewers",
      scheduled_days: [{ day_id: "d-1", date: "2026-10-12", day_number: 1, stop_id: "s-1" }],
    });
    const unscheduled = makePlace();
    expect(matchesPlaceFilter(unscheduled, DEFAULT_PLACE_FILTER)).toBe(true);
    expect(matchesPlaceFilter(unscheduled, { ...DEFAULT_PLACE_FILTER, category: "food" })).toBe(false);
    expect(matchesPlaceFilter(unscheduled, { ...DEFAULT_PLACE_FILTER, priority: "must_do" })).toBe(true);
    expect(matchesPlaceFilter(scheduled, { ...DEFAULT_PLACE_FILTER, status: "visited" })).toBe(true);
    expect(matchesPlaceFilter(scheduled, { ...DEFAULT_PLACE_FILTER, unscheduledOnly: true })).toBe(false);
    expect(matchesPlaceFilter(unscheduled, { ...DEFAULT_PLACE_FILTER, unscheduledOnly: true })).toBe(true);
    for (const q of ["kurasu", "SHIMOGYO", "higashi", "MATCHA", "ESPRESSO"]) {
      expect(matchesPlaceFilter(unscheduled, { ...DEFAULT_PLACE_FILTER, q })).toBe(true);
    }
    expect(matchesPlaceFilter(unscheduled, { ...DEFAULT_PLACE_FILTER, q: "ramen" })).toBe(false);
  });

  it("hydrates form values for create, initialCoords, and edit (preserving 0 coords)", () => {
    expect(placeToFormValues()).toMatchObject({ name: "", category: "food", priority: "idea", status: "shortlist", lat: "", lng: "" });
    expect(placeToFormValues(null, { lat: 0, lng: 0 })).toMatchObject({ lat: "0", lng: "0" });
    expect(placeToFormValues(makePlace({ lat: 0, lng: 0 }))).toMatchObject({ name: "Kurasu Kyoto", lat: "0", lng: "0", estimatedDurationMin: "45", tagsText: "espresso, morning" });
  });

  it("validates name, WGS-84 coordinates, safe URLs, duration, and nullable fields", () => {
    expect(validatePlaceForm(baseForm({ name: "   " })).errors.name).toBeDefined();
    expect(validatePlaceForm(baseForm({ name: "😀".repeat(201) })).errors.name).toBeDefined();
    expect(validatePlaceForm(baseForm({ lat: "  ", lng: "" })).errors).toMatchObject({ lat: expect.any(String), lng: expect.any(String) });
    expect(validatePlaceForm(baseForm({ lat: "90.1", lng: "-180.1" })).errors).toMatchObject({ lat: expect.any(String), lng: expect.any(String) });
    for (const badUrl of ["example.com", "javascript:alert(1)", "https://u:p@a.com", "http://u@a.com"]) {
      expect(validatePlaceForm(baseForm({ url: badUrl })).errors.url).toBeDefined();
      expect(isSafeHttpUrl(badUrl)).toBe(false);
    }
    for (const badDur of ["0", "-5", "12.5", "abc", "99999999999999999"]) {
      expect(validatePlaceForm(baseForm({ estimatedDurationMin: badDur })).errors.estimatedDurationMin).toBeDefined();
    }
    const ok = validatePlaceForm(baseForm({ name: `  ${"😀".repeat(200)}  `, lat: "0", lng: "0", url: "  https://example.com/spot  ", estimatedDurationMin: "45", tagsText: "a, A, b" }));
    expect(ok.errors).toEqual({});
    expect(ok.payload).toEqual({ name: "😀".repeat(200), category: "coffee", priority: "idea", status: "shortlist", lat: 0, lng: 0, address: null, neighborhood: null, url: "https://example.com/spot", estimated_duration_min: 45, tags: ["a", "b"], notes: null });
  });

  it("ranks shortlist places with live distances while preserving order unless sortByDistance is active", () => {
    const far = makePlace({ id: "p-far", name: "Arashiyama", lat: 35.017, lng: 135.6713 });
    const atOrigin = makePlace({ id: "p-0", name: "Origin Cafe", lat: 35.005, lng: 135.7649 });
    const invalid = makePlace({ id: "p-bad", name: "No Coords", lat: Number.NaN, lng: 135.7 });
    const origin = { lat: 35.005, lng: 135.7649 };

    expect(rankShortlistPlaces([far, atOrigin, invalid], null, true).map((r) => [r.place.id, r.distanceMeters]))
      .toEqual([["p-far", null], ["p-0", null], ["p-bad", null]]);

    const unsorted = rankShortlistPlaces([far, atOrigin, invalid], origin, false);
    expect(unsorted.map((r) => r.place.id)).toEqual(["p-far", "p-0", "p-bad"]);
    expect(unsorted[0]!.distanceMeters).toBeGreaterThan(8000);
    expect(unsorted[1]!.distanceMeters).toBe(0);
    expect(unsorted[2]!.distanceMeters).toBeNull();

    const sorted = rankShortlistPlaces([far, atOrigin, invalid], origin, true);
    expect(sorted.map((r) => r.place.id)).toEqual(["p-0", "p-far", "p-bad"]);
  });
});
