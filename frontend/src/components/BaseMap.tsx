import { useEffect, useRef, useState } from "react";
import { AlertTriangle, RefreshCw, X } from "lucide-react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  DEFAULT_MAP_CENTER,
  DEFAULT_MAP_ZOOM,
  OPENFREEMAP_STYLE_URL,
} from "./mapConfig";

export interface BaseMapProps {
  center?: [number, number];
  zoom?: number;
  styleUrl?: string;
  className?: string;
  ariaLabel?: string;
  onMapReady?: (map: maplibregl.Map) => void;
  onMapMount?: (map: maplibregl.Map | null) => void;
}

interface MapErrorState {
  title: string;
  message: string;
}

interface CameraState {
  lng: number;
  lat: number;
  zoom: number;
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof (error as { message?: unknown }).message === "string"
  ) {
    const message = (error as { message: string }).message.trim();
    if (message.length > 0) {
      return message;
    }
  }
  return fallback;
}

export function BaseMap({
  center = DEFAULT_MAP_CENTER,
  zoom = DEFAULT_MAP_ZOOM,
  styleUrl = OPENFREEMAP_STYLE_URL,
  className = "",
  ariaLabel = "Interactive map",
  onMapReady,
  onMapMount,
}: BaseMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const onMapReadyRef = useRef(onMapReady);
  onMapReadyRef.current = onMapReady;
  const onMapMountRef = useRef(onMapMount);
  onMapMountRef.current = onMapMount;

  const [lng, lat] = center;
  const latestCameraRef = useRef<CameraState>({ lng, lat, zoom });
  latestCameraRef.current = { lng, lat, zoom };
  const appliedCameraRef = useRef<CameraState | null>(null);

  const [mapError, setMapError] = useState<MapErrorState | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    setMapError(null);
    const initialCamera = latestCameraRef.current;
    let map: maplibregl.Map;

    try {
      map = new maplibregl.Map({
        container,
        style: styleUrl,
        center: [initialCamera.lng, initialCamera.lat],
        zoom: initialCamera.zoom,
      });
    } catch (err: unknown) {
      setMapError({
        title: "Unable to initialize map",
        message: getErrorMessage(err, "WebGL is unavailable in this browser."),
      });
      return;
    }

    mapRef.current = map;
    appliedCameraRef.current = { ...initialCamera };
    onMapMountRef.current?.(map);

    map.addControl(
      new maplibregl.NavigationControl({ visualizePitch: true }),
      "top-right",
    );

    const handleLoad = () => {
      setMapError(null);
      onMapReadyRef.current?.(map);
    };

    const handleError = (event: maplibregl.ErrorEvent) => {
      setMapError({
        title: "Map tiles unavailable",
        message: getErrorMessage(
          event?.error,
          "Unable to load OpenFreeMap vector tiles.",
        ),
      });
    };

    const handleResize = () => {
      map.resize();
    };

    map.on("load", handleLoad);
    map.on("error", handleError);
    window.addEventListener("resize", handleResize);

    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            map.resize();
          })
        : null;
    observer?.observe(container);

    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", handleResize);
      map.off("load", handleLoad);
      map.off("error", handleError);
      mapRef.current = null;
      appliedCameraRef.current = null;
      onMapMountRef.current?.(null);
      map.remove();
    };
  }, [styleUrl, retryToken]);

  useEffect(() => {
    const map = mapRef.current;
    const applied = appliedCameraRef.current;
    if (!map || !applied) {
      return;
    }

    if (applied.lng === lng && applied.lat === lat && applied.zoom === zoom) {
      return;
    }

    appliedCameraRef.current = { lng, lat, zoom };
    map.easeTo({
      center: [lng, lat],
      zoom,
    });
  }, [lng, lat, zoom]);

  return (
    <div
      role="region"
      aria-label={ariaLabel}
      className={`relative h-full w-full overflow-hidden bg-slate-100 ${className}`.trim()}
    >
      <div ref={containerRef} className="h-full w-full" />

      {mapError && (
        <div
          role="alert"
          className="pointer-events-auto absolute top-3 left-3 z-10 flex max-w-md items-start gap-2.5 rounded-lg border border-amber-200 bg-white/95 p-3 text-sm text-slate-800 shadow-md backdrop-blur-xs"
        >
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0 text-amber-600"
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1">
            <p className="font-medium text-slate-900">{mapError.title}</p>
            <p className="mt-0.5 text-xs text-slate-600">{mapError.message}</p>
            <div className="mt-2 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setRetryToken((prev) => prev + 1)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                Retry
              </button>
              <button
                type="button"
                onClick={() => setMapError(null)}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
              >
                <X className="h-3 w-3" aria-hidden="true" />
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
