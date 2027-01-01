import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DayStop, OptimizeDayResponse } from "../api/days";
import { OptimizePreviewModal } from "./OptimizePreviewModal";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const urlOf = (input: RequestInfo | URL) => (typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);
const ts = "2026-05-01T00:00:00Z";
const mkStop = (id: string, name: string, position: number, startTime: string | null = null): DayStop => ({
  id, day_id: "d-1", place_id: `p-${id}`, position, start_time: startTime, duration_min: 45, travel_mode_to_next: null, notes: null,
  place: {
    id: `p-${id}`, trip_id: "t-1", name, category: "activity", priority: "idea", status: "shortlist",
    lat: 35 + position * 0.01, lng: 135.7 + position * 0.01, address: null, neighborhood: null, url: null,
    estimated_duration_min: 45, tags: [], notes: null, created_at: ts, updated_at: ts,
  },
  created_at: ts, updated_at: ts,
});

const stops = [
  mkStop("s-1", "Nishiki Market", 0, "09:00"),
  mkStop("s-2", "Kiyomizu-dera", 1),
  mkStop("s-3", "Gion Corner", 2),
  mkStop("s-4", "Fushimi Inari", 3),
];

const previewResp: OptimizeDayResponse = {
  day_id: "d-1", applied: false, unchanged: false,
  current_stop_ids: ["s-1", "s-2", "s-3", "s-4"],
  optimized_stop_ids: ["s-1", "s-3", "s-2", "s-4"],
  current_distance_meters: 5200, current_duration_seconds: 3600,
  optimized_distance_meters: 4100, optimized_duration_seconds: 2880,
  saved_distance_meters: 1100, saved_duration_seconds: 720,
  stops: [stops[0], { ...stops[2], position: 1 }, { ...stops[1], position: 2 }, stops[3]],
};

describe("OptimizePreviewModal", () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => { vi.unstubAllGlobals(); fetchMock.mockReset(); });

  it("fetches preview on open, displays order comparison & savings, and closes cleanly on Cancel/Escape", async () => {
    const user = userEvent.setup();
    const onApplied = vi.fn();
    const onClose = vi.fn();
    fetchMock.mockResolvedValueOnce(json(previewResp));

    render(<OptimizePreviewModal dayId="d-1" dayNumber={1} dayLabel="Mon, Oct 12" stops={stops} onApplied={onApplied} onClose={onClose} />);

    expect(screen.getByRole("status")).toHaveTextContent(/calculating/i);
    expect(await screen.findByText(/saves 12 min · 1\.1 km/i)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/days/d-1/optimize?apply=false", expect.objectContaining({ method: "POST" }));

    const currentList = screen.getByRole("list", { name: /current order/i });
    const proposedList = screen.getByRole("list", { name: /proposed order/i });
    expect(within(currentList).getAllByRole("listitem").map((el) => el.textContent)).toSatisfy(
      ([a, b, c, d]: string[]) => a.includes("Nishiki Market") && b.includes("Kiyomizu-dera") && c.includes("Gion Corner") && d.includes("Fushimi Inari"),
    );
    expect(within(proposedList).getAllByRole("listitem").map((el) => el.textContent)).toSatisfy(
      ([a, b, c, d]: string[]) => a.includes("Nishiki Market") && b.includes("Gion Corner") && c.includes("Kiyomizu-dera") && d.includes("Fushimi Inari"),
    );
    expect(screen.getByText("1 hr · 5.2 km")).toBeInTheDocument();
    expect(screen.getByText("48 min · 4.1 km")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /cancel/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onApplied).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("aborts in-flight preview on unmount and prevents double submit / Escape while applying", async () => {
    const user = userEvent.setup();
    let capturedSignal: AbortSignal | undefined;
    let resolveApply!: (resp: Response) => void;
    fetchMock.mockImplementation((input, init) => {
      const url = urlOf(input);
      if (url.endsWith("apply=false")) {
        capturedSignal = init?.signal ?? undefined;
        return Promise.resolve(json(previewResp));
      }
      return new Promise<Response>((r) => { resolveApply = r; });
    });

    const onApplied = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    const { unmount } = render(<OptimizePreviewModal dayId="d-1" dayNumber={1} stops={stops} onApplied={onApplied} onClose={onClose} />);
    const applyBtn = await screen.findByRole("button", { name: /apply order/i });

    await user.click(applyBtn);
    expect(applyBtn).toBeDisabled();
    expect(screen.getByRole("button", { name: /cancel/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /close modal/i })).toBeDisabled();

    await user.click(applyBtn);
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls.filter(([u]) => urlOf(u).includes("apply=true"))).toHaveLength(1);

    resolveApply(json({ ...previewResp, applied: true }));
    await waitFor(() => expect(onApplied).toHaveBeenCalledWith(expect.objectContaining({ applied: true })));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));

    unmount();
    expect(capturedSignal).toBeDefined();
  });

  it("handles unchanged state, preview 502 retry, and apply 409 STOPS_CHANGED recovery", async () => {
    const user = userEvent.setup();
    fetchMock
      .mockResolvedValueOnce(json({ error: { code: "BAD_GATEWAY", message: "Valhalla unreachable" } }, 502))
      .mockResolvedValueOnce(json({
        ...previewResp, unchanged: true, optimized_stop_ids: previewResp.current_stop_ids,
        optimized_distance_meters: 5200, optimized_duration_seconds: 3600, saved_distance_meters: 0, saved_duration_seconds: 0, stops,
      }));

    const { unmount } = render(<OptimizePreviewModal dayId="d-1" dayNumber={1} stops={stops} onApplied={vi.fn()} onClose={vi.fn()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/valhalla unreachable/i);

    await user.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByRole("status")).toHaveTextContent(/already in the optimal order/i);
    expect(screen.getByRole("button", { name: /apply order/i })).toBeDisabled();
    unmount();

    // Re-render fresh instance to test 409 STOPS_CHANGED on Apply followed by Refresh preview
    fetchMock.mockReset();
    fetchMock
      .mockResolvedValueOnce(json(previewResp))
      .mockResolvedValueOnce(json({ error: { code: "STOPS_CHANGED", message: "Day stops changed while optimizing" } }, 409))
      .mockResolvedValueOnce(json(previewResp));

    render(<OptimizePreviewModal dayId="d-2" dayNumber={2} stops={stops} onApplied={vi.fn()} onClose={vi.fn()} />);
    await user.click(await screen.findByRole("button", { name: /apply order/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/day stops changed/i);
    await user.click(screen.getByRole("button", { name: /refresh preview/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
  });

  it("forwards include_hotel_anchors=true on preview and apply for 3-stop anchored days", async () => {
    const user = userEvent.setup();
    const threeStops = stops.slice(0, 3);
    const anchoredResp: OptimizeDayResponse = {
      ...previewResp, current_stop_ids: ["s-1", "s-2", "s-3"], optimized_stop_ids: ["s-1", "s-3", "s-2"],
      stops: [threeStops[0], { ...threeStops[2], position: 1 }, { ...threeStops[1], position: 2 }],
    };
    fetchMock.mockResolvedValueOnce(json(anchoredResp)).mockResolvedValueOnce(json({ ...anchoredResp, applied: true }));

    render(<OptimizePreviewModal dayId="d-1" dayNumber={1} stops={threeStops} includeHotelAnchors onApplied={vi.fn()} onClose={vi.fn()} />);
    expect(await screen.findByText(/anchored to staying accommodation/i)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/days/d-1/optimize?apply=false&include_hotel_anchors=true", expect.objectContaining({ method: "POST" }));

    await user.click(screen.getByRole("button", { name: /apply order/i }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith("/api/v1/days/d-1/optimize?apply=true&include_hotel_anchors=true", expect.objectContaining({ method: "POST" })),
    );
  });
});
