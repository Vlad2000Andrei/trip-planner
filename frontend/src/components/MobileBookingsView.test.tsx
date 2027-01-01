import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Accommodation, Transport } from "../api/logistics";
import { MobileBookingsView } from "./MobileBookingsView";

const ts = "2026-05-01T00:00:00Z";
const stays: Accommodation[] = [
  {
    id: "stay-2", trip_id: "t-1", name: "Ungeocoded Machiya", address: "1234567890-Very-Long-Unbroken-Street-Address-Without-Spaces-In-Kyoto",
    lat: null, lng: null, check_in_date: "2099-10-15", check_in_time: "16:00", check_out_date: "2099-10-17", check_out_time: "10:00",
    booking_ref: "CONFIRMATION-REF-1234567890-ABCDEFGHIJKLMNOPQRSTUVWXYZ", url: "javascript:alert(1)", notes: "Keybox 4421", created_at: ts, updated_at: ts,
  },
  {
    id: "stay-1", trip_id: "t-1", name: "Hotel Kanra Kyoto", address: "190 Kitamachi, Shimogyo", lat: 34.9912, lng: 135.7591,
    check_in_date: "2099-10-12", check_in_time: "15:00", check_out_date: "2099-10-15", check_out_time: "11:00",
    booking_ref: "KANRA-99", url: "https://hotelkanra.jp", notes: null, created_at: ts, updated_at: ts,
  },
];

const transports: Transport[] = [
  {
    id: "tr-2", trip_id: "t-1", mode: "bus", title: "Airport Limousine", carrier: "Keihan", reference_number: null,
    booking_ref: null, departure_location: "KIX T1", departure_lat: null, departure_lng: null,
    arrival_location: "Kyoto Station", arrival_lat: null, arrival_lng: null,
    departure_date: "2099-10-12", departure_time: "16:30", arrival_date: "2099-10-12", arrival_time: "18:00", notes: "Bay 8", created_at: ts, updated_at: ts,
  },
  {
    id: "tr-1", trip_id: "t-1", mode: "train", title: "Nozomi 23", carrier: "JR Central", reference_number: "Car 7",
    booking_ref: "PNR-778899", departure_location: "Tokyo Station", departure_lat: 35.6812, departure_lng: 139.7671,
    arrival_location: "Kyoto Station", arrival_lat: 34.9858, arrival_lng: 135.7588,
    departure_date: "2099-10-12", departure_time: "09:00", arrival_date: "2099-10-12", arrival_time: "11:15", notes: null, created_at: ts, updated_at: ts,
  },
  {
    id: "tr-3", trip_id: "t-1", mode: "ferry", title: "Miyajima Ferry", carrier: "JR West", reference_number: null,
    booking_ref: "FRY-1", departure_location: "Miyajimaguchi Pier", departure_lat: 34.3125, departure_lng: 132.3026,
    arrival_location: "Miyajima Pier", arrival_lat: null, arrival_lng: null,
    departure_date: "2099-10-14", departure_time: "10:00", arrival_date: "2099-10-14", arrival_time: "10:10", notes: null, created_at: ts, updated_at: ts,
  },
];

describe("MobileBookingsView", () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it("renders unified empty state when both stays and transports are empty", () => {
    render(<MobileBookingsView accommodations={[]} transports={[]} />);
    expect(screen.getByRole("heading", { name: /^bookings$/i })).toBeInTheDocument();
    expect(screen.getByText(/no bookings added yet/i)).toBeInTheDocument();
  });

  it("renders chronological stays & transports with >=44px copy buttons, wrapping classes, safe links, and Maps deep-links", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });

    render(<MobileBookingsView accommodations={stays} transports={transports} />);

    expect(screen.getAllByRole("heading", { level: 4 }).map((h) => h.textContent)).toEqual([
      "Hotel Kanra Kyoto", "Ungeocoded Machiya", "Nozomi 23", "Airport Limousine", "Miyajima Ferry",
    ]);

    const geocodedStay = screen.getByText("Hotel Kanra Kyoto").closest("li")!;
    expect(within(geocodedStay).getByText(/oct 12 – oct 15, 2099 · 3 nights/i)).toBeInTheDocument();
    expect(within(geocodedStay).getByText(/check-in 15:00 · check-out 11:00/i)).toBeInTheDocument();
    const bookingLink = within(geocodedStay).getByRole("link", { name: /booking link/i });
    expect(bookingLink).toHaveAttribute("href", "https://hotelkanra.jp");
    expect(bookingLink).toHaveAttribute("rel", "noopener noreferrer");
    expect(bookingLink.className).toContain("min-h-[44px]");
    expect(bookingLink.className).toContain("min-w-[44px]");

    const stayGoogle = within(geocodedStay).getByRole("link", { name: /open hotel kanra kyoto in google maps/i });
    const stayApple = within(geocodedStay).getByRole("link", { name: /open hotel kanra kyoto in apple maps/i });
    expect(stayGoogle).toHaveAttribute("target", "_blank");
    expect(stayGoogle).toHaveAttribute("rel", "noopener noreferrer");
    expect(stayGoogle.getAttribute("href")).toContain("34.991200%2C135.759100");
    expect(stayApple.getAttribute("href")).toContain("ll=34.991200%2C135.759100");

    const copyStayBtn = within(geocodedStay).getByRole("button", { name: /copy booking reference for hotel kanra kyoto/i });
    expect(copyStayBtn.className).toContain("min-h-[44px]");
    await user.click(copyStayBtn);
    expect(writeText).toHaveBeenCalledWith("KANRA-99");
    expect(within(geocodedStay).getByRole("button", { name: /^copied$/i })).toHaveTextContent("Copied");

    const ungeocodedStay = screen.getByText("Ungeocoded Machiya").closest("li")!;
    expect(within(ungeocodedStay).getByText("Ungeocoded")).toBeInTheDocument();
    expect(within(ungeocodedStay).queryByRole("link", { name: /google maps|apple maps|booking link/i })).not.toBeInTheDocument();
    expect(within(ungeocodedStay).getByText(/very-long-unbroken/i).className).toContain("break-all");
    const longCopyBtn = within(ungeocodedStay).getByRole("button", { name: /copy booking reference for ungeocoded machiya/i });
    expect(longCopyBtn.className).toContain("max-w-full");
    expect(longCopyBtn.querySelector("span")?.className).toContain("break-all");

    const trainCard = screen.getByText("Nozomi 23").closest("li")!;
    expect(within(trainCard).getByText("JR Central · Car 7")).toBeInTheDocument();
    expect(within(trainCard).getByRole("link", { name: /open nozomi 23 departure in google maps/i })).toBeInTheDocument();
    expect(within(trainCard).getByRole("link", { name: /open nozomi 23 arrival in apple maps/i })).toBeInTheDocument();
    await user.click(within(trainCard).getByRole("button", { name: /copy booking reference for nozomi 23/i }));
    expect(writeText).toHaveBeenCalledWith("PNR-778899");
    expect(within(trainCard).getByRole("button", { name: /^copied$/i })).toBeInTheDocument();

    const busCard = screen.getByText("Airport Limousine").closest("li")!;
    expect(within(busCard).getByText("Ungeocoded")).toBeInTheDocument();
    expect(within(busCard).queryByRole("link", { name: /maps/i })).not.toBeInTheDocument();

    const ferryCard = screen.getByText("Miyajima Ferry").closest("li")!;
    expect(within(ferryCard).queryByText("Ungeocoded")).not.toBeInTheDocument();
    expect(within(ferryCard).getByRole("link", { name: /open miyajima ferry departure in google maps/i })).toBeInTheDocument();
    expect(within(ferryCard).queryByRole("link", { name: /arrival/i })).not.toBeInTheDocument();
  });

  it("renders independent section loading, error retry, and single-section empty states", async () => {
    const user = userEvent.setup();
    const onRetryStays = vi.fn();
    const onRetryTransports = vi.fn();

    const { rerender } = render(
      <MobileBookingsView accommodations={[]} transports={[transports[1]!]} staysLoading transportsLoading={false} />,
    );
    expect(screen.getByRole("status", { name: /loading accommodations/i })).toBeInTheDocument();
    expect(screen.getByText("Nozomi 23")).toBeInTheDocument();

    rerender(
      <MobileBookingsView
        accommodations={[]} transports={[]}
        staysError="Stays unavailable" onRetryStays={onRetryStays}
        transportsError="Transports unavailable" onRetryTransports={onRetryTransports}
      />,
    );
    const alerts = screen.getAllByRole("alert");
    expect(alerts).toHaveLength(2);
    const retryButtons = screen.getAllByRole("button", { name: /retry/i });
    expect(retryButtons[0]!.className).toContain("min-h-[44px]");
    await user.click(retryButtons[0]!);
    await user.click(retryButtons[1]!);
    expect(onRetryStays).toHaveBeenCalledTimes(1);
    expect(onRetryTransports).toHaveBeenCalledTimes(1);

    rerender(<MobileBookingsView accommodations={[stays[1]!]} transports={[]} />);
    expect(screen.getByText("Hotel Kanra Kyoto")).toBeInTheDocument();
    expect(screen.getByText(/no transports added yet/i)).toBeInTheDocument();
  });
});
