import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./client";
import { buildPlacesUrl, createPlace, deletePlace, listPlaces, updatePlace, type CreatePlaceRequest, type Place } from "./places";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const samplePlace: Place = {
  id: "place-1", trip_id: "trip-1", name: "Nishiki Market", category: "food", priority: "must_do", status: "shortlist",
  lat: 35.005, lng: 135.7649, address: "Nakagyo Ward, Kyoto", neighborhood: "Nakagyo", url: "https://example.com/nishiki",
  estimated_duration_min: 90, tags: ["market", "lunch"], notes: "Try yuba",
  scheduled_days: [{ day_id: "day-1", date: "2099-10-12", day_number: 1, stop_id: "stop-1" }],
  created_at: "2026-05-01T00:00:00Z", updated_at: "2026-05-01T00:00:00Z",
};

describe("places API client", () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => vi.stubGlobal("fetch", fetchMock));
  afterEach(() => { vi.unstubAllGlobals(); fetchMock.mockReset(); });

  it("buildPlacesUrl encodes tripId and serializes only defined filters", () => {
    expect(buildPlacesUrl("trip/1")).toBe("/api/v1/trips/trip%2F1/places");
    expect(buildPlacesUrl("trip-1", { q: "   " })).toBe("/api/v1/trips/trip-1/places");

    const url = buildPlacesUrl("trip-1", { category: "coffee", priority: "must_do", status: "shortlist", unscheduled: false, q: "  kissa  " });
    const [path, qs] = url.split("?");
    expect(path).toBe("/api/v1/trips/trip-1/places");
    const params = new URLSearchParams(qs);
    expect([params.get("category"), params.get("priority"), params.get("status"), params.get("unscheduled"), params.get("q")])
      .toEqual(["coffee", "must_do", "shortlist", "false", "kissa"]);
  });

  it("listPlaces requests GET with built URL and AbortSignal", async () => {
    fetchMock.mockResolvedValue(json([samplePlace]));
    const controller = new AbortController();
    expect(await listPlaces("trip-1", { unscheduled: true, category: "food" }, controller.signal)).toEqual([samplePlace]);
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/trips/trip-1/places?category=food&unscheduled=true", expect.objectContaining({ signal: controller.signal }));
  });

  it("createPlace sends POST /api/v1/trips/:id/places and handles 201", async () => {
    fetchMock.mockResolvedValue(json(samplePlace, 201));
    const req: CreatePlaceRequest = { name: "Nishiki Market", category: "food", lat: 35.005, lng: 135.7649, address: null, tags: ["market"] };
    expect(await createPlace("trip/1", req)).toEqual(samplePlace);
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/trips/trip%2F1/places", expect.objectContaining({ method: "POST", body: JSON.stringify(req) }));
  });

  it("updatePlace sends PATCH /api/v1/places/:id including explicit null clears", async () => {
    fetchMock.mockResolvedValue(json({ ...samplePlace, address: null }));
    const req = { address: null, notes: "Updated", estimated_duration_min: 60 };
    await updatePlace("place/1", req);
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/places/place%2F1", expect.objectContaining({ method: "PATCH", body: JSON.stringify(req) }));
  });

  it("deletePlace sends DELETE /api/v1/places/:id and handles 204", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await expect(deletePlace("place/1")).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/places/place%2F1", expect.objectContaining({ method: "DELETE" }));
  });

  it("propagates ApiError on validation and not-found responses", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { code: "VALIDATION_ERROR", message: "Bad URL" } }, 400));
    await expect(createPlace("trip-1", { name: "X", category: "other", lat: 0, lng: 0, url: "ftp://bad" }))
      .rejects.toMatchObject({ name: "ApiError", status: 400, code: "VALIDATION_ERROR", message: "Bad URL" } satisfies Partial<ApiError>);

    fetchMock.mockResolvedValueOnce(json({ error: { code: "NOT_FOUND", message: "Place not found" } }, 404));
    await expect(deletePlace("missing")).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
  });
});
