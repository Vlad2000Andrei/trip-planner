import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { DayStop, DayWithStops } from "../api/days";
import { DayPlannerPanel } from "./DayPlannerPanel";

const ts = "2026-05-01T00:00:00Z";
const stopA: DayStop = {
  id: "s-1", day_id: "d-1", place_id: "p-1", position: 0, start_time: "09:00", duration_min: 60, travel_mode_to_next: "transit", notes: "Ticket ready", created_at: ts, updated_at: ts,
  place: { id: "p-1", trip_id: "t-1", name: "Nishiki Market", category: "food", priority: "must_do", status: "shortlist", lat: 35.005, lng: 135.7649, address: null, neighborhood: "Nakagyo", url: null, estimated_duration_min: 90, tags: [], notes: "Eat early", created_at: ts, updated_at: ts },
};
const stopB: DayStop = {
  ...stopA, id: "s-2", place_id: "p-2", position: 1, start_time: null, duration_min: null, travel_mode_to_next: null, notes: null,
  place: { ...stopA.place, id: "p-2", name: "Weekenders Coffee", category: "coffee", estimated_duration_min: 30, notes: null },
};
const days: DayWithStops[] = [
  { id: "d-1", trip_id: "t-1", date: "2099-10-12", day_number: 1, title: "Central Kyoto", default_travel_mode: "walk", notes: "Comfy shoes", stops: [stopA, stopB], staying_accommodations: [], check_out_accommodations: [], transports: [], created_at: ts, updated_at: ts },
  { id: "d-2", trip_id: "t-1", date: "2099-10-13", day_number: 2, title: null, default_travel_mode: "bike", notes: null, stops: [], staying_accommodations: [], check_out_accommodations: [], transports: [], created_at: ts, updated_at: ts },
];

describe("DayPlannerPanel", () => {
  it("renders draft empty state when trip has no days", () => {
    render(<DayPlannerPanel days={[]} activeDayId={null} onSelectDay={vi.fn()} onUpdateDay={vi.fn()} onUpdateStop={vi.fn()} onRemoveStop={vi.fn()} onReorderStops={vi.fn()} />);
    expect(screen.getByText(/no trip dates set yet/i)).toBeInTheDocument();
  });

  it("renders day tabs, switches days, and updates day travel mode and metadata", async () => {
    const user = userEvent.setup();
    const onSelectDay = vi.fn();
    const onUpdateDay = vi.fn().mockResolvedValue(undefined);
    const { rerender } = render(<DayPlannerPanel days={days} activeDayId="d-1" onSelectDay={onSelectDay} onUpdateDay={onUpdateDay} onUpdateStop={vi.fn()} onRemoveStop={vi.fn()} onReorderStops={vi.fn()} />);

    expect(screen.getByRole("tab", { name: /day 1/i })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Nishiki Market")).toBeInTheDocument();
    expect(screen.getByText("Flexible")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText(/default travel mode/i), "drive");
    expect(onUpdateDay).toHaveBeenCalledWith("d-1", { default_travel_mode: "drive" });

    const titleInput = screen.getByLabelText(/day title/i);
    await user.clear(titleInput);
    await user.type(titleInput, "Gion Walk");
    await user.click(screen.getByRole("button", { name: /save day/i }));
    expect(onUpdateDay).toHaveBeenCalledWith("d-1", { title: "Gion Walk", notes: "Comfy shoes" });

    await user.click(screen.getByRole("tab", { name: /day 2/i }));
    expect(onSelectDay).toHaveBeenCalledWith("d-2");
    rerender(<DayPlannerPanel days={days} activeDayId="d-2" onSelectDay={onSelectDay} onUpdateDay={onUpdateDay} onUpdateStop={vi.fn()} onRemoveStop={vi.fn()} onReorderStops={vi.fn()} />);
    expect(screen.getByText(/no stops scheduled for day 2/i)).toBeInTheDocument();
  });

  it("edits, clears overrides, focuses, and removes a stop", async () => {
    const user = userEvent.setup();
    const [onUpdateStop, onRemoveStop, onSelectPlace] = [vi.fn().mockResolvedValue(undefined), vi.fn().mockResolvedValue(undefined), vi.fn()];
    render(<DayPlannerPanel days={days} activeDayId="d-1" onSelectDay={vi.fn()} onSelectPlace={onSelectPlace} onUpdateDay={vi.fn()} onUpdateStop={onUpdateStop} onRemoveStop={onRemoveStop} onReorderStops={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: /focus nishiki market/i }));
    expect(onSelectPlace).toHaveBeenCalledWith("p-1");

    await user.click(screen.getByRole("button", { name: /edit nishiki market/i }));
    const card = screen.getByText("Nishiki Market").closest("li")!;
    await user.clear(within(card).getByLabelText(/start time/i));
    await user.clear(within(card).getByLabelText(/duration/i));
    await user.selectOptions(within(card).getByLabelText(/travel mode to next/i), "");
    await user.clear(within(card).getByLabelText(/stop notes/i));
    await user.click(within(card).getByRole("button", { name: /^save$/i }));
    expect(onUpdateStop).toHaveBeenCalledWith("s-1", { start_time: null, duration_min: null, travel_mode_to_next: null, notes: null });

    await user.click(screen.getByRole("button", { name: /remove weekenders coffee from day/i }));
    expect(onRemoveStop).toHaveBeenCalledWith(stopB);
  });

  it("reorders stops via keyboard sensors and shows alert toast when reorder fails", async () => {
    const user = userEvent.setup();
    const onReorderStops = vi.fn().mockRejectedValueOnce(new Error("Reorder failed"));
    const rectSpy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const li = this.closest("li");
      const idx = li?.parentElement ? Array.from(li.parentElement.children).indexOf(li) : 0;
      const top = Math.max(0, idx) * 100;
      return { top, bottom: top + 80, left: 0, right: 300, width: 300, height: 80, x: 0, y: top, toJSON: () => ({}) };
    });
    try {
      render(<DayPlannerPanel days={days} activeDayId="d-1" onSelectDay={vi.fn()} onUpdateDay={vi.fn()} onUpdateStop={vi.fn()} onRemoveStop={vi.fn()} onReorderStops={onReorderStops} />);
      const handle = screen.getByRole("button", { name: /reorder nishiki market/i });
      handle.focus();
      await user.keyboard(" {ArrowDown} ");
      expect(onReorderStops).toHaveBeenCalledWith("d-1", [expect.objectContaining({ id: "s-2", position: 0 }), expect.objectContaining({ id: "s-1", position: 1 })]);
      expect(await screen.findByRole("alert")).toHaveTextContent(/reorder failed/i);
    } finally {
      rectSpy.mockRestore();
    }
  });

  it("disables Edit/Remove during pending reorder and disables drag handle during pending remove", async () => {
    const user = userEvent.setup();
    let resolveReorder!: () => void;
    let resolveRemove!: () => void;
    const onReorderStops = vi.fn(() => new Promise<void>((r) => { resolveReorder = r; }));
    const onRemoveStop = vi.fn(() => new Promise<void>((r) => { resolveRemove = r; }));
    const rectSpy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const li = this.closest("li");
      const idx = li?.parentElement ? Array.from(li.parentElement.children).indexOf(li) : 0;
      const top = Math.max(0, idx) * 100;
      return { top, bottom: top + 80, left: 0, right: 300, width: 300, height: 80, x: 0, y: top, toJSON: () => ({}) };
    });
    try {
      render(<DayPlannerPanel days={days} activeDayId="d-1" onSelectDay={vi.fn()} onUpdateDay={vi.fn()} onUpdateStop={vi.fn()} onRemoveStop={onRemoveStop} onReorderStops={onReorderStops} />);
      const handle = screen.getByRole("button", { name: /reorder nishiki market/i });
      handle.focus();
      await user.keyboard(" {ArrowDown} ");
      expect(screen.getByRole("button", { name: /edit nishiki market/i })).toBeDisabled();
      expect(screen.getByRole("button", { name: /remove nishiki market from day/i })).toBeDisabled();
      resolveReorder();
      expect(await screen.findByRole("button", { name: /edit nishiki market/i })).toBeEnabled();

      await user.click(screen.getByRole("button", { name: /remove nishiki market from day/i }));
      expect(screen.getByRole("button", { name: /reorder weekenders coffee/i })).toBeDisabled();
      resolveRemove();
      expect(await screen.findByRole("button", { name: /reorder weekenders coffee/i })).toBeEnabled();
    } finally {
      rectSpy.mockRestore();
    }
  });

  it("disables Optimize Day Order with helper text when < 3 stops and enables it when >= 3 stops", async () => {
    const user = userEvent.setup();
    const onOptimizeDay = vi.fn();
    const { rerender } = render(<DayPlannerPanel days={days} activeDayId="d-1" onSelectDay={vi.fn()} onUpdateDay={vi.fn()} onUpdateStop={vi.fn()} onRemoveStop={vi.fn()} onReorderStops={vi.fn()} onOptimizeDay={onOptimizeDay} />);

    expect(screen.getByRole("button", { name: /optimize day order/i })).toBeDisabled();
    expect(screen.getByText(/add at least 3 stops to optimize route order/i)).toBeInTheDocument();

    const stopC: DayStop = { ...stopB, id: "s-3", place_id: "p-3", position: 2, place: { ...stopB.place, id: "p-3", name: "Kiyomizu-dera" } };
    const threeStopDays = [{ ...days[0], stops: [stopA, stopB, stopC] }, days[1]];
    rerender(<DayPlannerPanel days={threeStopDays} activeDayId="d-1" onSelectDay={vi.fn()} onUpdateDay={vi.fn()} onUpdateStop={vi.fn()} onRemoveStop={vi.fn()} onReorderStops={vi.fn()} onOptimizeDay={onOptimizeDay} />);

    const optBtn = screen.getByRole("button", { name: /optimize day order/i });
    expect(optBtn).toBeEnabled();
    expect(screen.queryByText(/add at least 3 stops to optimize route order/i)).not.toBeInTheDocument();
    await user.click(optBtn);
    expect(onOptimizeDay).toHaveBeenCalledTimes(1);
  });
});
