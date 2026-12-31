import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./client";
import { searchGeo, type GeoResult } from "./geo";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const kyotoResult: GeoResult = {
  name: "Kyoto", address: "Kyoto Prefecture, Japan", neighborhood: null,
  lat: 35.0116, lng: 135.7681, osm_type: "R", osm_id: 12345, category_hint: "city",
};

describe("geo API client", () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => vi.stubGlobal("fetch", fetchMock));
  afterEach(() => { vi.unstubAllGlobals(); fetchMock.mockReset(); });

  it("requests GET /api/v1/geo/search with trimmed query and AbortSignal", async () => {
    fetchMock.mockResolvedValue(json([kyotoResult]));
    const controller = new AbortController();
    expect(await searchGeo({ q: "  Kyoto  " }, controller.signal)).toEqual([kyotoResult]);
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/geo/search?q=Kyoto", expect.objectContaining({ signal: controller.signal }));
  });

  it("serializes zero coordinates and limit explicitly", async () => {
    fetchMock.mockResolvedValue(json([]));
    await searchGeo({ q: "equator", lat: 0, lng: 0, limit: 5 });
    const params = new URLSearchParams((fetchMock.mock.calls[0][0] as string).split("?")[1]);
    expect([params.get("q"), params.get("lat"), params.get("lng"), params.get("limit")]).toEqual(["equator", "0", "0", "5"]);
  });

  it("propagates ApiError on 502 upstream failure", async () => {
    fetchMock.mockResolvedValue(json({ error: { code: "BAD_GATEWAY", message: "Photon timeout" } }, 502));
    await expect(searchGeo({ q: "Tokyo" })).rejects.toMatchObject({ name: "ApiError", status: 502, code: "BAD_GATEWAY", message: "Photon timeout" } satisfies Partial<ApiError>);
  });
});
