import { describe, expect, it } from "vitest";
import { PLACE_CATEGORIES } from "./places";
import { computePlacesBounds, getCategoryPinStyle, roundCoord } from "./mapGeometry";

describe("mapGeometry", () => {
  it("computes bounds for 0, 1, identical, and multiple places while ignoring non-finite coords", () => {
    expect(computePlacesBounds([])).toBeNull();
    expect(computePlacesBounds([{ lat: Number.NaN, lng: 135 }])).toBeNull();

    expect(computePlacesBounds([{ lat: 35.006, lng: 135.763 }])).toEqual({
      bounds: [
        [135.763, 35.006],
        [135.763, 35.006],
      ],
      isSinglePoint: true,
    });

    expect(
      computePlacesBounds([
        { lat: 35.006, lng: 135.763 },
        { lat: 35.006, lng: 135.763 },
      ]),
    ).toEqual({
      bounds: [
        [135.763, 35.006],
        [135.763, 35.006],
      ],
      isSinglePoint: true,
    });

    expect(
      computePlacesBounds([
        { lat: 35.006, lng: 135.763 },
        { lat: 34.967, lng: 135.772 },
        { lat: 35.039, lng: 135.729 },
      ]),
    ).toEqual({
      bounds: [
        [135.729, 34.967],
        [135.772, 35.039],
      ],
      isSinglePoint: false,
    });
  });

  it("returns distinct pin colors, labels, and SVG paths for every PlaceCategory", () => {
    const styles = PLACE_CATEGORIES.map((c) => getCategoryPinStyle(c));
    const colors = new Set(styles.map((s) => s.color));
    const paths = new Set(styles.map((s) => s.svgPath));
    expect(colors.size).toBe(PLACE_CATEGORIES.length);
    expect(paths.size).toBe(PLACE_CATEGORIES.length);
    for (const style of styles) {
      expect(style.label.length).toBeGreaterThan(0);
      expect(style.svgPath.length).toBeGreaterThan(0);
    }
  });

  it("rounds coordinates to 6 decimals and normalizes -0 to 0", () => {
    expect(roundCoord(35.01234567)).toBe(35.012346);
    expect(roundCoord(-0.0000001)).toBe(0);
    expect(Object.is(roundCoord(-0.0000001), -0)).toBe(false);
  });
});
