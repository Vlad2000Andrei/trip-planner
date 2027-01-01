import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Place } from "../api/places";
import { ShortlistPanel } from "./ShortlistPanel";

const samplePlaces: Place[] = [
  {
    id: "p-1", trip_id: "t-1", name: "Weekenders Coffee", category: "coffee", priority: "must_do", status: "shortlist",
    lat: 35.006, lng: 135.763, address: "560 Honeyanocho", neighborhood: "Nakagyo",
    url: "https://weekenders.example.com", estimated_duration_min: 30, tags: ["espresso", "courtyard"],
    notes: "Hidden behind a parking lot.", scheduled_days: [], created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: "p-2", trip_id: "t-1", name: "Nishiki Market", category: "food", priority: "idea", status: "visited",
    lat: 35.005, lng: 135.7649, address: null, neighborhood: "Downtown",
    url: "javascript:alert(1)", estimated_duration_min: 90, tags: ["snacks"], notes: "Try soy milk donuts",
    scheduled_days: [{ day_id: "d-1", date: "2099-10-12", day_number: 1, stop_id: "s-1" }],
    created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
  },
];

describe("ShortlistPanel", () => {
  it("renders cards with badges, chips, tags, notes, duration, and safe external links", () => {
    render(<ShortlistPanel places={samplePlaces} selectedPlaceId="p-1" onAddPlace={vi.fn()} onEditPlace={vi.fn()} onDeletePlace={vi.fn().mockResolvedValue(undefined)} onSelectPlace={vi.fn()} />);
    const list = screen.getByRole("list");
    expect(screen.getByText(/2 saved places/i)).toBeInTheDocument();
    for (const txt of ["Unscheduled", "Day 1", "Must-Do", "Visited", "espresso", "30m", "1h 30m"]) {
      expect(within(list).getByText(txt)).toBeInTheDocument();
    }
    expect(within(list).getByText(/hidden behind a parking lot/i)).toBeInTheDocument();
    const safeLink = screen.getByRole("link", { name: /website/i });
    expect(safeLink).toHaveAttribute("href", "https://weekenders.example.com");
    expect(safeLink).toHaveAttribute("target", "_blank");
    expect(safeLink).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.queryAllByRole("link")).toHaveLength(1);
  });

  it("filters across category, priority, status, unscheduledOnly, and keyword with clear action", async () => {
    const user = userEvent.setup();
    render(<ShortlistPanel places={samplePlaces} onAddPlace={vi.fn()} onEditPlace={vi.fn()} onDeletePlace={vi.fn().mockResolvedValue(undefined)} />);

    await user.click(screen.getByRole("button", { name: "Food" }));
    expect(screen.queryByText("Weekenders Coffee")).not.toBeInTheDocument();
    expect(screen.getByText("Nishiki Market")).toBeInTheDocument();

    await user.click(screen.getByLabelText(/unscheduled only/i));
    expect(screen.getByText(/no places match/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /clear filters/i }));
    expect(screen.getByText("Weekenders Coffee")).toBeInTheDocument();
    expect(screen.getByText("Nishiki Market")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText(/filter by priority/i), "must_do");
    expect(screen.getByText("Weekenders Coffee")).toBeInTheDocument();
    expect(screen.queryByText("Nishiki Market")).not.toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText(/filter by priority/i), "all");
    await user.selectOptions(screen.getByLabelText(/filter by status/i), "visited");
    expect(screen.getByText("Nishiki Market")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText(/filter by status/i), "all");
    await user.type(screen.getByLabelText(/search places/i), "courtyard");
    expect(screen.getByText("Weekenders Coffee")).toBeInTheDocument();
    expect(screen.queryByText("Nishiki Market")).not.toBeInTheDocument();
  });

  it("handles Focus, Edit, empty state Add, and Delete confirmation with async errors", async () => {
    const user = userEvent.setup();
    const [onSelect, onEdit, onAdd] = [vi.fn(), vi.fn(), vi.fn()];
    const onDelete = vi.fn().mockRejectedValueOnce(new Error("Delete failed")).mockResolvedValueOnce(undefined);
    const { rerender } = render(<ShortlistPanel places={[]} onAddPlace={onAdd} onEditPlace={onEdit} onDeletePlace={onDelete} />);
    expect(screen.getByText(/no saved places yet/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /add your first place/i }));
    expect(onAdd).toHaveBeenCalledTimes(1);

    rerender(<ShortlistPanel places={samplePlaces} onAddPlace={onAdd} onEditPlace={onEdit} onDeletePlace={onDelete} onSelectPlace={onSelect} />);
    await user.click(screen.getByRole("button", { name: /focus weekenders coffee/i }));
    expect(onSelect).toHaveBeenCalledWith(samplePlaces[0]);
    await user.click(screen.getByRole("button", { name: /edit weekenders coffee/i }));
    expect(onEdit).toHaveBeenCalledWith(samplePlaces[0]);

    await user.click(screen.getByRole("button", { name: /delete weekenders coffee/i }));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /delete weekenders coffee/i }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: /delete place/i }));
    expect(await screen.findByText(/delete failed/i)).toBeInTheDocument();

    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: /delete place/i }));
    expect(onDelete).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("shows live distance badges (incl. 0 m) and toggles Sort by Distance when userCoords is active", async () => {
    const user = userEvent.setup();
    const invalidCoordPlace: Place = { ...samplePlaces[1]!, id: "p-3", name: "Unlocated Spot", lat: Number.NaN, lng: 135.7 };
    const listPlaces = [samplePlaces[0]!, samplePlaces[1]!, invalidCoordPlace];
    const origin = { lat: samplePlaces[1]!.lat, lng: samplePlaces[1]!.lng };

    const { rerender } = render(
      <ShortlistPanel places={listPlaces} userCoords={null} onAddPlace={vi.fn()} onEditPlace={vi.fn()} onDeletePlace={vi.fn().mockResolvedValue(undefined)} />,
    );
    expect(screen.queryByRole("button", { name: /sort by distance/i })).not.toBeInTheDocument();
    expect(screen.queryByTestId("distance-badge-p-1")).not.toBeInTheDocument();

    rerender(<ShortlistPanel places={listPlaces} userCoords={origin} onAddPlace={vi.fn()} onEditPlace={vi.fn()} onDeletePlace={vi.fn().mockResolvedValue(undefined)} />);
    const sortBtn = screen.getByRole("button", { name: /sort by distance/i });
    expect(sortBtn).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByTestId("distance-badge-p-2")).toHaveTextContent("0 m");
    expect(screen.getByTestId("distance-badge-p-1")).toHaveTextContent(/\d+ m/);
    expect(screen.queryByTestId("distance-badge-p-3")).not.toBeInTheDocument();

    const itemOrder = () => screen.getAllByRole("listitem").map((li) => li.dataset.placeId);
    expect(itemOrder()).toEqual(["p-1", "p-2", "p-3"]);

    await user.click(sortBtn);
    expect(sortBtn).toHaveAttribute("aria-pressed", "true");
    expect(itemOrder()).toEqual(["p-2", "p-1", "p-3"]);

    await user.click(sortBtn);
    expect(sortBtn).toHaveAttribute("aria-pressed", "false");
    expect(itemOrder()).toEqual(["p-1", "p-2", "p-3"]);
  });
});
