import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { DayStop } from "../api/days";
import type { Place } from "../api/places";
import { PullShortlistModal } from "./PullShortlistModal";

const ts = "2026-05-01T00:00:00Z";
const mkPlace = (id: string, name: string, category: Place["category"], lat: number, lng: number, scheduled = false): Place => ({
  id, trip_id: "t-1", name, category, priority: "idea", status: "shortlist", lat, lng,
  address: null, neighborhood: category === "coffee" ? "Gion" : null, url: null, estimated_duration_min: 45, tags: [], notes: null, created_at: ts, updated_at: ts,
  scheduled_days: scheduled ? [{ day_id: "d-2", date: "2099-10-13", day_number: 2, stop_id: "s-9" }] : [],
});
const dayStops: DayStop[] = [{
  id: "s-1", day_id: "d-1", place_id: "p-stop", position: 0, start_time: "09:00", duration_min: 60, travel_mode_to_next: null, notes: null,
  created_at: ts, updated_at: ts, place: mkPlace("p-stop", "Nishiki Market", "food", 35.005, 135.7649, true),
}];
const places: Place[] = [mkPlace("p-far", "Arashiyama Bamboo", "activity", 35.017, 135.6713), mkPlace("p-near", "Weekenders Coffee", "coffee", 35.006, 135.763), mkPlace("p-sched", "Already Scheduled", "food", 35.0051, 135.765, true)];

describe("PullShortlistModal", () => {
  it("filters unscheduled places, defaults to proximity sort when day has stops, and filters by category/search", async () => {
    const user = userEvent.setup();
    render(<PullShortlistModal dayNumber={1} dayStops={dayStops} places={places} tripCenter={{ lat: 35.0116, lng: 135.7681 }} onAddPlaceToDay={vi.fn()} onClose={vi.fn()} />);

    const dialog = screen.getByRole("dialog", { name: /pull from shortlist/i });
    expect(within(dialog).queryByText("Already Scheduled")).not.toBeInTheDocument();
    const items = within(dialog).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("Weekenders Coffee");
    expect(items[0]).toHaveTextContent(/\d+ m/);
    expect(items[1]).toHaveTextContent("Arashiyama Bamboo");
    expect(items[1]).toHaveTextContent(/\d+\.\d+ km/);

    await user.click(within(dialog).getByRole("button", { name: "Coffee" }));
    expect(within(dialog).getAllByRole("listitem")).toHaveLength(1);
    await user.type(within(dialog).getByLabelText(/search unscheduled/i), "zzz");
    expect(within(dialog).getByText(/no unscheduled places match/i)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: /clear filters/i }));
    expect(within(dialog).getAllByRole("listitem")).toHaveLength(2);
  });

  it("falls back to alphabetical order when no coordinates exist", () => {
    render(<PullShortlistModal dayNumber={2} dayStops={[]} places={[mkPlace("p-b", "Zebra Bar", "drinks", 35, 135), mkPlace("p-a", "Alpha Cafe", "coffee", 35, 135)]} tripCenter={null} onAddPlaceToDay={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getAllByRole("listitem").map((el) => el.textContent)).toSatisfy(([a, b]: string[]) => a.includes("Alpha Cafe") && b.includes("Zebra Bar"));
  });

  it("prevents duplicate in-flight submissions, shows inline error on failure, and guards Escape", async () => {
    const user = userEvent.setup();
    let resolveAdd!: () => void;
    const onAddPlaceToDay = vi.fn().mockImplementationOnce(() => new Promise<void>((r) => { resolveAdd = r; })).mockRejectedValueOnce(new Error("Already scheduled on this day"));
    const onClose = vi.fn();
    render(<PullShortlistModal dayNumber={1} dayStops={dayStops} places={[places[1], places[0]]} onAddPlaceToDay={onAddPlaceToDay} onClose={onClose} />);

    const addNear = screen.getByRole("button", { name: /add weekenders coffee to day 1/i });
    await user.click(addNear);
    expect(onAddPlaceToDay).toHaveBeenCalledTimes(1);
    expect(addNear).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();

    resolveAdd();
    const addFar = await screen.findByRole("button", { name: /add arashiyama bamboo to day 1/i });
    expect(addFar).toBeEnabled();
    await user.click(addFar);
    expect(await screen.findByRole("alert")).toHaveTextContent(/already scheduled/i);
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
