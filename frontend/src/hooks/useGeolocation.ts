import { useCallback, useEffect, useRef, useState } from "react";
import type { LatLng } from "../utils/geo";

export type GeolocationStatus = "idle" | "loading" | "ready" | "error";
export type GeolocationErrorKind = "denied" | "timeout" | "unavailable" | "unsupported";

export interface GeolocationState {
  status: GeolocationStatus;
  coords: LatLng | null;
  errorMessage: string | null;
  errorKind: GeolocationErrorKind | null;
  requestLocation: () => void;
  clearLocation: () => void;
}

export const GEOLOCATION_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  timeout: 10_000,
  maximumAge: 60_000,
};

interface InternalGeoState {
  status: GeolocationStatus;
  coords: LatLng | null;
  errorMessage: string | null;
  errorKind: GeolocationErrorKind | null;
}

const IDLE_STATE: InternalGeoState = { status: "idle", coords: null, errorMessage: null, errorKind: null };

function mapGeoError(err: Pick<GeolocationPositionError, "code">): { kind: GeolocationErrorKind; message: string } {
  if (err.code === 1) return { kind: "denied", message: "Location permission denied. Enable location access to see nearby spots." };
  if (err.code === 3) return { kind: "timeout", message: "Location request timed out. Please try again." };
  return { kind: "unavailable", message: "Location unavailable right now. Please try again." };
}

/** Manual-trigger browser geolocation hook (never prompts on mount). */
export function useGeolocation(): GeolocationState {
  const [state, setState] = useState<InternalGeoState>(IDLE_STATE);
  const mountedRef = useRef(true);
  const requestIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestIdRef.current += 1;
    };
  }, []);

  const clearLocation = useCallback(() => {
    requestIdRef.current += 1;
    setState(IDLE_STATE);
  }, []);

  const requestLocation = useCallback(() => {
    const reqId = requestIdRef.current + 1;
    requestIdRef.current = reqId;

    if (typeof window !== "undefined" && window.isSecureContext === false) {
      setState({ status: "error", coords: null, errorKind: "unsupported", errorMessage: "Location requires HTTPS or localhost." });
      return;
    }
    if (typeof navigator === "undefined" || typeof navigator.geolocation?.getCurrentPosition !== "function") {
      setState({ status: "error", coords: null, errorKind: "unsupported", errorMessage: "Location is not supported in this browser." });
      return;
    }

    setState((prev) => ({ ...prev, status: "loading", errorMessage: null, errorKind: null }));
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!mountedRef.current || requestIdRef.current !== reqId) return;
        const { latitude: lat, longitude: lng } = pos.coords;
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
          setState({ status: "error", coords: null, errorKind: "unavailable", errorMessage: "Location coordinates were invalid." });
          return;
        }
        setState({ status: "ready", coords: { lat, lng }, errorMessage: null, errorKind: null });
      },
      (err) => {
        if (!mountedRef.current || requestIdRef.current !== reqId) return;
        const mapped = mapGeoError(err);
        setState({ status: "error", coords: null, errorKind: mapped.kind, errorMessage: mapped.message });
      },
      GEOLOCATION_OPTIONS,
    );
  }, []);

  return { ...state, requestLocation, clearLocation };
}
