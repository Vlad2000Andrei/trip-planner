import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CopyButton } from "./CopyButton";

describe("CopyButton", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it("copies via navigator.clipboard.writeText and resets feedback after timeout", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    render(<CopyButton text="PNR-9988" timeoutMs={1500} />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /copy/i })); });
    expect(writeText).toHaveBeenCalledWith("PNR-9988");
    expect(screen.getByRole("button", { name: /copied/i })).toHaveTextContent("Copied");
    act(() => { vi.advanceTimersByTime(1500); });
    expect(screen.getByRole("button", { name: /copy/i })).toHaveTextContent("Copy");
  });

  it("falls back to document.execCommand when clipboard API rejects or is unavailable", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn().mockRejectedValue(new Error("Insecure")) } });
    const execMock = vi.fn(() => true);
    Object.defineProperty(document, "execCommand", { value: execMock, configurable: true, writable: true });
    render(<CopyButton text="FALLBACK-1" />);
    await act(async () => { fireEvent.click(screen.getByRole("button")); });
    expect(execMock).toHaveBeenCalledWith("copy");
    expect(screen.getByRole("button")).toHaveTextContent("Copied");
  });

  it("shows Copy failed state when both clipboard API and execCommand fail", async () => {
    vi.stubGlobal("navigator", {});
    Object.defineProperty(document, "execCommand", { value: vi.fn(() => false), configurable: true, writable: true });
    render(<CopyButton text="FAIL-1" />);
    await act(async () => { fireEvent.click(screen.getByRole("button")); });
    expect(screen.getByRole("button")).toHaveTextContent("Copy failed");
  });

  it("cleans up timers and ignores post-unmount clipboard resolution", async () => {
    let resolveCopy!: () => void;
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn(() => new Promise<void>((res) => { resolveCopy = res; })) } });
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { unmount } = render(<CopyButton text="SAFE-1" />);
    fireEvent.click(screen.getByRole("button"));
    unmount();
    await act(async () => { resolveCopy(); });
    act(() => { vi.advanceTimersByTime(3000); });
    expect(errSpy).not.toHaveBeenCalled();
  });

  it("applies break-all wrapping classes for long confirmation codes", () => {
    const longRef = "CONFIRMATION-REF-1234567890-ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    render(<CopyButton text={longRef} label={longRef} />);
    const btn = screen.getByRole("button", { name: longRef });
    expect(btn.className).toContain("max-w-full");
    expect(btn.querySelector("span")?.className).toContain("break-all");
    expect(btn.querySelector("svg")?.getAttribute("class")).toContain("shrink-0");
  });
});
