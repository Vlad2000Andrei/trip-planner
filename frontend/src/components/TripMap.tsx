import { useCallback, useEffect, useRef, useState } from "react";
import { Crosshair, ExternalLink, Maximize2, Pencil, X } from "lucide-react";
import * as maplibregl from "maplibre-gl";
import type { Place, PlaceCategory } from "../api/places";
import { computePlacesBounds, getCategoryPinStyle, roundCoord } from "../utils/mapGeometry";
import { CATEGORY_META, formatScheduledBadge, isSafeHttpUrl } from "../utils/places";
import { BaseMap } from "./BaseMap";
import { DEFAULT_MAP_CENTER, DEFAULT_MAP_ZOOM } from "./mapConfig";

export interface TripMapProps {
  places: readonly Place[];
  tripCenter?: { lat: number; lng: number } | null;
  tripZoom?: number;
  fitKey?: string | null;
  selectedPlaceId?: string | null;
  hoveredPlaceId?: string | null;
  dropPinMode?: boolean;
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
  place: Place;
  category: PlaceCategory;
  name: string;
}

function buildPinElement(place: Place): { wrapper: HTMLDivElement; button: HTMLButtonElement; path: SVGPathElement } {
  const style = getCategoryPinStyle(place.category);
  const wrapper = document.createElement("div");
  const btn = document.createElement("button");
  btn.type = "button";
  btn.dataset.placeId = place.id;
  btn.dataset.category = place.category;
  btn.setAttribute("aria-label", `${place.name} (${style.label})`);
  btn.className = "flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border-2 border-white text-white shadow-md transition-transform focus:outline-hidden focus:ring-2 focus:ring-sky-400";
  btn.style.backgroundColor = style.color;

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
  path.setAttribute("d", style.svgPath);
  svg.appendChild(path);
  btn.appendChild(svg);
  wrapper.appendChild(btn);
  return { wrapper, button: btn, path };
}

export function TripMap({
  places, tripCenter, tripZoom = DEFAULT_MAP_ZOOM, fitKey = null,
  selectedPlaceId = null, hoveredPlaceId = null, dropPinMode = false,
  onSelectPlace, onHoverPlace, onEditPlace, onToggleDropPin, onDropPin,
}: TripMapProps) {
  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const [popoverPlaceId, setPopoverPlaceId] = useState<string | null>(null);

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

  const fitToPlaces = useCallback(() => {
    if (!map) return;
    const computed = computePlacesBounds(places);
    if (!computed) return;
    map.fitBounds(computed.bounds, { padding: 56, maxZoom: 15 });
  }, [map, places]);

  useEffect(() => {
    if (!map) return;

    const currentIds = new Set(places.map((p) => p.id));
    for (const [id, entry] of markersRef.current.entries()) {
      if (!currentIds.has(id)) {
        entry.marker.remove();
        markersRef.current.delete(id);
      }
    }

    for (const place of places) {
      const existing = markersRef.current.get(place.id);
      if (existing) {
        existing.place = place;
        existing.marker.setLngLat([place.lng, place.lat]);
        if (existing.category !== place.category || existing.name !== place.name) {
          const style = getCategoryPinStyle(place.category);
          existing.category = place.category;
          existing.name = place.name;
          existing.button.dataset.category = place.category;
          existing.button.style.backgroundColor = style.color;
          existing.button.setAttribute("aria-label", `${place.name} (${style.label})`);
          existing.path.setAttribute("d", style.svgPath);
        }
        continue;
      }

      const { wrapper, button, path } = buildPinElement(place);
      const entry: MarkerEntry = {
        marker: new maplibregl.Marker({ element: wrapper }).setLngLat([place.lng, place.lat]).addTo(map),
        wrapper, button, path, place, category: place.category, name: place.name,
      };
      button.addEventListener("click", (e) => {
        e.stopPropagation();
        onSelectRef.current?.(entry.place);
        setPopoverPlaceId(entry.place.id);
      });
      button.addEventListener("mouseenter", () => onHoverRef.current?.(entry.place.id));
      button.addEventListener("mouseleave", () => onHoverRef.current?.(null));
      markersRef.current.set(place.id, entry);
    }
  }, [map, places]);

  useEffect(() => () => {
    markersRef.current.forEach((entry) => entry.marker.remove());
    markersRef.current.clear();
    fittedKeyRef.current = null;
  }, [map]);

  useEffect(() => {
    setPopoverPlaceId(null);
  }, [fitKey]);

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
      const target = map ? places.find((p) => p.id === selectedPlaceId) : null;
      if (map && target) map.easeTo({ center: [target.lng, target.lat] });
    }
    prevSelectedRef.current = selectedPlaceId ?? null;
  }, [map, places, selectedPlaceId, hoveredPlaceId]);

  useEffect(() => {
    if (!map || !fitKey || places.length === 0 || fittedKeyRef.current === fitKey) return;
    fittedKeyRef.current = fitKey;
    fitToPlaces();
  }, [map, fitKey, places, fitToPlaces]);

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
      else setPopoverPlaceId(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dropPinMode, popoverPlaceId]);

  const popoverPlace = popoverPlaceId ? places.find((p) => p.id === popoverPlaceId) ?? null : null;
  const center: [number, number] = tripCenter ? [tripCenter.lng, tripCenter.lat] : DEFAULT_MAP_CENTER;

  return (
    <div className="relative h-full w-full">
      <BaseMap center={center} zoom={tripZoom} onMapMount={setMap} />

      <div className="pointer-events-none absolute top-3 left-3 z-10 flex flex-wrap items-center gap-2">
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
          type="button" disabled={places.length === 0} onClick={fitToPlaces}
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
            <button type="button" aria-label="Close pin details" onClick={() => setPopoverPlaceId(null)} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${popoverPlace.scheduled_days.length > 0 ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>
              {formatScheduledBadge(popoverPlace)}
            </span>
            <div className="flex items-center gap-1.5">
              {isSafeHttpUrl(popoverPlace.url) && (
                <a href={popoverPlace.url!} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:underline">
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />Website
                </a>
              )}
              {onEditPlace && (
                <button type="button" onClick={() => { setPopoverPlaceId(null); onEditPlace(popoverPlace); }} className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50">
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
