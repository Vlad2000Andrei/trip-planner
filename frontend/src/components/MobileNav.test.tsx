import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { MobileNav } from "./MobileNav";

describe("MobileNav", () => {
  it("renders all 4 mobile tabs with >=44px touch targets and active state", async () => {
    const user = userEvent.setup();
    const onSelectTab = vi.fn();
    render(<MobileNav activeTab="today" onSelectTab={onSelectTab} />);

    const nav = screen.getByRole("navigation", { name: /mobile navigation/i });
    expect(nav.className).toContain("fixed");
    expect(nav.className).toContain("pb-[env(safe-area-inset-bottom)]");
    expect(nav.className).toContain("pl-[env(safe-area-inset-left)]");
    expect(nav.className).toContain("pr-[env(safe-area-inset-right)]");

    const labels = ["Today", "Map", "Shortlists", "Bookings"];
    for (const label of labels) {
      const btn = screen.getByRole("button", { name: label });
      expect(btn.className).toContain("min-h-[44px]");
      expect(btn.className).toContain("min-w-[44px]");
    }

    expect(screen.getByRole("button", { name: "Today" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("button", { name: "Map" })).not.toHaveAttribute("aria-current");

    await user.click(screen.getByRole("button", { name: "Shortlists" }));
    expect(onSelectTab).toHaveBeenCalledWith("shortlists");
  });
});
