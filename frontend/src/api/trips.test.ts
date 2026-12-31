import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./client";
import { createTrip, deleteTrip, getTrip, listTrips, updateTrip, type TripSummary } from "./trips";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const sampleTrip: TripSummary = {
  id: "550e8400-e29b-41d4-a716-446655440000",
  title: "Kyoto Autumn",
  description: "Temples and ramen",
  start_date: "2026-10-12",
  end_date: "2026-10-18",
  center_lat: 35.0116,
  center_lng: 135.7681,
  default_zoom: 12,
  status: "upcoming",
  day_count: 7,
  place_count: 4,
  accommodation_count: 1,
  transport_count: 2,
  created_at: "2026-05-01T00:00:00Z",
  updated_at: "2026-05-02T00:00:00Z",
};

describe("trips API client", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => vi.stubGlobal("fetch", fetchMock));
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("listTrips requests GET /api/v1/trips with AbortSignal", async () => {
    fetchMock.mockResolvedValue(json([sampleTrip]));
    const controller = new AbortController();
    expect(await listTrips(controller.signal)).toEqual([sampleTrip]);
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/trips", expect.objectContaining({ signal: controller.signal }));
  });

  it("getTrip requests GET /api/v1/trips/:id with encoded id", async () => {
    fetchMock.mockResolvedValue(json(sampleTrip));
    expect(await getTrip("trip/id")).toEqual(sampleTrip);
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/trips/trip%2Fid", expect.objectContaining({ signal: undefined }));
  });

  it("createTrip sends POST /api/v1/trips with JSON payload", async () => {
    fetchMock.mockResolvedValue(json(sampleTrip, 201));
    const req = { title: "Kyoto Autumn", start_date: "2026-10-12", end_date: "2026-10-18" };
    expect(await createTrip(req)).toEqual(sampleTrip);
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/trips", expect.objectContaining({ method: "POST", body: JSON.stringify(req) }));
  });

  it("updateTrip sends PATCH without force by default and ?force=true when requested", async () => {
    fetchMock.mockResolvedValueOnce(json(sampleTrip)).mockResolvedValueOnce(json(sampleTrip));
    await updateTrip(sampleTrip.id, { title: "Kyoto 2026" });
    expect(fetchMock.mock.calls[0][0]).toBe(`/api/v1/trips/${sampleTrip.id}`);
    expect(fetchMock.mock.calls[0][1]?.method).toBe("PATCH");

    await updateTrip(sampleTrip.id, { end_date: "2026-10-15" }, { force: true });
    expect(fetchMock.mock.calls[1][0]).toBe(`/api/v1/trips/${sampleTrip.id}?force=true`);
  });

  it("updateTrip propagates 409 DAY_HAS_STOPS details in ApiError", async () => {
    const details = { affected_days: [{ day_id: "d-1", date: "2026-10-18", stop_count: 2 }] };
    fetchMock.mockResolvedValue(
      json({ error: { code: "DAY_HAS_STOPS", message: "Days have stops", details } }, 409),
    );
    const err = await updateTrip(sampleTrip.id, { end_date: "2026-10-17" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 409, code: "DAY_HAS_STOPS", details });
  });

  it("deleteTrip sends DELETE /api/v1/trips/:id and handles 204", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await expect(deleteTrip(sampleTrip.id)).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith(`/api/v1/trips/${sampleTrip.id}`, expect.objectContaining({ method: "DELETE" }));
  });
});
