import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiError } from "./client";
import { createAccommodation, deleteAccommodation, listAccommodations, updateAccommodation, type Accommodation } from "./logistics";

const stay: Accommodation = {
  id: "acc-1", trip_id: "trip 1", name: "Hotel Kanra", address: "Kyoto", lat: 34.991, lng: 135.759,
  check_in_date: "2099-10-12", check_in_time: "15:00", check_out_date: "2099-10-15", check_out_time: "11:00",
  booking_ref: "KANRA-42", url: "https://hotelkanra.jp", notes: "Near Gojo",
  created_at: "2026-05-01T00:00:00Z", updated_at: "2026-05-01T00:00:00Z",
};

describe("logistics API client", () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("lists, creates, updates, and deletes accommodations with AbortSignal", async () => {
    const ac = new AbortController();
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify([stay]), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(stay), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...stay, name: "Kanra Annex" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    expect(await listAccommodations("trip 1", ac.signal)).toEqual([stay]);
    expect(fetchMock).toHaveBeenNthCalledWith(1, "/api/v1/trips/trip%201/accommodations", expect.objectContaining({ signal: ac.signal }));

    expect((await createAccommodation("trip 1", { name: "Hotel Kanra", check_in_date: "2099-10-12", check_out_date: "2099-10-15" }, ac.signal)).id).toBe("acc-1");
    expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/v1/trips/trip%201/accommodations", expect.objectContaining({ method: "POST", signal: ac.signal }));

    expect((await updateAccommodation("acc/1", { name: "Kanra Annex", booking_ref: null }, ac.signal)).name).toBe("Kanra Annex");
    expect(fetchMock).toHaveBeenNthCalledWith(3, "/api/v1/accommodations/acc%2F1", expect.objectContaining({ method: "PATCH", signal: ac.signal }));

    await expect(deleteAccommodation("acc-1", ac.signal)).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenNthCalledWith(4, "/api/v1/accommodations/acc-1", expect.objectContaining({ method: "DELETE", signal: ac.signal }));
  });

  it("propagates ApiError on failure", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: "VALIDATION_ERROR", message: "Invalid dates" } }), { status: 400 }));
    await expect(createAccommodation("trip-1", { name: "Stay", check_in_date: "2099-10-15", check_out_date: "2099-10-12" }))
      .rejects.toMatchObject({ status: 400, code: "VALIDATION_ERROR", message: "Invalid dates" } satisfies Partial<ApiError>);
  });
});
