import { describe, expect, it } from "vitest";
import type { TravelMode } from "../api/days";
import { buildAppleMapsUrl, buildGoogleMapsUrl, buildMapsLinks } from "./mapsLinks";

describe("mapsLinks", () => {
  it.each<[TravelMode, string, string]>([
    ["walk", "walking", "w"],
    ["bike", "bicycling", "c"],
    ["drive", "driving", "d"],
    ["transit", "transit", "r"],
  ])("maps travel mode %s to Google (%s) and Apple (%s)", (mode, gMode, aMode) => {
    const target = { name: "Kiyomizu-dera", lat: 34.9949, lng: 135.785 };
    const gUrl = new URL(buildGoogleMapsUrl(target, mode)!);
    expect(gUrl.origin + gUrl.pathname).toBe("https://www.google.com/maps/dir/");
    expect(gUrl.searchParams.get("destination")).toBe("34.994900,135.785000");
    expect(gUrl.searchParams.get("travelmode")).toBe(gMode);

    const aUrl = new URL(buildAppleMapsUrl(target, mode)!);
    expect(aUrl.origin + aUrl.pathname).toBe("https://maps.apple.com/");
    expect(aUrl.searchParams.get("daddr")).toBe("34.994900,135.785000");
    expect(aUrl.searchParams.get("dirflg")).toBe(aMode);
  });

  it("encodes Unicode place names cleanly when coordinates are missing", () => {
    const target = { name: "清水寺 Café Αθήνα", address: "京都市東山区" };
    const { googleUrl, appleUrl } = buildMapsLinks(target);
    expect(googleUrl).toContain("https://www.google.com/maps/search/?");
    expect(new URL(googleUrl!).searchParams.get("query")).toBe("清水寺 Café Αθήνα, 京都市東山区");
    const aUrl = new URL(appleUrl!);
    expect(aUrl.searchParams.get("q")).toBe("清水寺 Café Αθήνα, 京都市東山区");
    expect(aUrl.searchParams.get("ll")).toBeNull();
  });

  it("supports pin lookup with coords + Unicode name and normalizes -0 / near-zero coordinates", () => {
    const { googleUrl, appleUrl } = buildMapsLinks({ name: "Null Island 🏝️", lat: -1e-8, lng: -0 });
    expect(new URL(googleUrl!).searchParams.get("query")).toBe("0.000000,0.000000");
    const aUrl = new URL(appleUrl!);
    expect(aUrl.searchParams.get("ll")).toBe("0.000000,0.000000");
    expect(aUrl.searchParams.get("q")).toBe("Null Island 🏝️");
  });

  it("handles origin + destination with and without mode, and ignores empty origin", () => {
    const dest = { name: "Nishiki Market", lat: 35.005, lng: 135.7649 };
    const origin = { name: "Hotel Kanra", lat: 34.9912, lng: 135.7591 };

    const withMode = new URL(buildGoogleMapsUrl(dest, "walk", origin)!);
    expect(withMode.searchParams.get("origin")).toBe("34.991200,135.759100");
    expect(withMode.searchParams.get("travelmode")).toBe("walking");

    const originOnly = new URL(buildAppleMapsUrl(dest, undefined, origin)!);
    expect(originOnly.searchParams.get("saddr")).toBe("34.991200,135.759100");
    expect(originOnly.searchParams.get("daddr")).toBe("35.005000,135.764900");
    expect(originOnly.searchParams.has("dirflg")).toBe(false);

    const blankOrigin = new URL(buildGoogleMapsUrl(dest, undefined, { name: "   ", address: "" })!);
    expect(blankOrigin.pathname).toBe("/maps/search/");
  });

  it("returns null for empty or invalid targets", () => {
    expect(buildMapsLinks({ name: "   ", lat: null, lng: null })).toEqual({ googleUrl: null, appleUrl: null });
    expect(buildGoogleMapsUrl({ lat: Number.NaN, lng: 135.7 })).toBeNull();
  });
});
