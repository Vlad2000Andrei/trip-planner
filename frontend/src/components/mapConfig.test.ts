import { describe, expect, it } from "vitest";
import {
  DEFAULT_MAP_CENTER,
  DEFAULT_MAP_ZOOM,
  OPENFREEMAP_STYLE_URL,
} from "./mapConfig";

describe("mapConfig", () => {
  it("uses OpenFreeMap liberty style URL with HTTPS and zero API keys", () => {
    const parsed = new URL(OPENFREEMAP_STYLE_URL);
    expect(parsed.protocol).toBe("https:");
    expect(parsed.hostname).toBe("tiles.openfreemap.org");
    expect(parsed.pathname).toBe("/styles/liberty");
    expect(parsed.search).toBe("");
  });

  it("defines a valid [lng, lat] default map center and positive default zoom", () => {
    const [lng, lat] = DEFAULT_MAP_CENTER;
    expect(lng).toBeGreaterThanOrEqual(-180);
    expect(lng).toBeLessThanOrEqual(180);
    expect(lat).toBeGreaterThanOrEqual(-90);
    expect(lat).toBeLessThanOrEqual(90);
    expect(DEFAULT_MAP_ZOOM).toBeGreaterThan(0);
    expect(DEFAULT_MAP_ZOOM).toBeLessThanOrEqual(22);
  });
});
