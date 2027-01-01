import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Crosshair, ExternalLink, Maximize2, Pencil, Plus, X } from "lucide-react";
import * as maplibregl from "maplibre-gl";
import type { DayRouteResponse, DayWithStops } from "../api/days";
import type { Place, PlaceCategory } from "../api/places";
import {
  buildRouteFeatureCollection,
  computeMapPinItems,
  computePlacesBounds,
  getCategoryPinStyle,
  roundCoord,
  ROUTE_LAYER_SPECS,
  ROUTE_SOURCE_ID,
  type MapFilterMode,
  type MapPinItem,
} from "../utils/mapGeometry";
import { CATEGORY_META, formatScheduledBadge, isSafeHttpUrl } from "../utils/places";
import { BaseMap } from "./BaseMap";
import { DEFAULT_MAP_CENTER, DEFAULT_MAP_ZOOM } from "./mapConfig";

export interface TripMapProps {
  places: readonly Place[];
  activeDay?: DayWithStops | null;
  dayRoute?: DayRouteResponse | null;
  filterMode?: MapFilterMode;
  tripCenter?: { lat: number; lng: number } | null;
  tripZoom?: number;
  fitKey?: string | null;
  selectedPlaceId?: string | null;
  hoveredPlaceId?: string | null;
  focusPoint?: { lat: number; lng: number; seq: number } | null;
  dropPinMode?: boolean;
  onFilterModeChange?: (mode: MapFilterMode) => void;
  onAddToDay?: (placeId: string) => Promise<void> | void;
  onSelectPlace?: (place: Place | null) => void;
  onHoverPlace?: (placeId: string | null) => void;
  onEditPlace?: (place: Place) => void;
  onToggleDropPin?: () => void;
  onDropPin?: (coords: { lat: number; lng: number }) => void;
}

interface MarkerEntry {
  marker: maplibregl.Marker;
  wrapper: HTMLDivElement;
  button: HTMLButtonElement;
  path: SVGPathElement;
  badge: HTMLSpanElement;
  place: Place;
  category: PlaceCategory;
  name: string;
  stopNumber: number | null;
  isFaded: boolean;
}

const FILTER_OPTIONS: readonly { id: MapFilterMode; label: string; requiresDay: boolean }[] = [
  { id: "all", label: "All Places", requiresDay: false },
  { id: "day", label: "Selected Day", requiresDay: true },
  { id: "day-nearby", label: "Day + Nearby Unscheduled", requiresDay: true },
];

function applyMarkerAppearance(entry: Pick<MarkerEntry, "button" | "path" | "badge">, item: MapPinItem) {
  const { place, stopNumber, isFaded } = item;
  const style = getCategoryPinStyle(place.category);
  entry.button.dataset.category = place.category;
  entry.button.style.backgroundColor = style.color;
  entry.path.setAttribute("d", style.svgPath);

  if (stopNumber !== null) {
    entry.button.dataset.stopNumber = String(stopNumber);
    entry.badge.textContent = String(stopNumber);
    entry.badge.classList.remove("hidden");
  } else {
    delete entry.button.dataset.stopNumber;
    entry.badge.textContent = "";
    entry.badge.classList.add("hidden");
  }

  if (isFaded) {
    entry.button.dataset.faded = "true";
    entry.button.style.opacity = "0.55";
  } else {
    delete entry.button.dataset.faded;
    entry.button.style.opacity = "";
  }

  const labelPrefix = stopNumber !== null ? `Stop ${stopNumber}: ` : "";
  const labelSuffix = isFaded ? ", unscheduled nearby" : "";
  entry.button.setAttribute("aria-label", `${labelPrefix}${place.name} (${style.label}${labelSuffix})`);
}

function buildPinElement(item: MapPinItem): {
  wrapper: HTMLDivElement;
  button: HTMLButtonElement;
  path: SVGPathElement;
  badge: HTMLSpanElement;
} {
  const wrapper = document.createElement("div");
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.placeId = item.place.id;
  button.className = "relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border-2 border-white text-white shadow-md transition-transform focus:outline-hidden focus:ring-2 focus:ring-sky-400";

  const svgNs = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNs, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "h-4 w-4 pointer-events-none");
  const path = document.createElementNS(svgNs, "path");
  svg.appendChild(path);
  button.appendChild(svg);

  const badge = document.createElement("span");
  badge.setAttribute("aria-hidden", "true");
  badge.className = "hidden pointer-events-none absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-slate-900 px-1 text-[10px] font-bold leading-none text-white ring-1 ring-white";
  button.appendChild(badge);

  wrapper.appendChild(button);
  applyMarkerAppearance({ button, path, badge }, item);
  return { wrapper, button, path, badge };
}

export function TripMap({
  places, activeDay = null, dayRoute = null, filterMode,
  tripCenter, tripZoom = DEFAULT_MAP_ZOOM, fitKey = null,
  selectedPlaceId = null, hoveredPlaceId = null, focusPoint = null, dropPinMode = false,
  onFilterModeChange, onAddToDay, onSelectPlace, onHoverPlace, onEditPlace, onToggleDropPin, onDropPin,
}: TripMapProps) {
  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const [internalFilterMode, setInternalFilterMode] = useState<MapFilterMode>("all");
  const [popoverPlaceId, setPopoverPlaceId] = useState<string | null>(null);
  const [addingPlaceId, setAddingPlaceId] = useState<string | null>(null);
  const [addError, setAddError] = useState<string | null>(null);

  const markersRef = useRef<Map<string, MarkerEntry>>(new Map());
  const fittedKeyRef = useRef<string | null>(null);
  const prevSelectedRef = useRef<string | null>(null);

  const onSelectRef = useRef(onSelectPlace);
  onSelectRef.current = onSelectPlace;
  const onHoverRef = useRef(onHoverPlace);
  onHoverRef.current = onHoverPlace;
  const onToggleDropPinRef = useRef(onToggleDropPin);
  onToggleDropPinRef.current = onToggleDropPin;
  const onDropPinRef = useRef(onDropPin);
  onDropPinRef.current = onDropPin;

  const effectiveMode: MapFilterMode = activeDay ? (filterMode ?? internalFilterMode) : "all";
  const visiblePins = useMemo(
    () => computeMapPinItems(places, activeDay, effectiveMode, tripCenter),
    [places, activeDay, effectiveMode, tripCenter],
  );
  const routeGeoJson = useMemo(() => {
    const activeLegs =
      effectiveMode !== "all" && activeDay && activeDay.stops.length >= 2 && dayRoute?.day_id === activeDay.id
        ? dayRoute.legs
        : [];
    return buildRouteFeatureCollection(activeLegs);
  }, [effectiveMode, activeDay, dayRoute]);

  const handleFilterChange = (mode: MapFilterMode) => {
    if (!activeDay && mode !== "all") return;
    if (filterMode === undefined) setInternalFilterMode(mode);
    onFilterModeChange?.(mode);
  };

  const fitToPlaces = useCallback(() => {
    if (!map) return;
    const computed = computePlacesBounds(visiblePins.map((p) => p.place));
    if (!computed) return;
    map.fitBounds(computed.bounds, { padding: 56, maxZoom: 15 });
  }, [map, visiblePins]);

  useEffect(() => {
    if (!map) return;

    const currentIds = new Set(visiblePins.map((p) => p.place.id));
    for (const [id, entry] of markersRef.current.entries()) {
      if (!currentIds.has(id)) {
        entry.marker.remove();
        markersRef.current.delete(id);
      }
    }

    for (const item of visiblePins) {
      const { place, stopNumber, isFaded } = item;
      const existing = markersRef.current.get(place.id);
      if (existing) {
        existing.place = place;
        existing.marker.setLngLat([place.lng, place.lat]);
        if (
          existing.category !== place.category ||
          existing.name !== place.name ||
          existing.stopNumber !== stopNumber ||
          existing.isFaded !== isFaded
        ) {
          existing.category = place.category;
          existing.name = place.name;
          existing.stopNumber = stopNumber;
          existing.isFaded = isFaded;
          applyMarkerAppearance(existing, item);
        }
        continue;
      }

      const { wrapper, button, path, badge } = buildPinElement(item);
      const entry: MarkerEntry = {
        marker: new maplibregl.Marker({ element: wrapper }).setLngLat([place.lng, place.lat]).addTo(map),
        wrapper, button, path, badge, place, category: place.category, name: place.name, stopNumber, isFaded,
      };
      button.addEventListener("click", (e) => {
        e.stopPropagation();
        onSelectRef.current?.(entry.place);
        setAddError(null);
        setPopoverPlaceId(entry.place.id);
      });
      button.addEventListener("mouseenter", () => onHoverRef.current?.(entry.place.id));
      button.addEventListener("mouseleave", () => onHoverRef.current?.(null));
      markersRef.current.set(place.id, entry);
    }
  }, [map, visiblePins]);

  useEffect(() => {
    if (!map) return;
    const syncRouteLayers = () => {
      if (!map.isStyleLoaded()) return;
      const existing = map.getSource(ROUTE_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
      if (existing) {
        existing.setData(routeGeoJson as unknown as GeoJSON.GeoJSON);
      } else if (routeGeoJson.features.length > 0) {
        map.addSource(ROUTE_SOURCE_ID, { type: "geojson", data: routeGeoJson as unknown as GeoJSON.GeoJSON });
      } else {
        return;
      }
      for (const spec of ROUTE_LAYER_SPECS) {
        if (!map.getLayer(spec.id)) map.addLayer(spec);
      }
    };

    syncRouteLayers();
    map.on("load", syncRouteLayers);
    map.on("styledata", syncRouteLayers);
    return () => {
      map.off("load", syncRouteLayers);
      map.off("styledata", syncRouteLayers);
    };
  }, [map, routeGeoJson]);

  useEffect(() => () => {
    markersRef.current.forEach((entry) => entry.marker.remove());
    markersRef.current.clear();
    fittedKeyRef.current = null;
    if (map) {
      try {
        for (const spec of ROUTE_LAYER_SPECS) {
          if (map.getLayer(spec.id)) map.removeLayer(spec.id);
        }
        if (map.getSource(ROUTE_SOURCE_ID)) map.removeSource(ROUTE_SOURCE_ID);
      } catch {
        // Ignore if BaseMap already destroyed the map instance on unmount.
      }
    }
  }, [map]);

  useEffect(() => {
    setPopoverPlaceId(null);
    setAddError(null);
  }, [fitKey, effectiveMode, activeDay?.id]);

  useEffect(() => {
    for (const [id, entry] of markersRef.current.entries()) {
      const isSelected = selectedPlaceId === id;
      const isHovered = hoveredPlaceId === id;
      if (isSelected) entry.button.dataset.selected = "true";
      else delete entry.button.dataset.selected;
      if (isHovered) entry.button.dataset.hovered = "true";
      else delete entry.button.dataset.hovered;
      entry.button.style.transform = isSelected ? "scale(1.25)" : isHovered ? "scale(1.15)" : "";
      entry.wrapper.style.zIndex = isSelected ? "20" : isHovered ? "10" : "";
    }

    if (selectedPlaceId && selectedPlaceId !== prevSelectedRef.current) {
      setPopoverPlaceId((cur) => (cur && cur !== selectedPlaceId ? null : cur));
      const target = map ? visiblePins.find((p) => p.place.id === selectedPlaceId)?.place : null;
      if (map && target) map.easeTo({ center: [target.lng, target.lat] });
    }
    prevSelectedRef.current = selectedPlaceId ?? null;
  }, [map, visiblePins, selectedPlaceId, hoveredPlaceId]);

  useEffect(() => {
    if (!map || !focusPoint) return;
    if (Number.isFinite(focusPoint.lat) && Number.isFinite(focusPoint.lng)) {
      map.easeTo({ center: [focusPoint.lng, focusPoint.lat] });
    }
  }, [map, focusPoint]);

  useEffect(() => {
    if (!map || !fitKey || visiblePins.length === 0 || fittedKeyRef.current === fitKey) return;
    fittedKeyRef.current = fitKey;
    fitToPlaces();
  }, [map, fitKey, visiblePins, fitToPlaces]);

  useEffect(() => {
    if (!map || !dropPinMode) return;
    const canvas = map.getCanvas();
    canvas.style.cursor = "crosshair";
    const handleClick = (ev: maplibregl.MapMouseEvent) => {
      const rawTarget = (ev as { originalEvent?: { target?: unknown } }).originalEvent?.target;
      if (rawTarget instanceof Element && rawTarget.closest("[data-place-id], .maplibregl-marker")) return;
      const { lat, lng } = ev.lngLat;
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        onDropPinRef.current?.({ lat: roundCoord(lat), lng: roundCoord(lng) });
      }
    };
    map.on("click", handleClick);
    return () => {
      map.off("click", handleClick);
      canvas.style.cursor = "";
    };
  }, [map, dropPinMode]);

  useEffect(() => {
    if (!dropPinMode && !popoverPlaceId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
      if (dropPinMode) onToggleDropPinRef.current?.();
      else { setPopoverPlaceId(null); setAddError(null); }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dropPinMode, popoverPlaceId]);

  const popoverPin = popoverPlaceId ? visiblePins.find((p) => p.place.id === popoverPlaceId) ?? null : null;
  const popoverPlace = popoverPin?.place ?? null;
  const canAddPopoverToDay = Boolean(
    popoverPin && effectiveMode === "day-nearby" && activeDay && onAddToDay && popoverPin.isUnscheduled,
  );
  const center: [number, number] = tripCenter ? [tripCenter.lng, tripCenter.lat] : DEFAULT_MAP_CENTER;

  const handleAddPopoverPlace = async () => {
    if (!popoverPlace || !onAddToDay || addingPlaceId !== null) return;
    setAddingPlaceId(popoverPlace.id);
    setAddError(null);
    try {
      await onAddToDay(popoverPlace.id);
      setPopoverPlaceId(null);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : "Failed to add place to day");
    } finally {
      setAddingPlaceId(null);
    }
  };

  return (
    <div className="relative h-full w-full">
      <BaseMap center={center} zoom={tripZoom} onMapMount={setMap} />

      <div className="pointer-events-none absolute top-3 left-3 right-12 z-10 flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Map filter" className="pointer-events-auto inline-flex rounded-lg border border-slate-200 bg-white/95 p-0.5 shadow-sm">
          {FILTER_OPTIONS.map((opt) => {
            const active = effectiveMode === opt.id;
            const disabled = opt.requiresDay && !activeDay;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                disabled={disabled}
                title={disabled ? "Select or configure trip dates to filter by day" : undefined}
                onClick={() => handleFilterChange(opt.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  active ? "bg-sky-600 text-white" : "text-slate-700 hover:bg-slate-100"
                } disabled:cursor-not-allowed disabled:opacity-45`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
        {onToggleDropPin && (
          <button
            type="button" aria-pressed={dropPinMode} onClick={onToggleDropPin}
            className={`pointer-events-auto inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium shadow-sm transition ${
              dropPinMode ? "border-sky-600 bg-sky-600 text-white" : "border-slate-200 bg-white/95 text-slate-700 hover:bg-white"
            }`}
          >
            <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
            {dropPinMode ? "Cancel drop pin" : "Drop pin on map"}
          </button>
        )}
        <button
          type="button" disabled={visiblePins.length === 0} onClick={fitToPlaces}
          className="pointer-events-auto inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white/95 px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-sm hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
          Fit pins
        </button>
      </div>

      {dropPinMode && (
        <div role="status" className="pointer-events-none absolute bottom-4 left-1/2 z-10 -translate-x-1/2 rounded-full bg-slate-900/90 px-3.5 py-1.5 text-xs font-medium text-white shadow-md">
          Click anywhere on the map to drop a pin (Esc to cancel)
        </div>
      )}

      {popoverPlace && (
        <div role="dialog" aria-label={popoverPlace.name} className="absolute bottom-4 left-3 z-20 w-72 max-w-[calc(100%-1.5rem)] rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${CATEGORY_META[popoverPlace.category].badgeClass}`}>
                {CATEGORY_META[popoverPlace.category].label}
              </span>
              <h4 className="mt-1 truncate text-sm font-semibold text-slate-900">{popoverPlace.name}</h4>
              {popoverPlace.neighborhood && <p className="text-xs text-slate-500">{popoverPlace.neighborhood}</p>}
            </div>
            <button type="button" aria-label="Close pin details" onClick={() => { setPopoverPlaceId(null); setAddError(null); }} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          {addError && <p role="alert" className="mt-2 rounded-md bg-rose-50 px-2 py-1 text-[11px] text-rose-700">{addError}</p>}
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${popoverPlace.scheduled_days.length > 0 ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>
              {formatScheduledBadge(popoverPlace)}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {canAddPopoverToDay && activeDay && (
                <button
                  type="button"
                  disabled={addingPlaceId === popoverPlace.id}
                  onClick={() => void handleAddPopoverPlace()}
                  className="inline-flex items-center gap-1 rounded-md bg-sky-600 px-2 py-1 text-xs font-medium text-white hover:bg-sky-700 disabled:opacity-50"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                  {addingPlaceId === popoverPlace.id ? "Adding..." : `Add to Day ${activeDay.day_number}`}
                </button>
              )}
              {isSafeHttpUrl(popoverPlace.url) && (
                <a href={popoverPlace.url!} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:underline">
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />Website
                </a>
              )}
              {onEditPlace && (
                <button type="button" onClick={() => { setPopoverPlaceId(null); setAddError(null); onEditPlace(popoverPlace); }} className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50">
                  <Pencil className="h-3 w-3" aria-hidden="true" />Edit
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}