import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TripSummary } from "../api/trips";
import { TripsHome, type TripsHomeProps } from "./TripsHome";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const makeTrip = (overrides: Partial<TripSummary>): TripSummary => ({
  id: "id-default",
  title: "Trip",
  description: null,
  start_date: null,
  end_date: null,
  center_lat: null,
  center_lng: null,
  default_zoom: 12,
  status: "draft",
  day_count: 0,
  place_count: 0,
  accommodation_count: 0,
  transport_count: 0,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  ...overrides,
});

const renderTripsHome = (props: TripsHomeProps = {}) =>
  render(
    <MemoryRouter>
      <TripsHome {...props} />
    </MemoryRouter>,
  );

describe("TripsHome", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => vi.stubGlobal("fetch", fetchMock));
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("renders loading state and aborts request on unmount", () => {
    let signal: AbortSignal | undefined;
    fetchMock.mockImplementation((_url, init) => {
      signal = init?.signal ?? undefined;
      return new Promise<Response>(() => {});
    });
    const { unmount } = renderTripsHome();
    expect(screen.getByRole("status", { name: /loading trips/i })).toBeInTheDocument();
    expect(signal?.aborted).toBe(false);
    unmount();
    expect(signal?.aborted).toBe(true);
  });

  it("renders grouped Upcoming, Draft, and Past sections with counts and card details", async () => {
    const trips: TripSummary[] = [
      makeTrip({ id: "t-up", title: "Kyoto Autumn", start_date: "2099-10-12", end_date: "2099-10-18", status: "upcoming", day_count: 7, place_count: 14, accommodation_count: 2, transport_count: 3 }),
      makeTrip({ id: "t-draft", title: "Lisbon Ideas", status: "draft", place_count: 5 }),
      makeTrip({ id: "t-past", title: "Rome Spring", start_date: "2022-04-01", end_date: "2022-04-05", status: "past", day_count: 5, place_count: 10, accommodation_count: 1, transport_count: 2 }),
    ];
    fetchMock.mockResolvedValue(json(trips));
    renderTripsHome();

    const upcoming = await screen.findByRole("region", { name: /upcoming/i });
    expect(within(upcoming).getByText("1")).toBeInTheDocument();
    expect(within(upcoming).getByRole("link", { name: /kyoto autumn/i })).toHaveAttribute("href", "/trips/t-up");
    expect(within(upcoming).getByText(/7 days/i)).toBeInTheDocument();
    expect(within(upcoming).getByText(/14 places/i)).toBeInTheDocument();
    expect(within(upcoming).getByText(/2 stays/i)).toBeInTheDocument();
    expect(within(upcoming).getByText(/3 transports/i)).toBeInTheDocument();

    const draft = screen.getByRole("region", { name: /draft/i });
    expect(within(draft).getByText("1")).toBeInTheDocument();
    expect(within(draft).getByRole("link", { name: /lisbon ideas/i })).toBeInTheDocument();

    const past = screen.getByRole("region", { name: /past/i });
    expect(within(past).getByText("1")).toBeInTheDocument();
    expect(within(past).getByRole("link", { name: /rome spring/i })).toBeInTheDocument();
  });

  it("renders empty state inviting first trip creation and triggers CTA", async () => {
    const user = userEvent.setup();
    const onCreateTrip = vi.fn();
    fetchMock.mockResolvedValue(json([]));
    renderTripsHome({ onCreateTrip });

    expect(await screen.findByRole("heading", { name: /no trips yet/i })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /create your first trip/i }));
    expect(onCreateTrip).toHaveBeenCalledTimes(1);
  });

  it("renders error alert on failure and recovers on retry", async () => {
    const user = userEvent.setup();
    fetchMock
      .mockResolvedValueOnce(json({ error: { code: "INTERNAL_ERROR", message: "Database locked" } }, 500))
      .mockResolvedValueOnce(json([]));
    renderTripsHome();

    expect(await screen.findByRole("alert")).toHaveTextContent(/database locked/i);
    await user.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByRole("heading", { name: /no trips yet/i })).toBeInTheDocument();
  });

  it("confirms before deleting a trip, guards Escape while deleting, and handles errors", async () => {
    const user = userEvent.setup();
    const kyoto = makeTrip({ id: "t-up", title: "Kyoto Autumn", start_date: "2099-10-12", end_date: "2099-10-18", status: "upcoming", day_count: 7 });
    let resolveDelete!: (res: Response) => void;
    fetchMock
      .mockResolvedValueOnce(json([kyoto]))
      .mockResolvedValueOnce(json({ error: { code: "INTERNAL_ERROR", message: "Delete failed" } }, 500))
      .mockImplementationOnce(() => new Promise<Response>((r) => { resolveDelete = r; }));

    renderTripsHome();

    await user.click(await screen.findByRole("button", { name: /delete kyoto autumn/i }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const dialog = screen.getByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: /cancel/i }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: /delete kyoto autumn/i }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: /delete trip/i }));
    await waitFor(() => {
      expect(within(screen.getByRole("alertdialog")).getByRole("alert")).toHaveTextContent(/delete failed/i);
    });

    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: /delete trip/i }));
    await user.keyboard("{Escape}");
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();

    resolveDelete(new Response(null, { status: 204 }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(screen.queryByRole("link", { name: /kyoto autumn/i })).not.toBeInTheDocument();
  });

  it("applies horizontal and bottom safe-area inset padding for standalone PWAs", async () => {
    fetchMock.mockResolvedValueOnce(json([]));
    const { container } = renderTripsHome();
    await screen.findByRole("heading", { name: /no trips yet/i });

    const scrollContainer = container.firstElementChild as HTMLElement;
    expect(scrollContainer.className).toContain("pl-[env(safe-area-inset-left)]");
    expect(scrollContainer.className).toContain("pr-[env(safe-area-inset-right)]");

    const innerContainer = scrollContainer.firstElementChild as HTMLElement;
    expect(innerContainer.className).toContain("pb-[calc(2rem+env(safe-area-inset-bottom))]");
  });
});
