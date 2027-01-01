import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MOBILE_MEDIA_QUERY, useIsMobile, useMediaQuery } from "./useMediaQuery";

describe("useMediaQuery", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("tracks initial match, reacts to change events, and cleans up listener", () => {
    let matches = true;
    const listeners = new Set<(e: MediaQueryListEvent) => void>();
    const addEventListener = vi.fn((_ev: string, cb: (e: MediaQueryListEvent) => void) => listeners.add(cb));
    const removeEventListener = vi.fn((_ev: string, cb: (e: MediaQueryListEvent) => void) => listeners.delete(cb));
    vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
      get matches() { return matches; },
      media: query,
      onchange: null,
      addEventListener,
      removeEventListener,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })));

    const { result, unmount } = renderHook(() => useIsMobile());
    expect(window.matchMedia).toHaveBeenCalledWith(MOBILE_MEDIA_QUERY);
    expect(result.current).toBe(true);
    expect(addEventListener).toHaveBeenCalledTimes(1);

    act(() => {
      matches = false;
      for (const cb of listeners) cb({ matches: false } as MediaQueryListEvent);
    });
    expect(result.current).toBe(false);

    unmount();
    expect(removeEventListener).toHaveBeenCalledTimes(1);
  });

  it("falls back to legacy addListener/removeListener when addEventListener is absent", () => {
    const addListener = vi.fn();
    const removeListener = vi.fn();
    vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener,
      removeListener,
      dispatchEvent: vi.fn(),
    })));

    const { result, unmount } = renderHook(() => useMediaQuery("(max-width: 767px)"));
    expect(result.current).toBe(false);
    expect(addListener).toHaveBeenCalledTimes(1);
    unmount();
    expect(removeListener).toHaveBeenCalledTimes(1);
  });
});
