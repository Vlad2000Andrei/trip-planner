import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Accommodation } from "../api/logistics";
import { LogisticsPanel } from "./LogisticsPanel";

const stays: Accommodation[] = [
  { id: "stay-2", trip_id: "t-1", name: "Ungeocoded Machiya", address: null, lat: null, lng: null, check_in_date: "2099-10-15", check_in_time: null, check_out_date: "2099-10-17", check_out_time: null, booking_ref: null, url: "javascript:alert(1)", notes: "Keybox code 4421", created_at: "t", updated_at: "t" },
  { id: "stay-1", trip_id: "t-1", name: "Hotel Kanra Kyoto", address: "190 Kitamachi", lat: 34.991, lng: 135.759, check_in_date: "2099-10-12", check_in_time: "15:00", check_out_date: "2099-10-15", check_out_time: "11:00", booking_ref: "KANRA-99", url: "https://hotelkanra.jp", notes: null, created_at: "t", updated_at: "t" },
];

describe("LogisticsPanel", () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it("renders empty state and Transports placeholder", async () => {
    const user = userEvent.setup();
    const onAddStay = vi.fn();
    render(<LogisticsPanel accommodations={[]} onAddStay={onAddStay} onEditStay={vi.fn()} onDeleteStay={vi.fn()} />);
    expect(screen.getByText(/no stays added yet/i)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /^transports$/i })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /add your first stay/i }));
    expect(onAddStay).toHaveBeenCalledTimes(1);
  });

  it("renders accommodations chronologically with CopyButton, safe links, map focus, and Ungeocoded chip", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const [onFocusStay, onEditStay] = [vi.fn(), vi.fn()];

    render(<LogisticsPanel accommodations={stays} onAddStay={vi.fn()} onEditStay={onEditStay} onDeleteStay={vi.fn()} onFocusStay={onFocusStay} />);
    expect(screen.getAllByRole("heading", { level: 4 }).map((h) => h.textContent)).toEqual(["Hotel Kanra Kyoto", "Ungeocoded Machiya"]);

    const first = screen.getByText("Hotel Kanra Kyoto").closest("li")!;
    expect(within(first).getByText("KANRA-99")).toBeInTheDocument();
    expect(within(first).getByRole("link", { name: /booking link/i })).toHaveAttribute("href", "https://hotelkanra.jp");
    await user.click(within(first).getByRole("button", { name: /copy booking reference/i }));
    expect(writeText).toHaveBeenCalledWith("KANRA-99");
    await user.click(within(first).getByRole("button", { name: /focus on map/i }));
    expect(onFocusStay).toHaveBeenCalledWith(stays[1]);
    await user.click(within(first).getByRole("button", { name: /edit hotel kanra kyoto/i }));
    expect(onEditStay).toHaveBeenCalledWith(stays[1]);

    const second = screen.getByText("Ungeocoded Machiya").closest("li")!;
    expect(within(second).getByText("Ungeocoded")).toBeInTheDocument();
    expect(within(second).queryByRole("button", { name: /focus on map/i })).not.toBeInTheDocument();
    expect(within(second).queryByRole("link")).not.toBeInTheDocument();
  });

  it("requires confirmation before deleting and surfaces delete errors", async () => {
    const user = userEvent.setup();
    const onDeleteStay = vi.fn().mockRejectedValueOnce(new Error("Delete failed")).mockResolvedValueOnce(undefined);
    render(<LogisticsPanel accommodations={[stays[1]]} onAddStay={vi.fn()} onEditStay={vi.fn()} onDeleteStay={onDeleteStay} />);

    await user.click(screen.getByRole("button", { name: /delete hotel kanra kyoto/i }));
    const dialog = screen.getByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: /delete stay/i }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Delete failed");
    await user.click(within(dialog).getByRole("button", { name: /delete stay/i }));
    expect(onDeleteStay).toHaveBeenCalledTimes(2);
  });
});
