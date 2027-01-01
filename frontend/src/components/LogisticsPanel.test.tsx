import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Accommodation, Transport } from "../api/logistics";
import { LogisticsPanel } from "./LogisticsPanel";

const stays: Accommodation[] = [
  { id: "stay-2", trip_id: "t-1", name: "Ungeocoded Machiya", address: null, lat: null, lng: null, check_in_date: "2099-10-15", check_in_time: null, check_out_date: "2099-10-17", check_out_time: null, booking_ref: null, url: "javascript:alert(1)", notes: "Keybox code 4421", created_at: "t", updated_at: "t" },
  { id: "stay-1", trip_id: "t-1", name: "Hotel Kanra Kyoto", address: "190 Kitamachi", lat: 34.991, lng: 135.759, check_in_date: "2099-10-12", check_in_time: "15:00", check_out_date: "2099-10-15", check_out_time: "11:00", booking_ref: "KANRA-99", url: "https://hotelkanra.jp", notes: null, created_at: "t", updated_at: "t" },
];

const transports: Transport[] = [
  { id: "tr-2", trip_id: "t-1", mode: "bus", title: "Airport Limousine", carrier: "Keihan", reference_number: null, booking_ref: null, departure_location: "KIX", departure_lat: null, departure_lng: null, arrival_location: "Kyoto Station", arrival_lat: null, arrival_lng: null, departure_date: "2099-10-12", departure_time: "16:30", arrival_date: "2099-10-12", arrival_time: "18:00", notes: "Bay 8", created_at: "t", updated_at: "t" },
  { id: "tr-1", trip_id: "t-1", mode: "train", title: "Tokyo → Kyoto Shinkansen", carrier: "JR Central", reference_number: "Nozomi 23", booking_ref: "PNR-77", departure_location: "Tokyo Station", departure_lat: 35.6812, departure_lng: 139.7671, arrival_location: "Kyoto Station", arrival_lat: 34.9858, arrival_lng: 135.7588, departure_date: "2099-10-12", departure_time: "09:00", arrival_date: "2099-10-12", arrival_time: "11:15", notes: null, created_at: "t", updated_at: "t" },
];

const baseProps = {
  accommodations: [] as Accommodation[], transports: [] as Transport[],
  onAddStay: vi.fn(), onEditStay: vi.fn(), onDeleteStay: vi.fn(),
  onAddTransport: vi.fn(), onEditTransport: vi.fn(), onDeleteTransport: vi.fn(),
};

describe("LogisticsPanel", () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it("renders empty states for both Accommodations and Transports", async () => {
    const user = userEvent.setup();
    const [onAddStay, onAddTransport] = [vi.fn(), vi.fn()];
    render(<LogisticsPanel {...baseProps} onAddStay={onAddStay} onAddTransport={onAddTransport} />);
    expect(screen.getByText(/no stays added yet/i)).toBeInTheDocument();
    expect(screen.getByText(/no transports added yet/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /add your first stay/i }));
    await user.click(screen.getByRole("button", { name: /add your first transport/i }));
    expect(onAddStay).toHaveBeenCalledTimes(1);
    expect(onAddTransport).toHaveBeenCalledTimes(1);
  });

  it("renders accommodations and transports chronologically with CopyButton, map focus, and Ungeocoded chips", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const [onFocusStay, onEditStay, onFocusTransport, onEditTransport] = [vi.fn(), vi.fn(), vi.fn(), vi.fn()];

    render(<LogisticsPanel {...baseProps} accommodations={stays} transports={transports} onEditStay={onEditStay} onFocusStay={onFocusStay} onEditTransport={onEditTransport} onFocusTransport={onFocusTransport} />);
    expect(screen.getAllByRole("heading", { level: 4 }).map((h) => h.textContent)).toEqual([
      "Hotel Kanra Kyoto", "Ungeocoded Machiya", "Tokyo → Kyoto Shinkansen", "Airport Limousine",
    ]);

    const stayCard = screen.getByText("Hotel Kanra Kyoto").closest("li")!;
    expect(within(stayCard).getByRole("link", { name: /booking link/i })).toHaveAttribute("href", "https://hotelkanra.jp");
    await user.click(within(stayCard).getByRole("button", { name: /copy booking reference/i }));
    expect(writeText).toHaveBeenCalledWith("KANRA-99");
    await user.click(within(stayCard).getByRole("button", { name: /focus on map/i }));
    expect(onFocusStay).toHaveBeenCalledWith(stays[1]);
    await user.click(within(stayCard).getByRole("button", { name: /edit hotel kanra kyoto/i }));
    expect(onEditStay).toHaveBeenCalledWith(stays[1]);

    const trCard = screen.getByText("Tokyo → Kyoto Shinkansen").closest("li")!;
    expect(within(trCard).getByText("Train")).toBeInTheDocument();
    expect(within(trCard).getByText("JR Central · Nozomi 23")).toBeInTheDocument();
    expect(within(trCard).getByText("Tokyo Station → Kyoto Station")).toBeInTheDocument();
    await user.click(within(trCard).getByRole("button", { name: /copy booking reference/i }));
    expect(writeText).toHaveBeenCalledWith("PNR-77");
    await user.click(within(trCard).getByRole("button", { name: /focus on map/i }));
    expect(onFocusTransport).toHaveBeenCalledWith(transports[1]);
    await user.click(within(trCard).getByRole("button", { name: /edit tokyo → kyoto shinkansen/i }));
    expect(onEditTransport).toHaveBeenCalledWith(transports[1]);

    const ungeocodedTr = screen.getByText("Airport Limousine").closest("li")!;
    expect(within(ungeocodedTr).getByText("Ungeocoded")).toBeInTheDocument();
    expect(within(ungeocodedTr).queryByRole("button", { name: /focus on map/i })).not.toBeInTheDocument();
  });

  it("requires confirmation before deleting stays or transports and renders independent section errors", async () => {
    const user = userEvent.setup();
    const onDeleteStay = vi.fn().mockRejectedValueOnce(new Error("Delete failed")).mockResolvedValueOnce(undefined);
    const onDeleteTransport = vi.fn().mockResolvedValue(undefined);
    const onRetryTransports = vi.fn();
    const { rerender } = render(<LogisticsPanel {...baseProps} accommodations={[stays[1]]} transports={[transports[1]]} onDeleteStay={onDeleteStay} onDeleteTransport={onDeleteTransport} />);

    await user.click(screen.getByRole("button", { name: /delete hotel kanra kyoto/i }));
    const stayDialog = screen.getByRole("alertdialog");
    await user.click(within(stayDialog).getByRole("button", { name: /delete stay/i }));
    expect(await within(stayDialog).findByRole("alert")).toHaveTextContent("Delete failed");
    await user.click(within(stayDialog).getByRole("button", { name: /delete stay/i }));
    expect(onDeleteStay).toHaveBeenCalledTimes(2);

    await user.click(screen.getByRole("button", { name: /delete tokyo → kyoto shinkansen/i }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: /delete transport/i }));
    expect(onDeleteTransport).toHaveBeenCalledWith(transports[1]);

    rerender(<LogisticsPanel {...baseProps} transportsError="Transports unavailable" onRetryTransports={onRetryTransports} />);
    expect(screen.queryByText(/no transports added yet/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /add transport/i })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: /retry/i }));
    expect(onRetryTransports).toHaveBeenCalledTimes(1);
  });
});
