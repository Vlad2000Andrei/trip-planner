import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { DayRouteLeg, DayStop } from "../api/days";
import { LegConnector } from "./LegConnector";

const ts = "2026-05-01T00:00:00Z";
const mkStop = (id: string, name: string, travelModeToNext: DayStop["travel_mode_to_next"] = null): DayStop => ({
  id, day_id: "d-1", place_id: `p-${id}`, position: 0, start_time: null, duration_min: null, travel_mode_to_next: travelModeToNext, notes: null, created_at: ts, updated_at: ts,
  place: { id: `p-${id}`, trip_id: "t-1", name, category: "food", priority: "idea", status: "shortlist", lat: 35.005, lng: 135.7649, address: null, neighborhood: null, url: null, estimated_duration_min: 45, tags: [], notes: null, created_at: ts, updated_at: ts },
});
const walkLeg: DayRouteLeg = {
  from_stop_id: "s-1", to_stop_id: "s-2", mode: "walk", provider: "valhalla", is_estimate: false, distance_meters: 850, duration_seconds: 660,
  geometry_geojson: { type: "LineString", coordinates: [[135.7649, 35.005], [135.763, 35.006]] }, external_maps_url: "https://www.google.com/maps/dir/?api=1&travelmode=walking",
};
const transitLeg: DayRouteLeg = {
  ...walkLeg, mode: "transit", provider: "estimate", is_estimate: true, distance_meters: 3400, duration_seconds: 900,
  external_maps_url: "https://www.google.com/maps/dir/?api=1&travelmode=transit",
};

describe("LegConnector", () => {
  it("renders leg distance/duration without Est. or transit link for exact walk leg", () => {
    render(<LegConnector fromStop={mkStop("s-1", "Nishiki Market")} toStop={mkStop("s-2", "Weekenders Coffee")} dayDefaultMode="walk" leg={walkLeg} onChangeMode={vi.fn()} />);
    expect(screen.getByText(/walk · 11 min · 850 m/i)).toBeInTheDocument();
    expect(screen.queryByText("Est.")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /transit in google maps/i })).not.toBeInTheDocument();
  });

  it("renders Est. badge and safe Google Maps transit link only when leg and effective mode are transit", () => {
    const { rerender } = render(<LegConnector fromStop={mkStop("s-1", "Nishiki Market", "transit")} toStop={mkStop("s-2", "Kiyomizu-dera")} dayDefaultMode="walk" leg={transitLeg} onChangeMode={vi.fn()} />);
    expect(screen.getByText(/transit · 15 min · 3\.4 km/i)).toBeInTheDocument();
    expect(screen.getByText("Est.")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /transit in google maps/i });
    expect(link).toHaveAttribute("href", transitLeg.external_maps_url);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");

    rerender(<LegConnector fromStop={mkStop("s-1", "Nishiki Market", "transit")} toStop={mkStop("s-2", "Kiyomizu-dera")} dayDefaultMode="walk" leg={walkLeg} onChangeMode={vi.fn()} />);
    expect(screen.queryByRole("link", { name: /transit in google maps/i })).not.toBeInTheDocument();
  });

  it("allows per-leg mode override (including null clear) and shows inline error on failure", async () => {
    const user = userEvent.setup();
    const onChangeMode = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("Save failed"));
    render(<LegConnector fromStop={mkStop("s-1", "Nishiki Market", "drive")} toStop={mkStop("s-2", "Weekenders Coffee")} dayDefaultMode="walk" leg={{ ...walkLeg, mode: "drive" }} onChangeMode={onChangeMode} />);
    const select = screen.getByLabelText(/travel mode from nishiki market to weekenders coffee/i);
    await user.selectOptions(select, "");
    expect(onChangeMode).toHaveBeenCalledWith("s-1", null);
    await user.selectOptions(select, "transit");
    expect(onChangeMode).toHaveBeenCalledWith("s-1", "transit");
    expect(await screen.findByRole("alert")).toHaveTextContent(/save failed/i);
  });
});
