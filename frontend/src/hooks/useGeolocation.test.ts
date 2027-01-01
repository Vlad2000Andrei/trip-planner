import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GEOLOCATION_OPTIONS, useGeolocation } from "./useGeolocation";

describe("useGeolocation", () => {
  beforeEach(() => { vi.clearAllMocks(); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("stays idle on mount without calling navigator.geolocation and succeeds on requestLocation", () => {
    const getCurrentPosition = vi.fn((onSuccess: PositionCallback) => {
      onSuccess({ coords: { latitude: 35.005, longitude: 135.7649 } } as GeolocationPosition);
    });
    vi.stubGlobal("navigator", { geolocation: { getCurrentPosition } });

    const { result } = renderHook(() => useGeolocation());
    expect(result.current.status).toBe("idle");
    expect(result.current.coords).toBeNull();
    expect(result.current.errorKind).toBeNull();
    expect(getCurrentPosition).not.toHaveBeenCalled();

    act(() => { result.current.requestLocation(); });
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(getCurrentPosition).toHaveBeenCalledWith(expect.any(Function), expect.any(Function), GEOLOCATION_OPTIONS);
    expect(GEOLOCATION_OPTIONS.timeout).toBeGreaterThan(0);
    expect(result.current).toMatchObject({ status: "ready", coords: { lat: 35.005, lng: 135.7649 }, errorKind: null, errorMessage: null });

    act(() => { result.current.clearLocation(); });
    expect(result.current).toMatchObject({ status: "idle", coords: null, errorKind: null, errorMessage: null });
  });

  it("transitions through loading and maps denied, timeout, unavailable, and non-finite coords", () => {
    let errorCb: PositionErrorCallback | undefined;
    let successCb: PositionCallback | undefined;
    const getCurrentPosition = vi.fn((onSuccess: PositionCallback, onError: PositionErrorCallback) => {
      successCb = onSuccess;
      errorCb = onError;
    });
    vi.stubGlobal("navigator", { geolocation: { getCurrentPosition } });

    const { result } = renderHook(() => useGeolocation());
    act(() => { result.current.requestLocation(); });
    expect(result.current.status).toBe("loading");

    act(() => { errorCb?.({ code: 1, message: "Denied" } as GeolocationPositionError); });
    expect(result.current).toMatchObject({ status: "error", coords: null, errorKind: "denied" });
    expect(result.current.errorMessage).toMatch(/permission denied/i);

    act(() => { result.current.requestLocation(); });
    act(() => { errorCb?.({ code: 3, message: "Timeout" } as GeolocationPositionError); });
    expect(result.current).toMatchObject({ status: "error", errorKind: "timeout" });

    act(() => { result.current.requestLocation(); });
    act(() => { errorCb?.({ code: 2, message: "Unavailable" } as GeolocationPositionError); });
    expect(result.current).toMatchObject({ status: "error", errorKind: "unavailable" });

    act(() => { result.current.requestLocation(); });
    act(() => { successCb?.({ coords: { latitude: Number.NaN, longitude: 135.7 } } as GeolocationPosition); });
    expect(result.current).toMatchObject({ status: "error", errorKind: "unavailable", coords: null });
  });

  it("reports unsupported when geolocation API is missing or context is insecure, and ignores late/unmounted callbacks", () => {
    vi.stubGlobal("navigator", {});
    const { result: missingResult } = renderHook(() => useGeolocation());
    act(() => { missingResult.current.requestLocation(); });
    expect(missingResult.current).toMatchObject({ status: "error", errorKind: "unsupported", coords: null });

    const getCurrentPosition = vi.fn();
    vi.stubGlobal("navigator", { geolocation: { getCurrentPosition } });
    vi.stubGlobal("isSecureContext", false);
    const { result: insecureResult } = renderHook(() => useGeolocation());
    act(() => { insecureResult.current.requestLocation(); });
    expect(insecureResult.current).toMatchObject({ status: "error", errorKind: "unsupported", coords: null });
    expect(getCurrentPosition).not.toHaveBeenCalled();

    vi.stubGlobal("isSecureContext", true);
    let pendingSuccess: PositionCallback | undefined;
    getCurrentPosition.mockImplementation((onSuccess: PositionCallback) => { pendingSuccess = onSuccess; });
    const { result, unmount } = renderHook(() => useGeolocation());
    act(() => { result.current.requestLocation(); });
    act(() => { result.current.clearLocation(); });
    act(() => { pendingSuccess?.({ coords: { latitude: 35.0, longitude: 135.7 } } as GeolocationPosition); });
    expect(result.current).toMatchObject({ status: "idle", coords: null });

    act(() => { result.current.requestLocation(); });
    unmount();
    expect(() => {
      pendingSuccess?.({ coords: { latitude: 35.0, longitude: 135.7 } } as GeolocationPosition);
    }).not.toThrow();
  });
});
