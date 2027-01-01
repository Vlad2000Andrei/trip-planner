import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BedDouble, Crosshair, ExternalLink, Maximize2, Pencil, Plus, Route, X } from "lucide-react";
import * as maplibregl from "maplibre-gl";
import type { DayRouteResponse, DayWithStops } from "../api/days";
import type { Accommodation, Transport } from "../api/logistics";
import type { Place, PlaceCategory } from "../api/places";
import { formatStayDateRange, formatStayTimes, formatTransportSchedule, getTransportModeMeta } from "../utils/logistics";
import {
  buildRouteFeatureCollection,
  buildTransportArcFeatureCollection,
  computeMapPinItems,
  computePlacesBounds,
  computeTransportHubPins,
  computeVisibleStays,
  computeVisibleTransports,
  getCategoryPinStyle,
  roundCoord,
  ROUTE_LAYER_SPECS,
  ROUTE_SOURCE_ID,
  TRANSPORT_ARC_LAYER_ID,
  TRANSPORT_ARC_LAYER_SPEC,
  TRANSPORT_ARC_SOURCE_ID,
  type MapFilterMode,
  type MapPinItem,
} from "../utils/mapGeometry";
import { CATEGORY_META, formatScheduledBadge, isSafeHttpUrl } from "../utils/places";
import { hasFiniteCoords, type LatLng } from "../utils/geo";
import { BaseMap } from "./BaseMap";
import { CopyButton } from "./CopyButton";
import { DEFAULT_MAP_CENTER, DEFAULT_MAP_ZOOM } from "./mapConfig";

export interface TripMapProps {
  places: readonly Place[];
  accommodations?: readonly Accommodation[];
  transports?: readonly Transport[];
  activeDay?: DayWithStops | null;
  dayRoute?: DayRouteResponse | null;
  filterMode?: MapFilterMode;
  tripCenter?: { lat: number; lng: number } | null;
  tripZoom?: number;
  fitKey?: string | null;
  selectedPlaceId?: string | null;
  hoveredPlaceId?: string | null;
  focusPoint?: { lat: number; lng: number; seq: number } | null;
  userCoords?: LatLng | null;
  activeCategories?: readonly PlaceCategory[] | null;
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

function createSvgPinButton(svgPath: string, className: string, ariaLabel: string, attrs: Record<string, string>) {
  const wrapper = document.createElement("div");
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.setAttribute("aria-label", ariaLabel);
  for (const [k, v] of Object.entries(attrs)) button.dataset[k] = v;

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
  path.setAttribute("d", svgPath);
  svg.appendChild(path);
  button.appendChild(svg);
  wrapper.appendChild(button);
  return { wrapper, button };
}

interface SimpleMarkerSpec {
  id: string; lat: number; lng: number; label: string; svgPath: string; className: string;
  bgColor?: string; attrs: Record<string, string>; onClick: () => void;
}

function syncSimpleMarkers(
  map: maplibregl.Map,
  store: Map<string, { marker: maplibregl.Marker; button: HTMLButtonElement }>,
  specs: readonly SimpleMarkerSpec[],
) {
  const ids = new Set(specs.map((s) => s.id));
  for (const [id, entry] of store.entries()) {
    if (!ids.has(id)) { entry.marker.remove(); store.delete(id); }
  }
  for (const spec of specs) {
    const existing = store.get(spec.id);
    if (existing) {
      existing.marker.setLngLat([spec.lng, spec.lat]);
      existing.button.setAttribute("aria-label", spec.label);
      continue;
    }
    const { wrapper, button } = createSvgPinButton(spec.svgPath, spec.className, spec.label, spec.attrs);
    if (spec.bgColor) button.style.backgroundColor = spec.bgColor;
    button.addEventListener("click", (e) => { e.stopPropagation(); spec.onClick(); });
    store.set(spec.id, { marker: new maplibregl.Marker({ element: wrapper }).setLngLat([spec.lng, spec.lat]).addTo(map), button });
  }
}

function syncGeoJsonLayer(
  map: maplibregl.Map,
  sourceId: string,
  layerSpecs: readonly maplibregl.LineLayerSpecification[],
  data: unknown,
  hasFeatures: boolean,
) {
  if (!map.isStyleLoaded()) return;
  const existing = map.getSource(sourceId) as maplibregl.GeoJSONSource | undefined;
  if (existing) existing.setData(data as GeoJSON.GeoJSON);
  else if (hasFeatures) map.addSource(sourceId, { type: "geojson", data: data as GeoJSON.GeoJSON });
  else return;
  for (const spec of layerSpecs) {
    if (!map.getLayer(spec.id)) map.addLayer(spec);
  }
}

function cleanupGeoJsonLayer(map: maplibregl.Map, sourceId: string, layerIds: readonly string[]) {
  try {
    for (const id of layerIds) if (map.getLayer(id)) map.removeLayer(id);
    if (map.getSource(sourceId)) map.removeSource(sourceId);
  } catch {
    // Ignore if BaseMap already destroyed the map instance on unmount.
  }
}

export function TripMap({
  places, accommodations = [], transports = [], activeDay = null, dayRoute = null, filterMode,
  tripCenter, tripZoom = DEFAULT_MAP_ZOOM, fitKey = null,
  selectedPlaceId = null, hoveredPlaceId = null, focusPoint = null, userCoords = null, activeCategories = null, dropPinMode = false,
  onFilterModeChange, onAddToDay, onSelectPlace, onHoverPlace, onEditPlace, onToggleDropPin, onDropPin,
}: TripMapProps) {
  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const [internalFilterMode, setInternalFilterMode] = useState<MapFilterMode>("all");
  const [popoverPlaceId, setPopoverPlaceId] = useState<string | null>(null);
  const [popoverStayId, setPopoverStayId] = useState<string | null>(null);
  const [popoverHubId, setPopoverHubId] = useState<string | null>(null);
  const [addingPlaceId, setAddingPlaceId] = useState<string | null>(null);
  const [addError, setAddError] = useState<string | null>(null);

  const markersRef = useRef<Map<string, MarkerEntry>>(new Map());
  const stayMarkersRef = useRef<Map<string, { marker: maplibregl.Marker; button: HTMLButtonElement }>>(new Map());
  const hubMarkersRef = useRef<Map<string, { marker: maplibregl.Marker; button: HTMLButtonElement }>>(new Map());
  const userMarkerRef = useRef<maplibregl.Marker | null>(null);
  const userLat = hasFiniteCoords(userCoords) ? userCoords.lat : null;
  const userLng = hasFiniteCoords(userCoords) ? userCoords.lng : null;
  const initialUserKeyRef = useRef<string | null>(userLat !== null && userLng !== null ? `${userLat},${userLng}` : null);
  const prevUserCoordsRef = useRef<{ lat: number; lng: number } | null>(null);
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
  const visiblePins = useMemo(() => {
    const basePins = computeMapPinItems(places, activeDay, effectiveMode, tripCenter);
    if (!activeCategories || activeCategories.length === 0) return basePins;
    const allowed = new Set(activeCategories);
    return basePins.filter((item) => allowed.has(item.place.category));
  }, [places, activeDay, effectiveMode, tripCenter, activeCategories]);
  const visibleStays = useMemo(
    () => computeVisibleStays(accommodations, activeDay, effectiveMode),
    [accommodations, activeDay, effectiveMode],
  );
  const visibleTransports = useMemo(
    () => computeVisibleTransports(transports, activeDay, effectiveMode),
    [transports, activeDay, effectiveMode],
  );
  const visibleHubPins = useMemo(() => computeTransportHubPins(visibleTransports), [visibleTransports]);
  const transportArcGeoJson = useMemo(() => buildTransportArcFeatureCollection(visibleTransports), [visibleTransports]);
  const routeGeoJson = useMemo(() => {
    const activeLegs =
      effectiveMode !== "all" && activeDay && activeDay.stops.length >= 1 && dayRoute?.day_id === activeDay.id
        ? dayRoute.legs
        : [];
    return buildRouteFeatureCollection(activeLegs);
  }, [effectiveMode, activeDay, dayRoute]);
  const boundPoints = useMemo(
    () => [
      ...visiblePins.map((p) => p.place),
      ...visibleStays.map((s) => ({ lat: s.accommodation.lat!, lng: s.accommodation.lng! })),
      ...visibleHubPins,
    ],
    [visiblePins, visibleStays, visibleHubPins],
  );

  const handleFilterChange = (mode: MapFilterMode) => {
    if (!activeDay && mode !== "all") return;
    if (filterMode === undefined) setInternalFilterMode(mode);
    onFilterModeChange?.(mode);
  };

  const fitToPlaces = useCallback(() => {
    if (!map) return;
    const computed = computePlacesBounds(boundPoints);
    if (!computed) return;
    map.fitBounds(computed.bounds, { padding: 56, maxZoom: 15 });
  }, [map, boundPoints]);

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
        setPopoverStayId(null);
        setPopoverHubId(null);
        setPopoverPlaceId(entry.place.id);
      });
      button.addEventListener("mouseenter", () => onHoverRef.current?.(entry.place.id));
      button.addEventListener("mouseleave", () => onHoverRef.current?.(null));
      markersRef.current.set(place.id, entry);
    }
  }, [map, visiblePins]);

  useEffect(() => {
    if (!map) return;
    syncSimpleMarkers(
      map,
      stayMarkersRef.current,
      visibleStays.map((item) => {
        const s = item.accommodation;
        return {
          id: s.id, lat: s.lat!, lng: s.lng!,
          label: `Stay: ${s.name}${item.isCheckIn ? " (Check-in)" : item.isCheckOut ? " (Check-out)" : ""}`,
          svgPath: "M2 4v16M2 8h18a2 2 0 0 1 2 2v10M2 17h20M6 8v9",
          className: "relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border-2 border-white bg-indigo-600 text-white shadow-md transition-transform focus:outline-hidden focus:ring-2 focus:ring-indigo-400",
          attrs: { pinType: "stay", stayId: s.id },
          onClick: () => { setAddError(null); setPopoverPlaceId(null); setPopoverHubId(null); setPopoverStayId(s.id); },
        };
      }),
    );
    syncSimpleMarkers(
      map,
      hubMarkersRef.current,
      visibleHubPins.map((hub) => ({
        id: hub.id, lat: hub.lat, lng: hub.lng,
        label: `${hub.role === "origin" ? "Departure" : "Arrival"} hub: ${hub.label} (${hub.transport.title})`,
        svgPath: "M22 2 11 13M22 2l-7 20-4-9-9-4 20-7Z",
        className: "relative flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-2 border-white text-white shadow-md transition-transform focus:outline-hidden focus:ring-2 focus:ring-sky-400",
        bgColor: hub.role === "origin" ? "#0369a1" : "#0f172a",
        attrs: { pinType: "transport-hub", transportId: hub.transport.id, hubRole: hub.role },
        onClick: () => { setAddError(null); setPopoverPlaceId(null); setPopoverStayId(null); setPopoverHubId(hub.id); },
      })),
    );
  }, [map, visibleStays, visibleHubPins]);

  useEffect(() => {
    if (!map) return;
    const syncAllLayers = () => {
      syncGeoJsonLayer(map, ROUTE_SOURCE_ID, ROUTE_LAYER_SPECS, routeGeoJson, routeGeoJson.features.length > 0);
      syncGeoJsonLayer(map, TRANSPORT_ARC_SOURCE_ID, [TRANSPORT_ARC_LAYER_SPEC], transportArcGeoJson, transportArcGeoJson.features.length > 0);
    };
    syncAllLayers();
    map.on("load", syncAllLayers);
    map.on("styledata", syncAllLayers);
    return () => {
      map.off("load", syncAllLayers);
      map.off("styledata", syncAllLayers);
    };
  }, [map, routeGeoJson, transportArcGeoJson]);

  useEffect(() => {
    if (!map) return;
    if (userLat === null || userLng === null) {
      userMarkerRef.current?.remove();
      userMarkerRef.current = null;
      prevUserCoordsRef.current = null;
      initialUserKeyRef.current = null;
      return;
    }
    if (userMarkerRef.current) {
      userMarkerRef.current.setLngLat([userLng, userLat]);
    } else {
      const wrapper = document.createElement("div");
      const dot = document.createElement("div");
      dot.dataset.testid = "user-location-marker";
      dot.setAttribute("role", "img");
      dot.setAttribute("aria-label", "Your current location");
      dot.className = "h-4 w-4 rounded-full border-2 border-white bg-sky-600 shadow-md ring-4 ring-sky-400/40";
      wrapper.appendChild(dot);
      userMarkerRef.current = new maplibregl.Marker({ element: wrapper }).setLngLat([userLng, userLat]).addTo(map);
    }
    const prev = prevUserCoordsRef.current;
    const isInitialMountCoords = prev === null && initialUserKeyRef.current === `${userLat},${userLng}`;
    const changed = prev ? prev.lat !== userLat || prev.lng !== userLng : !isInitialMountCoords;
    prevUserCoordsRef.current = { lat: userLat, lng: userLng };
    if (changed) map.easeTo({ center: [userLng, userLat] });
  }, [map, userLat, userLng]);

  useEffect(() => () => {
    markersRef.current.forEach((entry) => entry.marker.remove());
    markersRef.current.clear();
    stayMarkersRef.current.forEach((entry) => entry.marker.remove());
    stayMarkersRef.current.clear();
    hubMarkersRef.current.forEach((entry) => entry.marker.remove());
    hubMarkersRef.current.clear();
    userMarkerRef.current?.remove();
    userMarkerRef.current = null;
    prevUserCoordsRef.current = null;
    fittedKeyRef.current = null;
    if (map) {
      cleanupGeoJsonLayer(map, ROUTE_SOURCE_ID, ROUTE_LAYER_SPECS.map((s) => s.id));
      cleanupGeoJsonLayer(map, TRANSPORT_ARC_SOURCE_ID, [TRANSPORT_ARC_LAYER_ID]);
    }
  }, [map]);

  useEffect(() => {
    setPopoverPlaceId(null);
    setPopoverStayId(null);
    setPopoverHubId(null);
    setAddError(null);
  }, [fitKey, effectiveMode, activeDay?.id]);

  useEffect(() => {
    if (popoverPlaceId && !visiblePins.some((p) => p.place.id === popoverPlaceId)) {
      setPopoverPlaceId(null);
      setAddError(null);
    }
  }, [popoverPlaceId, visiblePins]);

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
      setPopoverStayId(null);
      setPopoverHubId(null);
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
    if (!map || !fitKey || boundPoints.length === 0 || fittedKeyRef.current === fitKey) return;
    fittedKeyRef.current = fitKey;
    fitToPlaces();
  }, [map, fitKey, boundPoints, fitToPlaces]);

  useEffect(() => {
    if (!map || !dropPinMode) return;
    const canvas = map.getCanvas();
    canvas.style.cursor = "crosshair";
    const handleClick = (ev: maplibregl.MapMouseEvent) => {
      const rawTarget = (ev as { originalEvent?: { target?: unknown } }).originalEvent?.target;
      if (rawTarget instanceof Element && rawTarget.closest("[data-place-id], [data-stay-id], [data-transport-id], .maplibregl-marker")) return;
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
    if (!dropPinMode && !popoverPlaceId && !popoverStayId && !popoverHubId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
      if (dropPinMode) onToggleDropPinRef.current?.();
      else { setPopoverPlaceId(null); setPopoverStayId(null); setPopoverHubId(null); setAddError(null); }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dropPinMode, popoverPlaceId, popoverStayId, popoverHubId]);

  const popoverPin = popoverPlaceId ? visiblePins.find((p) => p.place.id === popoverPlaceId) ?? null : null;
  const popoverPlace = popoverPin?.place ?? null;
  const popoverStay = popoverStayId ? visibleStays.find((s) => s.accommodation.id === popoverStayId) ?? null : null;
  const popoverHub = popoverHubId ? visibleHubPins.find((h) => h.id === popoverHubId) ?? null : null;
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
          type="button" disabled={boundPoints.length === 0} onClick={fitToPlaces}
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

      {popoverStay && (
        <div role="dialog" aria-label={popoverStay.accommodation.name} className="absolute bottom-4 left-3 z-20 w-72 max-w-[calc(100%-1.5rem)] rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700 ring-1 ring-indigo-600/20">
                <BedDouble className="h-3 w-3" aria-hidden="true" />
                {popoverStay.isCheckIn ? "Check-in" : popoverStay.isCheckOut ? "Check-out" : "Accommodation"}
              </span>
              <h4 className="mt-1 truncate text-sm font-semibold text-slate-900">{popoverStay.accommodation.name}</h4>
              <p className="text-xs text-slate-600">{formatStayDateRange(popoverStay.accommodation.check_in_date, popoverStay.accommodation.check_out_date)}</p>
              {formatStayTimes(popoverStay.accommodation.check_in_time, popoverStay.accommodation.check_out_time) && (
                <p className="text-[11px] text-slate-500">{formatStayTimes(popoverStay.accommodation.check_in_time, popoverStay.accommodation.check_out_time)}</p>
              )}
              {popoverStay.accommodation.address && <p className="mt-0.5 text-xs text-slate-500">{popoverStay.accommodation.address}</p>}
            </div>
            <button type="button" aria-label="Close stay details" onClick={() => setPopoverStayId(null)} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          {(popoverStay.accommodation.booking_ref || isSafeHttpUrl(popoverStay.accommodation.url)) && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
              {popoverStay.accommodation.booking_ref ? (
                <CopyButton text={popoverStay.accommodation.booking_ref} label={popoverStay.accommodation.booking_ref} ariaLabel={`Copy booking reference for ${popoverStay.accommodation.name}`} />
              ) : <span />}
              {isSafeHttpUrl(popoverStay.accommodation.url) && (
                <a href={popoverStay.accommodation.url!} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:underline">
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />Booking link
                </a>
              )}
            </div>
          )}
        </div>
      )}

      {popoverHub && (
        <div role="dialog" aria-label={popoverHub.label} className="absolute bottom-4 left-3 z-20 w-72 max-w-[calc(100%-1.5rem)] rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700 ring-1 ring-sky-600/20">
                <Route className="h-3 w-3" aria-hidden="true" />
                {getTransportModeMeta(popoverHub.transport.mode).label} &middot; {popoverHub.role === "origin" ? "Departure hub" : "Arrival hub"}
              </span>
              <h4 className="mt-1 truncate text-sm font-semibold text-slate-900">{popoverHub.label}</h4>
              <p className="text-xs text-slate-600">{popoverHub.transport.title}</p>
              <p className="text-[11px] text-slate-500">{formatTransportSchedule(popoverHub.transport)}</p>
            </div>
            <button type="button" aria-label="Close hub details" onClick={() => setPopoverHubId(null)} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          {popoverHub.transport.booking_ref && (
            <div className="mt-2 border-t border-slate-100 pt-2">
              <CopyButton text={popoverHub.transport.booking_ref} label={popoverHub.transport.booking_ref} ariaLabel={`Copy booking reference for ${popoverHub.transport.title}`} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}