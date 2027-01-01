import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Transport } from "../api/logistics";
import { TransportFormModal } from "./TransportFormModal";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const existingTransport: Transport = {
  id: "tr-1", trip_id: "trip-1", mode: "train", title: "Tokyo → Kyoto Shinkansen", carrier: "JR Central",
  reference_number: "Nozomi 23", booking_ref: "PNR-77", departure_location: "Tokyo Station",
  departure_lat: 35.6812, departure_lng: 139.7671, arrival_location: "Kyoto Station",
  arrival_lat: 34.9858, arrival_lng: 135.7588, departure_date: "2099-10-12", departure_time: "09:00",
  arrival_date: "2099-10-12", arrival_time: "11:15", notes: "Car 7", created_at: "t", updated_at: "t",
};

describe("TransportFormModal", () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("validates required fields, date/time ordering, and saves an ungeocoded transport", async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    fetchMock.mockResolvedValueOnce(json({ ...existingTransport, id: "tr-new", mode: "ferry", departure_lat: null, departure_lng: null, arrival_lat: null, arrival_lng: null }, 201));
    render(<TransportFormModal tripId="trip-1" tripCenter={{ lat: 35.0116, lng: 135.7681 }} onClose={vi.fn()} onSaved={onSaved} />);

    await user.click(screen.getByRole("button", { name: /^add transport$/i }));
    expect(screen.getByText(/title is required/i)).toBeInTheDocument();
    expect(screen.getByText(/departure date is required/i)).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText(/mode/i), "ferry");
    await user.type(screen.getByLabelText(/title/i), "Seto Ferry");
    fireEvent.change(screen.getByLabelText(/departure date/i), { target: { value: "2099-10-13" } });
    fireEvent.change(screen.getByLabelText(/arrival date/i), { target: { value: "2099-10-12" } });
    await user.click(screen.getByRole("button", { name: /^add transport$/i }));
    expect(screen.getByText(/arrival date must be on or after departure date/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/arrival date/i), { target: { value: "2099-10-13" } });
    await user.click(screen.getByRole("button", { name: /^add transport$/i }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({
      mode: "ferry", title: "Seto Ferry", departure_lat: null, departure_lng: null, arrival_lat: null, arrival_lng: null,
    });
  });

  it("runs independent trip-biased 300ms debounced Photon searches for origin and destination hubs", async () => {
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    fetchMock.mockImplementation((input, init) => {
      const url = String(input);
      if (init?.signal) signals.push(init.signal);
      if (url.includes("Tokyo")) {
        return Promise.resolve(json([{ name: "Tokyo Station", address: "Chiyoda", neighborhood: null, lat: 35.6812, lng: 139.7671, osm_type: "node", osm_id: 1, category_hint: "other" }]));
      }
      return Promise.resolve(json([{ name: "Kyoto Station", address: "Shimogyo", neighborhood: null, lat: 34.9858, lng: 135.7588, osm_type: "node", osm_id: 2, category_hint: "other" }]));
    });
    render(<TransportFormModal tripId="trip-1" tripCenter={{ lat: 35.0116, lng: 135.7681 }} onClose={vi.fn()} onSaved={vi.fn()} />);

    const originSearch = screen.getByLabelText(/origin hub search/i);
    const destSearch = screen.getByLabelText(/destination hub search/i);
    fireEvent.change(originSearch, { target: { value: "Tok" } });
    await act(async () => { vi.advanceTimersByTime(150); });
    fireEvent.change(originSearch, { target: { value: "Tokyo" } });
    expect(fetchMock).not.toHaveBeenCalled();

    await act(async () => { vi.advanceTimersByTime(300); });
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("q=Tokyo&lat=35.0116&lng=135.7681");
    fireEvent.change(originSearch, { target: { value: "Tokyo Station" } });
    expect(signals[0]?.aborted).toBe(true);
    await act(async () => { vi.advanceTimersByTime(300); });
    fireEvent.click(screen.getByRole("option", { name: /tokyo station/i }));
    expect(screen.getByLabelText(/origin location/i)).toHaveValue("Tokyo Station");
    expect(screen.getByLabelText(/origin latitude/i)).toHaveValue("35.6812");

    fireEvent.change(destSearch, { target: { value: "Kyoto" } });
    await act(async () => { vi.advanceTimersByTime(300); });
    fireEvent.click(screen.getByRole("option", { name: /kyoto station/i }));
    expect(screen.getByLabelText(/destination location/i)).toHaveValue("Kyoto Station");
    expect(screen.getByLabelText(/destination longitude/i)).toHaveValue("135.7588");
  });

  it("edits an existing transport, clears hub coordinates/optional fields, and guards Escape while submitting", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    let resolvePatch!: (res: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise<Response>((res) => { resolvePatch = res; }));
    render(<TransportFormModal tripId="trip-1" transport={existingTransport} onClose={onClose} onSaved={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: /clear origin coordinates/i }));
    expect(screen.getByLabelText(/origin latitude/i)).toHaveValue("");
    expect(screen.getByLabelText(/destination latitude/i)).toHaveValue("34.9858");
    await user.clear(screen.getByLabelText(/booking reference/i));
    await user.click(screen.getByRole("button", { name: /save changes/i }));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({
      departure_lat: null, departure_lng: null, arrival_lat: 34.9858, arrival_lng: 135.7588, booking_ref: null,
    });

    await act(async () => { resolvePatch(json({ error: { code: "INTERNAL", message: "Save failed" } }, 500)); });
    expect(await screen.findByRole("alert")).toHaveTextContent("Save failed");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
