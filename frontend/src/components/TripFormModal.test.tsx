import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GeoResult } from "../api/geo";
import type { TripSummary } from "../api/trips";
import { TripFormModal } from "./TripFormModal";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const urlOf = (input: RequestInfo | URL) =>
  typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

const existingTrip: TripSummary = {
  id: "trip-1", title: "Kyoto Autumn", description: "Temples", start_date: "2099-10-12", end_date: "2099-10-18",
  center_lat: 35.0116, center_lng: 135.7681, default_zoom: 12, status: "upcoming",
  day_count: 7, place_count: 3, accommodation_count: 0, transport_count: 0,
  created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
};
const kyotoGeo: GeoResult = {
  name: "Kyoto", address: "Kyoto Prefecture, Japan", neighborhood: null,
  lat: 35.0116, lng: 135.7681, osm_type: "R", osm_id: 1, category_hint: "city",
};

describe("TripFormModal", () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => vi.stubGlobal("fetch", fetchMock));
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); fetchMock.mockReset(); });

  it("debounces Photon search (300ms), aborts stale requests, fills coordinates, and shows empty/error states gracefully", async () => {
    vi.useFakeTimers();
    let firstSignal: AbortSignal | undefined;
    fetchMock
      .mockImplementationOnce((_u, init) => { firstSignal = init?.signal ?? undefined; return new Promise<Response>(() => {}); })
      .mockResolvedValueOnce(json([kyotoGeo]))
      .mockResolvedValueOnce(json([]))
      .mockResolvedValueOnce(json({ error: { code: "BAD_GATEWAY", message: "Photon unavailable" } }, 502));

    render(<TripFormModal onClose={vi.fn()} onSaved={vi.fn()} />);
    const searchInput = screen.getByLabelText(/destination search/i);

    fireEvent.change(searchInput, { target: { value: "K" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(350); });
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.change(searchInput, { target: { value: "Ky" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(299); });
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(firstSignal?.aborted).toBe(false);

    fireEvent.change(searchInput, { target: { value: "Kyoto" } });
    expect(firstSignal?.aborted).toBe(true);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("option", { name: /kyoto/i }));
    expect(screen.getByLabelText(/center latitude/i)).toHaveValue("35.0116");
    expect(screen.getByLabelText(/center longitude/i)).toHaveValue("135.7681");
    expect(screen.getByLabelText(/^title/i)).toHaveValue("");
    await act(async () => { await vi.advanceTimersByTimeAsync(350); });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fireEvent.change(searchInput, { target: { value: "Nowhere" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(screen.getByText(/no matching places found/i)).toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: "X" } });
    expect(screen.queryByText(/no matching places found/i)).not.toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: "Osaka" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(screen.getByText(/photon unavailable/i)).toBeInTheDocument();
  });

  it("validates fields inline, creates a trip, and supports Escape close when idle", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onSaved = vi.fn();
    const created: TripSummary = { ...existingTrip, id: "new-1", title: "Draft Tokyo", start_date: null, end_date: null, status: "draft", day_count: 0 };
    fetchMock.mockResolvedValueOnce(json(created, 201));

    render(<TripFormModal onClose={onClose} onSaved={onSaved} />);
    expect(screen.getByRole("dialog", { name: /create trip/i })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /create trip/i }));
    expect(screen.getByText(/title is required/i)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(/^title/i), "Draft Tokyo");
    await user.type(screen.getByLabelText(/start date/i), "2099-10-15");
    await user.click(screen.getByRole("button", { name: /create trip/i }));
    expect(screen.getByText(/both start and end dates/i)).toBeInTheDocument();

    await user.clear(screen.getByLabelText(/start date/i));
    await user.click(screen.getByRole("button", { name: /create trip/i }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(created));
    expect(urlOf(fetchMock.mock.calls[0][0])).toBe("/api/v1/trips");

    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("handles 409 DAY_HAS_STOPS with Keep Dates & Confirm & Remove Stops force retry, plus non-409 submit errors", async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    const updated: TripSummary = { ...existingTrip, end_date: "2099-10-16", day_count: 5 };
    const conflictResp = () => json({ error: { code: "DAY_HAS_STOPS", message: "Days have stops", details: { affected_days: [{ day_id: "d-7", date: "2099-10-18", stop_count: 2 }] } } }, 409);
    fetchMock
      .mockResolvedValueOnce(conflictResp())
      .mockResolvedValueOnce(conflictResp())
      .mockResolvedValueOnce(json({ error: { code: "INTERNAL_ERROR", message: "Retry failed" } }, 500))
      .mockResolvedValueOnce(conflictResp())
      .mockResolvedValueOnce(json(updated));

    render(<TripFormModal trip={existingTrip} onClose={vi.fn()} onSaved={onSaved} />);
    const endInput = screen.getByLabelText(/end date/i);
    await user.clear(endInput);
    await user.type(endInput, "2099-10-16");
    await user.click(screen.getByRole("button", { name: /save changes/i }));

    const conflict = await screen.findByRole("alert");
    expect(conflict).toHaveTextContent(/2099-10-18/);
    expect(conflict).toHaveTextContent(/2 stops/);
    await user.click(within(conflict).getByRole("button", { name: /keep dates/i }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /save changes/i }));
    const conflict2 = await screen.findByRole("alert");
    await user.click(within(conflict2).getByRole("button", { name: /confirm & remove stops/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/retry failed/i);
    expect(screen.getByLabelText(/^title/i)).toHaveValue("Kyoto Autumn");
    expect(onSaved).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: /save changes/i }));
    const conflict3 = await screen.findByRole("alert");
    await user.click(within(conflict3).getByRole("button", { name: /confirm & remove stops/i }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(updated));
    expect(urlOf(fetchMock.mock.calls[4][0])).toBe(`/api/v1/trips/${existingTrip.id}?force=true`);
  });

  it("falls back to form alert when 409 DAY_HAS_STOPS has empty affected_days and ignores Escape while submitting", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    let resolveSave!: (res: Response) => void;
    fetchMock
      .mockResolvedValueOnce(json({ error: { code: "DAY_HAS_STOPS", message: "Cannot shrink dates", details: { affected_days: [] } } }, 409))
      .mockImplementationOnce(() => new Promise<Response>((r) => { resolveSave = r; }));

    render(<TripFormModal trip={existingTrip} onClose={onClose} onSaved={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: /save changes/i }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/cannot shrink dates/i);
    expect(screen.queryByRole("button", { name: /confirm & remove stops/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /save changes/i }));
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();

    resolveSave(json(existingTrip));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it("cancels pending debounce on exact-match selection and clears loading spinner if in-flight search is aborted on selection", async () => {
    vi.useFakeTimers();
    let thirdSignal: AbortSignal | undefined;
    fetchMock
      .mockResolvedValueOnce(json([kyotoGeo]))
      .mockResolvedValueOnce(json([kyotoGeo]))
      .mockImplementationOnce((_u, init) => {
        thirdSignal = init?.signal ?? undefined;
        return new Promise<Response>(() => {});
      });

    render(<TripFormModal onClose={vi.fn()} onSaved={vi.fn()} />);
    const searchInput = screen.getByLabelText(/destination search/i);

    fireEvent.change(searchInput, { target: { value: "Ky" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    fireEvent.change(searchInput, { target: { value: "Kyoto" } });
    fireEvent.click(screen.getByRole("option", { name: /kyoto/i }));
    await act(async () => { await vi.advanceTimersByTimeAsync(350); });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: "Ky" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    fireEvent.change(searchInput, { target: { value: "Kyo" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(screen.getByLabelText(/searching destinations/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("option", { name: /kyoto/i }));
    expect(thirdSignal?.aborted).toBe(true);
    expect(screen.queryByLabelText(/searching destinations/i)).not.toBeInTheDocument();
  });
});
