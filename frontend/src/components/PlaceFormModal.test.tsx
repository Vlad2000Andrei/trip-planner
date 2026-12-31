import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GeoResult } from "../api/geo";
import type { Place } from "../api/places";
import { PlaceFormModal } from "./PlaceFormModal";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const urlOf = (input: RequestInfo | URL) => (typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);

const geoCoffee: GeoResult = {
  name: "Kurasu Kyoto", address: "552 Higashiaburanokojicho, Kyoto", neighborhood: "Shimogyo",
  lat: 34.987, lng: 135.756, osm_type: "N", osm_id: 42, category_hint: "coffee",
};
const existingPlace: Place = {
  id: "place-1", trip_id: "trip-1", name: "Nishiki Market", category: "food", priority: "must_do", status: "shortlist",
  lat: 35.005, lng: 135.7649, address: "609 Nishidaimonjicho", neighborhood: "Nakagyo", url: "https://example.com/nishiki",
  estimated_duration_min: 90, tags: ["market", "snacks"], notes: "Morning visit", scheduled_days: [],
  created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
};

describe("PlaceFormModal", () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => vi.stubGlobal("fetch", fetchMock));
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); fetchMock.mockReset(); });

  it("debounces trip-biased Photon search, aborts stale requests, fills place fields, and handles empty/error", async () => {
    vi.useFakeTimers();
    let firstSignal: AbortSignal | undefined;
    fetchMock
      .mockImplementationOnce((_u, init) => { firstSignal = init?.signal ?? undefined; return new Promise<Response>(() => {}); })
      .mockResolvedValueOnce(json([geoCoffee]))
      .mockResolvedValueOnce(json([]))
      .mockResolvedValueOnce(json({ error: { code: "BAD_GATEWAY", message: "Photon down" } }, 502));

    render(<PlaceFormModal tripId="trip-1" tripCenter={{ lat: 0, lng: 0 }} onClose={vi.fn()} onSaved={vi.fn()} />);
    const searchInput = screen.getByLabelText(/place search/i);
    fireEvent.change(searchInput, { target: { value: "Ku" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(299); });
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(urlOf(fetchMock.mock.calls[0][0])).toContain("lat=0&lng=0");

    fireEvent.change(searchInput, { target: { value: "Kurasu" } });
    expect(firstSignal?.aborted).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    fireEvent.click(screen.getByRole("option", { name: /kurasu kyoto/i }));
    expect(screen.getByLabelText(/^name/i)).toHaveValue("Kurasu Kyoto");
    expect(screen.getByLabelText(/category/i)).toHaveValue("coffee");
    expect(screen.getByLabelText(/latitude/i)).toHaveValue("34.987");
    expect(screen.getByLabelText(/longitude/i)).toHaveValue("135.756");
    expect(screen.getByLabelText(/neighborhood/i)).toHaveValue("Shimogyo");

    fireEvent.change(searchInput, { target: { value: "Missing" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(screen.getByText(/no matching places found/i)).toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: "Fail" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(screen.getByText(/photon down/i)).toBeInTheDocument();
  });

  it("supports initialCoords prefill, inline validation, POST create, and Escape guard", async () => {
    const user = userEvent.setup();
    const [onSaved, onClose] = [vi.fn(), vi.fn()];
    fetchMock.mockResolvedValueOnce(json({ ...existingPlace, id: "new-1", name: "Secret Viewpoint" }, 201));

    render(<PlaceFormModal tripId="trip-1" initialCoords={{ lat: 35.1234, lng: 135.5678 }} onClose={onClose} onSaved={onSaved} />);
    expect(screen.getByLabelText(/latitude/i)).toHaveValue("35.1234");
    expect(screen.getByLabelText(/longitude/i)).toHaveValue("135.5678");

    await user.click(screen.getByRole("button", { name: /add place/i }));
    expect(screen.getByText(/name is required/i)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(/^name/i), "Secret Viewpoint");
    await user.type(screen.getByLabelText(/website/i), "ftp://bad");
    await user.type(screen.getByLabelText(/duration/i), "0");
    await user.click(screen.getByRole("button", { name: /add place/i }));
    expect(screen.getByText(/http:\/\/ or https:\/\//i)).toBeInTheDocument();
    expect(screen.getByText(/greater than 0/i)).toBeInTheDocument();

    await user.clear(screen.getByLabelText(/website/i));
    await user.clear(screen.getByLabelText(/duration/i));
    await user.type(screen.getByLabelText(/duration/i), "25");
    await user.type(screen.getByLabelText(/tags/i), "scenic, Scenic, sunset");
    await user.click(screen.getByRole("button", { name: /add place/i }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(urlOf(fetchMock.mock.calls[0][0])).toBe("/api/v1/trips/trip-1/places");
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({ name: "Secret Viewpoint", lat: 35.1234, lng: 135.5678, estimated_duration_min: 25, tags: ["scenic", "sunset"] });
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("hydrates edit mode, submits PATCH, surfaces API errors, and blocks Escape while saving", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    let resolvePatch!: (res: Response) => void;
    fetchMock
      .mockResolvedValueOnce(json({ error: { code: "BAD_REQUEST", message: "Update rejected" } }, 400))
      .mockImplementationOnce(() => new Promise<Response>((r) => { resolvePatch = r; }));

    render(<PlaceFormModal tripId="trip-1" place={existingPlace} onClose={onClose} onSaved={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: /edit place/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/^name/i)).toHaveValue("Nishiki Market");

    await user.click(screen.getByRole("button", { name: /save changes/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/update rejected/i);

    await user.click(screen.getByRole("button", { name: /save changes/i }));
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();

    resolvePatch(json(existingPlace));
    await waitFor(() => expect(urlOf(fetchMock.mock.calls[1][0])).toBe("/api/v1/places/place-1"));
  });
});
