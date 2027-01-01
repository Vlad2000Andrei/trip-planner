import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, Calendar, Compass, Loader2, Plus, RefreshCw } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { ApiError, isAbortError } from "../api/client";
import { addDayStop, deleteDayStop, getDayRoute, listDays, reorderDayStops, updateDay, updateDayStop, type DayRouteResponse, type DayStop, type DayWithStops, type OptimizeDayResponse, type UpdateDayRequest, type UpdateDayStopRequest } from "../api/days";
import { deleteAccommodation, deleteTransport, listAccommodations, listTransports, type Accommodation, type Transport } from "../api/logistics";
import { deletePlace, listPlaces, type Place } from "../api/places";
import { getTrip, type TripSummary } from "../api/trips";
import { AccommodationFormModal } from "../components/AccommodationFormModal";
import { DayPlannerPanel } from "../components/DayPlannerPanel";
import { LogisticsPanel } from "../components/LogisticsPanel";
import { MobileBookingsView } from "../components/MobileBookingsView";
import { MobileMapView } from "../components/MobileMapView";
import { MobileNav, type MobileTab } from "../components/MobileNav";
import { MobileTodayView } from "../components/MobileTodayView";
import { OptimizePreviewModal } from "../components/OptimizePreviewModal";
import { PlaceFormModal } from "../components/PlaceFormModal";
import { PullShortlistModal } from "../components/PullShortlistModal";
import { ShortlistPanel } from "../components/ShortlistPanel";
import { TransportFormModal } from "../components/TransportFormModal";
import { TripMap } from "../components/TripMap";
import { DEFAULT_MAP_ZOOM } from "../components/mapConfig";
import { useGeolocation } from "../hooks/useGeolocation";
import { useIsMobile } from "../hooks/useMediaQuery";
import { resolveTodayOrFirstDay } from "../utils/date";
import { addStopToDay, addStopToPlaces, formatDayTabDate, removeStopFromDay, removeStopFromPlaces } from "../utils/days";
import { getTransportFocusPoint, hasStayCoords } from "../utils/logistics";
import { formatTripDateRange } from "../utils/trips";

export type WorkspaceTab = "day-planner" | "shortlists" | "logistics";

export interface TripWorkspaceProps {
  onAddPlace?: () => void;
  initialTab?: WorkspaceTab;
}

const TABS: readonly { id: WorkspaceTab; label: string }[] = [
  { id: "day-planner", label: "Day Planner" },
  { id: "shortlists", label: "Shortlists" },
  { id: "logistics", label: "Logistics" },
];

function RetryAlert({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800">
      <div className="flex items-center gap-2">
        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{message}</span>
      </div>
      <button type="button" onClick={onRetry} className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-white px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50">
        <RefreshCw className="h-3 w-3" aria-hidden="true" />
        Retry
      </button>
    </div>
  );
}

export function TripWorkspace({ onAddPlace, initialTab = "shortlists" }: TripWorkspaceProps) {
  const { tripId } = useParams<{ tripId: string }>();
  const isMobile = useIsMobile();
  const geolocation = useGeolocation();
  const [sortByDistance, setSortByDistance] = useState(false);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(initialTab);
  const [mobileTab, setMobileTab] = useState<MobileTab>("today");
  const [trip, setTrip] = useState<TripSummary | null>(null);
  const [tripLoading, setTripLoading] = useState(true);
  const [tripError, setTripError] = useState<{ notFound: boolean; message: string } | null>(null);
  const [tripReloadToken, setTripReloadToken] = useState(0);

  const [places, setPlaces] = useState<Place[]>([]);
  const [placesLoading, setPlacesLoading] = useState(true);
  const [placesError, setPlacesError] = useState<string | null>(null);
  const [placesReloadToken, setPlacesReloadToken] = useState(0);
  const [days, setDays] = useState<DayWithStops[]>([]);
  const [daysLoading, setDaysLoading] = useState(true);
  const [daysError, setDaysError] = useState<string | null>(null);
  const [daysReloadToken, setDaysReloadToken] = useState(0);
  const [accommodations, setAccommodations] = useState<Accommodation[]>([]);
  const [staysLoading, setStaysLoading] = useState(true);
  const [staysError, setStaysError] = useState<string | null>(null);
  const [staysReloadToken, setStaysReloadToken] = useState(0);
  const [transports, setTransports] = useState<Transport[]>([]);
  const [transportsLoading, setTransportsLoading] = useState(true);
  const [transportsError, setTransportsError] = useState<string | null>(null);
  const [transportsReloadToken, setTransportsReloadToken] = useState(0);
  const [activeDayId, setActiveDayId] = useState<string | null>(null);
  const [includeHotelAnchors, setIncludeHotelAnchors] = useState(false);
  const [dayRoute, setDayRoute] = useState<DayRouteResponse | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [routeReloadToken, setRouteReloadToken] = useState(0);
  const [reorderingCounts, setReorderingCounts] = useState<Record<string, number>>({});
  const [pullShortlistOpen, setPullShortlistOpen] = useState(false);
  const [optimizeOpen, setOptimizeOpen] = useState(false);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [hoveredPlaceId, setHoveredPlaceId] = useState<string | null>(null);
  const [focusPoint, setFocusPoint] = useState<{ lat: number; lng: number; seq: number } | null>(null);
  const [dropPinMode, setDropPinMode] = useState(false);
  const [placeModal, setPlaceModal] = useState<{ place: Place | null; initialCoords?: { lat: number; lng: number } | null } | null>(null);
  const [stayModal, setStayModal] = useState<{ stay: Accommodation | null } | null>(null);
  const [transportModal, setTransportModal] = useState<{ transport: Transport | null } | null>(null);
  const tabRefs = useRef<Partial<Record<WorkspaceTab, HTMLButtonElement | null>>>({});
  const daysRef = useRef<DayWithStops[]>(days);
  daysRef.current = days;
  const reorderSeqRef = useRef<Record<string, number>>({});
  const focusSeqRef = useRef(0);
  const tripIdRef = useRef(tripId);
  tripIdRef.current = tripId;
  const optimizeRefreshAbortRef = useRef<AbortController | null>(null);
  const daysRefreshAbortRef = useRef<AbortController | null>(null);
  const pendingAutoSortRef = useRef(false);

  useEffect(() => {
    optimizeRefreshAbortRef.current?.abort(); daysRefreshAbortRef.current?.abort();
    pendingAutoSortRef.current = false;
    setSortByDistance(false);
    setMobileTab("today");
    setSelectedPlaceId(null); setHoveredPlaceId(null); setFocusPoint(null); setDropPinMode(false); setPlaceModal(null); setStayModal(null); setTransportModal(null);
    setActiveDayId(null); setIncludeHotelAnchors(false); setDayRoute(null); setRouteLoading(false); setRouteError(null); setReorderingCounts({}); setPullShortlistOpen(false); setOptimizeOpen(false);
    return () => { optimizeRefreshAbortRef.current?.abort(); daysRefreshAbortRef.current?.abort(); };
  }, [tripId]);

  useEffect(() => {
    if (geolocation.status === "ready" && geolocation.coords && pendingAutoSortRef.current) {
      pendingAutoSortRef.current = false;
      setSortByDistance(true);
    } else if (geolocation.status === "error") {
      pendingAutoSortRef.current = false;
    }
  }, [geolocation.status, geolocation.coords]);

  useEffect(() => {
    if (!tripId) {
      setTrip(null); setTripLoading(false); setTripError({ notFound: true, message: "Missing trip ID" });
      return;
    }
    const controller = new AbortController();
    setTrip(null); setTripLoading(true); setTripError(null);
    getTrip(tripId, controller.signal)
      .then((data) => { if (!controller.signal.aborted) { setTrip(data); setTripLoading(false); } })
      .catch((err: unknown) => {
        if (!controller.signal.aborted && !isAbortError(err)) {
          setTripError({
            notFound: err instanceof ApiError && err.status === 404,
            message: err instanceof ApiError ? err.message : "Unable to load trip",
          });
          setTripLoading(false);
        }
      });
    return () => controller.abort();
  }, [tripId, tripReloadToken]);

  useEffect(() => {
    if (!tripId) {
      setPlaces([]); setPlacesLoading(false); setPlacesError(null);
      return;
    }
    const controller = new AbortController();
    setPlaces([]); setPlacesLoading(true); setPlacesError(null);
    listPlaces(tripId, undefined, controller.signal)
      .then((data) => { if (!controller.signal.aborted) { setPlaces(data); setPlacesLoading(false); } })
      .catch((err: unknown) => {
        if (!controller.signal.aborted && !isAbortError(err)) {
          setPlacesError(err instanceof ApiError ? err.message : "Unable to load saved places");
          setPlacesLoading(false);
        }
      });
    return () => controller.abort();
  }, [tripId, tripReloadToken, placesReloadToken]);

  useEffect(() => {
    if (!tripId) {
      setDays([]); setDaysLoading(false); setDaysError(null);
      return;
    }
    const controller = new AbortController();
    setDays([]); setDaysLoading(true); setDaysError(null);
    listDays(tripId, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        const safeDays = Array.isArray(data) ? data : [];
        setDays(safeDays);
        setActiveDayId((cur) => (cur && safeDays.some((d) => d.id === cur) ? cur : resolveTodayOrFirstDay(safeDays)?.id ?? null));
        setDaysLoading(false);
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted && !isAbortError(err)) {
          setDaysError(err instanceof ApiError ? err.message : "Unable to load trip days");
          setDaysLoading(false);
        }
      });
    return () => controller.abort();
  }, [tripId, tripReloadToken, daysReloadToken]);

  useEffect(() => {
    if (!tripId) { setAccommodations([]); setStaysLoading(false); setStaysError(null); return; }
    const ctrl = new AbortController();
    setAccommodations([]); setStaysLoading(true); setStaysError(null);
    listAccommodations(tripId, ctrl.signal)
      .then((data) => { if (!ctrl.signal.aborted) { setAccommodations(Array.isArray(data) ? data : []); setStaysLoading(false); } })
      .catch((err: unknown) => {
        if (!ctrl.signal.aborted && !isAbortError(err)) {
          setStaysError(err instanceof ApiError ? err.message : "Unable to load accommodations");
          setStaysLoading(false);
        }
      });
    return () => ctrl.abort();
  }, [tripId, tripReloadToken, staysReloadToken]);

  useEffect(() => {
    if (!tripId) { setTransports([]); setTransportsLoading(false); setTransportsError(null); return; }
    const ctrl = new AbortController();
    setTransports([]); setTransportsLoading(true); setTransportsError(null);
    listTransports(tripId, ctrl.signal)
      .then((data) => { if (!ctrl.signal.aborted) { setTransports(Array.isArray(data) ? data : []); setTransportsLoading(false); } })
      .catch((err: unknown) => {
        if (!ctrl.signal.aborted && !isAbortError(err)) {
          setTransportsError(err instanceof ApiError ? err.message : "Unable to load transports");
          setTransportsLoading(false);
        }
      });
    return () => ctrl.abort();
  }, [tripId, tripReloadToken, transportsReloadToken]);

  const activeDay = days.find((d) => d.id === activeDayId) ?? days[0] ?? null;
  const anchorStay = activeDay?.staying_accommodations.find(hasStayCoords) ?? null;
  const hasAnchoredStay = includeHotelAnchors && Boolean(anchorStay);
  const routeDayId = activeDay && activeDay.stops.length >= (hasAnchoredStay ? 1 : 2) ? activeDay.id : null;
  const isReorderingRouteDay = Boolean(routeDayId && (reorderingCounts[routeDayId] ?? 0) > 0);
  const activeDayRouteKey = activeDay && activeDay.stops.length >= (hasAnchoredStay ? 1 : 2)
    ? `${activeDay.id}|${activeDay.default_travel_mode}|${hasAnchoredStay ? `${anchorStay!.id}:${anchorStay!.lat},${anchorStay!.lng}` : "0"}|${activeDay.stops.map((s) => `${s.id}:${s.travel_mode_to_next ?? ""}:${s.place.lat},${s.place.lng}`).join(";")}`
    : null;

  useEffect(() => {
    if (!tripId || !routeDayId || !activeDayRouteKey) {
      setDayRoute(null); setRouteLoading(false); setRouteError(null);
      return;
    }
    if (isReorderingRouteDay) {
      setDayRoute(null); setRouteLoading(true); setRouteError(null);
      return;
    }
    const controller = new AbortController();
    setDayRoute(null); setRouteLoading(true); setRouteError(null);
    getDayRoute(routeDayId, hasAnchoredStay ? { includeHotelAnchors: true } : undefined, controller.signal)
      .then((data) => { if (!controller.signal.aborted) { setDayRoute(data); setRouteLoading(false); } })
      .catch((err: unknown) => {
        if (!controller.signal.aborted && !isAbortError(err)) {
          setDayRoute(null);
          setRouteError(err instanceof ApiError ? err.message : "Route estimates unavailable");
          setRouteLoading(false);
        }
      });
    return () => controller.abort();
  }, [tripId, routeDayId, activeDayRouteKey, hasAnchoredStay, isReorderingRouteDay, routeReloadToken]);

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    const keyMap: Record<string, number> = {
      ArrowRight: (idx + 1) % TABS.length, ArrowLeft: (idx - 1 + TABS.length) % TABS.length, Home: 0, End: TABS.length - 1,
    };
    const nextIdx = keyMap[e.key];
    if (nextIdx !== undefined) {
      e.preventDefault();
      const target = TABS[nextIdx];
      setActiveTab(target.id);
      tabRefs.current[target.id]?.focus();
    }
  };

  const handleAddPlaceClick = () => {
    if (!trip) return;
    if (onAddPlace) { onAddPlace(); return; }
    setActiveTab("shortlists");
    setMobileTab("shortlists");
    setPlaceModal({ place: null });
  };

  const handlePlaceSaved = (saved: Place) => {
    const { scheduled_days: _, ...stopPlace } = saved;
    setPlaces((prev) => (prev.some((p) => p.id === saved.id) ? prev.map((p) => (p.id === saved.id ? saved : p)) : [saved, ...prev]));
    setDays((prev) => prev.map((d) => ({ ...d, stops: d.stops.map((s) => (s.place_id === saved.id ? { ...s, place: stopPlace } : s)) })));
    setSelectedPlaceId(saved.id);
    setPlaceModal(null);
  };

  const handleDeletePlace = async (place: Place) => {
    await deletePlace(place.id);
    setPlaces((prev) => prev.filter((p) => p.id !== place.id));
    setDays((prev) => prev.map((d) => ({
      ...d,
      stops: d.stops.filter((s) => s.place_id !== place.id).map((s, position) => ({ ...s, position })),
    })));
    setSelectedPlaceId((cur) => (cur === place.id ? null : cur));
  };

  const handleUpdateDay = async (dayId: string, payload: UpdateDayRequest) => {
    const updated = await updateDay(dayId, payload);
    setDays((prev) => prev.map((d) => (
      d.id === dayId
        ? { ...d, title: updated.title, default_travel_mode: updated.default_travel_mode, notes: updated.notes, updated_at: updated.updated_at }
        : d
    )));
  };

  const handleUpdateStop = async (stopId: string, payload: UpdateDayStopRequest) => {
    const updated = await updateDayStop(stopId, payload);
    setDays((prev) => prev.map((d) => (d.id === updated.day_id ? { ...d, stops: d.stops.map((s) => (s.id === stopId ? updated : s)) } : d)));
  };

  const handleRemoveStop = async (stop: DayStop) => {
    await deleteDayStop(stop.id);
    setDays((prev) => prev.map((d) => (d.id === stop.day_id ? removeStopFromDay(d, stop.id) : d)));
    setPlaces((prev) => removeStopFromPlaces(prev, stop.id));
  };

  const handleAddPlaceIdToDay = async (placeId: string) => {
    if (!activeDay) return;
    const stop = await addDayStop(activeDay.id, { place_id: placeId });
    setDays((prev) => prev.map((d) => (d.id === activeDay.id ? addStopToDay(d, stop) : d)));
    setPlaces((prev) => addStopToPlaces(prev, activeDay, stop));
  };

  const handleAddPlaceToDay = (place: Place) => handleAddPlaceIdToDay(place.id);

  const handleReorderStops = async (dayId: string, nextStops: DayStop[]) => {
    const seq = (reorderSeqRef.current[dayId] ?? 0) + 1;
    reorderSeqRef.current[dayId] = seq;
    const prevIds = (daysRef.current.find((d) => d.id === dayId)?.stops ?? []).map((s) => s.id);
    setReorderingCounts((prev) => ({ ...prev, [dayId]: (prev[dayId] ?? 0) + 1 }));
    setDays((prev) => prev.map((d) => (d.id === dayId ? { ...d, stops: nextStops } : d)));
    try {
      const updated = await reorderDayStops(dayId, nextStops.map((s) => s.id));
      if (reorderSeqRef.current[dayId] === seq) setDays((prev) => prev.map((d) => (d.id === dayId ? updated : d)));
    } catch (err) {
      if (reorderSeqRef.current[dayId] === seq) {
        setDays((prev) => prev.map((d) => {
          if (d.id !== dayId) return d;
          const byId = new Map(d.stops.map((s) => [s.id, s]));
          const restored = prevIds.map((id) => byId.get(id)).filter((s): s is DayStop => Boolean(s));
          const extras = d.stops.filter((s) => !prevIds.includes(s.id));
          return { ...d, stops: [...restored, ...extras].map((s, position) => ({ ...s, position })) };
        }));
      }
      throw err;
    } finally {
      setReorderingCounts((prev) => ({ ...prev, [dayId]: Math.max(0, (prev[dayId] ?? 1) - 1) }));
    }
  };

  const handleOptimizationApplied = async (result: OptimizeDayResponse) => {
    if (!trip) return;
    reorderSeqRef.current[result.day_id] = (reorderSeqRef.current[result.day_id] ?? 0) + 1;
    optimizeRefreshAbortRef.current?.abort();
    const controller = new AbortController();
    optimizeRefreshAbortRef.current = controller;
    let nextDays: DayWithStops[] | null = null;
    try {
      const fetched = await listDays(trip.id, controller.signal);
      nextDays = Array.isArray(fetched) ? fetched : null;
    } catch (err: unknown) {
      if (controller.signal.aborted || isAbortError(err)) return;
    }
    if (controller.signal.aborted || tripIdRef.current !== trip.id) return;
    setDays((prev) => nextDays ?? prev.map((d) => (d.id === result.day_id ? { ...d, stops: result.stops } : d)));
    setRouteReloadToken((n) => n + 1);
  };

  const refreshDaysSilently = async (targetTripId: string) => {
    daysRefreshAbortRef.current?.abort();
    const controller = new AbortController();
    daysRefreshAbortRef.current = controller;
    try {
      const fetched = await listDays(targetTripId, controller.signal);
      if (!controller.signal.aborted && tripIdRef.current === targetTripId && Array.isArray(fetched)) setDays(fetched);
    } catch (err: unknown) {
      if (controller.signal.aborted || isAbortError(err)) return;
    }
  };

  const handleStaySaved = (saved: Accommodation) => {
    setAccommodations((prev) => (prev.some((s) => s.id === saved.id) ? prev.map((s) => (s.id === saved.id ? saved : s)) : [...prev, saved]));
    setStayModal(null);
    if (trip) void refreshDaysSilently(trip.id);
  };

  const handleDeleteStay = async (stay: Accommodation) => {
    await deleteAccommodation(stay.id);
    setAccommodations((prev) => prev.filter((s) => s.id !== stay.id));
    if (trip) void refreshDaysSilently(trip.id);
  };

  const handleFocusStay = (stay: Accommodation) => {
    if (!hasStayCoords(stay)) return;
    setSelectedPlaceId(null);
    focusSeqRef.current += 1;
    setFocusPoint({ lat: stay.lat, lng: stay.lng, seq: focusSeqRef.current });
  };

  const handleTransportSaved = (saved: Transport) => {
    setTransports((prev) => (prev.some((t) => t.id === saved.id) ? prev.map((t) => (t.id === saved.id ? saved : t)) : [...prev, saved]));
    setTransportModal(null);
    if (trip) void refreshDaysSilently(trip.id);
  };

  const handleDeleteTransport = async (transport: Transport) => {
    await deleteTransport(transport.id);
    setTransports((prev) => prev.filter((t) => t.id !== transport.id));
    if (trip) void refreshDaysSilently(trip.id);
  };

  const handleFocusTransport = (transport: Transport) => {
    const pt = getTransportFocusPoint(transport);
    if (!pt) return;
    setSelectedPlaceId(null);
    focusSeqRef.current += 1;
    setFocusPoint({ lat: pt.lat, lng: pt.lng, seq: focusSeqRef.current });
  };

  const tripCenter =
    trip?.center_lat != null && trip?.center_lng != null ? { lat: trip.center_lat, lng: trip.center_lng } : null;

  const tripStatusNotice = tripLoading ? (
    <div role="status" aria-label="Loading trip" className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 py-12 text-sm text-slate-600">
      <Loader2 className="h-4 w-4 animate-spin text-sky-600" aria-hidden="true" />
      Loading trip...
    </div>
  ) : tripError?.notFound ? (
    <div className="rounded-xl border border-slate-200 bg-slate-50 px-5 py-8 text-center">
      <Compass className="mx-auto h-8 w-8 text-slate-400" aria-hidden="true" />
      <h3 className="mt-3 text-base font-semibold text-slate-900">Trip not found</h3>
      <p className="mt-1 text-xs text-slate-600">{tripError.message}</p>
      <Link to="/" className="mt-4 inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        Return to all trips
      </Link>
    </div>
  ) : tripError ? (
    <RetryAlert message={tripError.message} onRetry={() => setTripReloadToken((n) => n + 1)} />
  ) : null;

  const placesContent = (
    <div className="space-y-3">
      {placesLoading && (
        <div role="status" aria-label="Loading saved places" className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-4 text-xs text-slate-600">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-600" aria-hidden="true" />
          Loading saved places...
        </div>
      )}
      {!placesLoading && placesError && (
        <RetryAlert message={placesError} onRetry={() => setPlacesReloadToken((n) => n + 1)} />
      )}
      {!placesLoading && !placesError && (
        <ShortlistPanel
          places={places}
          userCoords={geolocation.coords}
          sortByDistance={sortByDistance}
          onSortByDistanceChange={setSortByDistance}
          selectedPlaceId={selectedPlaceId}
          hoveredPlaceId={hoveredPlaceId}
          onSelectPlace={(p) => {
            setSelectedPlaceId(p.id);
            if (isMobile) setMobileTab("map");
          }}
          onHoverPlace={(p) => setHoveredPlaceId(p?.id ?? null)}
          onAddPlace={() => setPlaceModal({ place: null })}
          onEditPlace={(p) => setPlaceModal({ place: p })}
          onDeletePlace={handleDeletePlace}
        />
      )}
    </div>
  );

  const handleNearMe = () => {
    pendingAutoSortRef.current = true;
    geolocation.requestLocation();
  };

  const handleClearLocation = () => {
    pendingAutoSortRef.current = false;
    setSortByDistance(false);
    geolocation.clearLocation();
  };

  const sharedMapProps = {
    places,
    accommodations,
    transports,
    activeDay,
    dayRoute,
    tripCenter,
    tripZoom: trip?.default_zoom ?? DEFAULT_MAP_ZOOM,
    fitKey: trip?.id ?? null,
    selectedPlaceId,
    hoveredPlaceId,
    focusPoint,
    dropPinMode,
    onAddToDay: activeDay ? handleAddPlaceIdToDay : undefined,
    onSelectPlace: (p: Place | null) => setSelectedPlaceId(p?.id ?? null),
    onHoverPlace: setHoveredPlaceId,
    onEditPlace: (p: Place) => setPlaceModal({ place: p }),
    onToggleDropPin: trip ? () => setDropPinMode((v) => !v) : undefined,
    onDropPin: (coords: { lat: number; lng: number }) => {
      setDropPinMode(false);
      setActiveTab("shortlists");
      setMobileTab("shortlists");
      setPlaceModal({ place: null, initialCoords: coords });
    },
  };

  const mapElement = <TripMap {...sharedMapProps} />;

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white py-2.5 pr-[calc(1rem+env(safe-area-inset-right))] pl-[calc(1rem+env(safe-area-inset-left))]">
        <div className="flex flex-wrap items-center gap-3">
          <Link to="/" aria-label="Back to trips" className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Trips</span>
          </Link>
          <h2 className="text-base font-semibold text-slate-900">
            {trip ? trip.title : tripError?.notFound ? "Trip unavailable" : tripError ? "Error loading trip" : "Loading trip..."}
          </h2>
          {trip && (
            <span className="inline-flex items-center gap-1 text-xs text-slate-600">
              <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
              {formatTripDateRange(trip.start_date, trip.end_date)}
            </span>
          )}
        </div>
        <button type="button" disabled={!trip} onClick={handleAddPlaceClick} className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white shadow-xs hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-50">
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          Add Place
        </button>
      </header>

      {isMobile ? (
        <div className="flex min-h-0 flex-1 flex-col">
          {tripStatusNotice ? (
            <div className="min-h-0 flex-1 overflow-y-auto pt-4 pr-[calc(1rem+env(safe-area-inset-right))] pb-[calc(5rem+env(safe-area-inset-bottom))] pl-[calc(1rem+env(safe-area-inset-left))]">{tripStatusNotice}</div>
          ) : trip && mobileTab === "map" ? (
            <div className="relative min-h-[320px] flex-1 pb-[calc(4rem+env(safe-area-inset-bottom))]">
              <MobileMapView
                {...sharedMapProps}
                geolocation={geolocation}
                onRequestLocation={handleNearMe}
                onClearLocation={handleClearLocation}
              />
            </div>
          ) : (
            <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto pt-4 pr-[calc(1rem+env(safe-area-inset-right))] pb-[calc(5rem+env(safe-area-inset-bottom))] pl-[calc(1rem+env(safe-area-inset-left))]">
              {trip && mobileTab === "today" && (
                daysLoading ? (
                  <div role="status" aria-label="Loading trip days" className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-4 text-xs text-slate-600">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-600" aria-hidden="true" />
                    Loading trip days...
                  </div>
                ) : daysError ? (
                  <RetryAlert message={daysError} onRetry={() => setDaysReloadToken((n) => n + 1)} />
                ) : (
                  <MobileTodayView days={days} activeDayId={activeDayId} dayRoute={dayRoute} onSelectDay={setActiveDayId} onOpenTab={setMobileTab} />
                )
              )}
              {trip && mobileTab === "shortlists" && placesContent}
              {trip && mobileTab === "bookings" && (
                <MobileBookingsView
                  accommodations={accommodations}
                  transports={transports}
                  staysLoading={staysLoading}
                  staysError={staysError}
                  onRetryStays={() => setStaysReloadToken((n) => n + 1)}
                  transportsLoading={transportsLoading}
                  transportsError={transportsError}
                  onRetryTransports={() => setTransportsReloadToken((n) => n + 1)}
                />
              )}
            </div>
          )}
          <MobileNav activeTab={mobileTab} onSelectTab={setMobileTab} />
        </div>
      ) : (
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <aside className="flex min-h-0 w-full flex-col border-b border-slate-200 bg-white md:w-[40%] md:min-w-[360px] md:max-w-[540px] md:border-r md:border-b-0">
          <div role="tablist" aria-label="Workspace sections" className="flex border-b border-slate-200 px-2 pt-2">
            {TABS.map((tab, idx) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id} ref={(el) => { tabRefs.current[tab.id] = el; }}
                  type="button" role="tab" id={`tab-${tab.id}`} aria-selected={selected} aria-controls={`panel-${tab.id}`}
                  tabIndex={selected ? 0 : -1} onClick={() => setActiveTab(tab.id)} onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  className={`border-b-2 px-3 py-2 text-xs font-medium transition ${selected ? "border-sky-600 text-sky-700" : "border-transparent text-slate-600 hover:text-slate-900"}`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div role="tabpanel" id={`panel-${activeTab}`} aria-labelledby={`tab-${activeTab}`} className="min-h-0 flex-1 overflow-y-auto p-4">
            {tripStatusNotice}

            {!tripStatusNotice && trip && activeTab === "day-planner" && (
              <div className="space-y-3">
                {daysLoading && (
                  <div role="status" aria-label="Loading trip days" className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-4 text-xs text-slate-600">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-600" aria-hidden="true" />
                    Loading trip days...
                  </div>
                )}
                {!daysLoading && daysError && (
                  <RetryAlert message={daysError} onRetry={() => setDaysReloadToken((n) => n + 1)} />
                )}
                {!daysLoading && !daysError && (
                  <DayPlannerPanel
                    days={days}
                    activeDayId={activeDayId}
                    dayRoute={dayRoute}
                    routeLoading={routeLoading}
                    routeError={routeError}
                    includeHotelAnchors={includeHotelAnchors}
                    onToggleHotelAnchors={setIncludeHotelAnchors}
                    onRetryRoute={() => setRouteReloadToken((n) => n + 1)}
                    onSelectDay={setActiveDayId}
                    onUpdateDay={handleUpdateDay}
                    onUpdateStop={handleUpdateStop}
                    onRemoveStop={handleRemoveStop}
                    onReorderStops={handleReorderStops}
                    onSelectPlace={(placeId) => setSelectedPlaceId(placeId)}
                    onHoverPlace={setHoveredPlaceId}
                    onFocusStay={handleFocusStay}
                    onFocusTransport={handleFocusTransport}
                    onPullFromShortlist={activeDay ? () => setPullShortlistOpen(true) : undefined}
                    onOptimizeDay={activeDay ? () => setOptimizeOpen(true) : undefined}
                  />
                )}
              </div>
            )}

            {!tripStatusNotice && trip && activeTab === "logistics" && (
              <LogisticsPanel
                accommodations={accommodations}
                transports={transports}
                staysLoading={staysLoading}
                staysError={staysError}
                onRetryStays={() => setStaysReloadToken((n) => n + 1)}
                transportsLoading={transportsLoading}
                transportsError={transportsError}
                onRetryTransports={() => setTransportsReloadToken((n) => n + 1)}
                onAddStay={() => setStayModal({ stay: null })}
                onEditStay={(stay) => setStayModal({ stay })}
                onDeleteStay={handleDeleteStay}
                onFocusStay={handleFocusStay}
                onAddTransport={() => setTransportModal({ transport: null })}
                onEditTransport={(transport) => setTransportModal({ transport })}
                onDeleteTransport={handleDeleteTransport}
                onFocusTransport={handleFocusTransport}
              />
            )}

            {!tripStatusNotice && trip && activeTab === "shortlists" && placesContent}
          </div>
        </aside>

        <div className="relative min-h-[320px] flex-1 md:w-[60%]">
          {mapElement}
        </div>
      </div>
      )}

      {placeModal && trip && (
        <PlaceFormModal
          key={placeModal.place?.id ?? "create"}
          tripId={trip.id}
          tripCenter={tripCenter}
          place={placeModal.place}
          initialCoords={placeModal.initialCoords}
          onClose={() => setPlaceModal(null)}
          onSaved={handlePlaceSaved}
        />
      )}

      {stayModal && trip && (
        <AccommodationFormModal
          key={stayModal.stay?.id ?? "create-stay"}
          tripId={trip.id}
          tripCenter={tripCenter}
          accommodation={stayModal.stay}
          onClose={() => setStayModal(null)}
          onSaved={handleStaySaved}
        />
      )}

      {transportModal && trip && (
        <TransportFormModal
          key={transportModal.transport?.id ?? "create-transport"}
          tripId={trip.id}
          tripCenter={tripCenter}
          transport={transportModal.transport}
          onClose={() => setTransportModal(null)}
          onSaved={handleTransportSaved}
        />
      )}

      {pullShortlistOpen && trip && activeDay && (
        <PullShortlistModal
          dayNumber={activeDay.day_number}
          dayLabel={`${formatDayTabDate(activeDay.date)}${activeDay.title ? ` · ${activeDay.title}` : ""}`}
          dayStops={activeDay.stops}
          places={places}
          tripCenter={tripCenter}
          onAddPlaceToDay={handleAddPlaceToDay}
          onClose={() => setPullShortlistOpen(false)}
        />
      )}

      {optimizeOpen && trip && activeDay && (
        <OptimizePreviewModal
          key={`${activeDay.id}-${hasAnchoredStay ? "anchored" : "plain"}`}
          dayId={activeDay.id}
          dayNumber={activeDay.day_number}
          dayLabel={`${formatDayTabDate(activeDay.date)}${activeDay.title ? ` · ${activeDay.title}` : ""}`}
          stops={activeDay.stops}
          includeHotelAnchors={hasAnchoredStay}
          onApplied={handleOptimizationApplied}
          onClose={() => setOptimizeOpen(false)}
        />
      )}
    </section>
  );
}
