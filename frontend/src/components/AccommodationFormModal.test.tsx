import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Accommodation } from "../api/logistics";
import { AccommodationFormModal } from "./AccommodationFormModal";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const existingStay: Accommodation = {
  id: "acc-1", trip_id: "trip-1", name: "Hotel Kanra Kyoto", address: "190 Kitamachi", lat: 34.991, lng: 135.759,
  check_in_date: "2099-10-12", check_in_time: "15:00", check_out_date: "2099-10-15", check_out_time: "11:00",
  booking_ref: "KAN-123", url: "https://hotelkanra.jp", notes: "Quiet room", created_at: "t", updated_at: "t",
};

describe("AccommodationFormModal", () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("validates required fields and saves an ungeocoded stay without coordinates", async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    fetchMock.mockResolvedValueOnce(json({ ...existingStay, id: "acc-new", lat: null, lng: null, address: null }, 201));
    render(<AccommodationFormModal tripId="trip-1" tripCenter={{ lat: 35.0116, lng: 135.7681 }} onClose={vi.fn()} onSaved={onSaved} />);

    await user.click(screen.getByRole("button", { name: /^add stay$/i }));
    expect(screen.getByText(/name is required/i)).toBeInTheDocument();
    expect(screen.getByText(/check-in date is required/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText(/stay name/i), "Ryokan Ungeocoded");
    fireEvent.change(screen.getByLabelText(/check-in date/i), { target: { value: "2099-10-12" } });
    fireEvent.change(screen.getByLabelText(/check-out date/i), { target: { value: "2099-10-14" } });
    await user.click(screen.getByRole("button", { name: /^add stay$/i }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({ name: "Ryokan Ungeocoded", lat: null, lng: null });
  });

  it("runs trip-biased 300ms debounced Photon search, cancels stale queries, and populates fields", async () => {
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    fetchMock.mockImplementation((_url, init) => {
      if (init?.signal) signals.push(init.signal);
      return Promise.resolve(json([{ name: "Ace Hotel Kyoto", address: "245-2 Kurumayacho", neighborhood: "Nakagyo", lat: 35.0081, lng: 135.7599, osm_type: "node", osm_id: 1, category_hint: "other" }]));
    });
    render(<AccommodationFormModal tripId="trip-1" tripCenter={{ lat: 35.0116, lng: 135.7681 }} onClose={vi.fn()} onSaved={vi.fn()} />);

    const searchInput = screen.getByLabelText(/address search/i);
    fireEvent.change(searchInput, { target: { value: "Ac" } });
    await act(async () => { vi.advanceTimersByTime(150); });
    fireEvent.change(searchInput, { target: { value: "Ace Hotel" } });
    expect(fetchMock).not.toHaveBeenCalled();

    await act(async () => { vi.advanceTimersByTime(300); });
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("q=Ace+Hotel&lat=35.0116&lng=135.7681");
    fireEvent.change(searchInput, { target: { value: "Ace Hotel Kyoto" } });
    expect(signals[0]?.aborted).toBe(true);
    await act(async () => { vi.advanceTimersByTime(300); });

    fireEvent.click(screen.getByRole("option", { name: /ace hotel kyoto/i }));
    expect(screen.getByLabelText(/stay name/i)).toHaveValue("Ace Hotel Kyoto");
    expect(screen.getByLabelText(/latitude/i)).toHaveValue("35.0081");
    expect(screen.getByLabelText(/longitude/i)).toHaveValue("135.7599");
  });

  it("edits an existing stay, clears coordinates and optional fields, and guards Escape while submitting", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    let resolvePatch!: (res: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise<Response>((res) => { resolvePatch = res; }));
    render(<AccommodationFormModal tripId="trip-1" accommodation={existingStay} onClose={onClose} onSaved={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: /clear coordinates/i }));
    expect(screen.getByLabelText(/latitude/i)).toHaveValue("");
    await user.clear(screen.getByLabelText(/booking reference/i));
    await user.click(screen.getByRole("button", { name: /save changes/i }));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({ lat: null, lng: null, booking_ref: null });

    await act(async () => { resolvePatch(json({ error: { code: "INTERNAL", message: "Save failed" } }, 500)); });
    expect(await screen.findByRole("alert")).toHaveTextContent("Save failed");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
