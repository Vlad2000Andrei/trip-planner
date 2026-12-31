import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, Calendar, Compass, Loader2, MapPin, Plus, RefreshCw } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { ApiError, isAbortError } from "../api/client";
import { listPlaces, type Place, type PlaceCategory } from "../api/places";
import { getTrip, type TripSummary } from "../api/trips";
import { BaseMap } from "../components/BaseMap";
import { DEFAULT_MAP_CENTER, DEFAULT_MAP_ZOOM } from "../components/mapConfig";
import { formatCount, formatTripDateRange } from "../utils/trips";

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

const PLACEHOLDERS: Record<"day-planner" | "logistics", { title: string; milestone: string; detail: string }> = {
  "day-planner": {
    title: "Day Planner",
    milestone: "Milestone 3",
    detail: "Day-by-day itinerary, drag-and-drop stop ordering, and travel routes arrive in",
  },
  logistics: {
    title: "Logistics",
    milestone: "Milestone 4",
    detail: "Accommodations, transport bookings, and confirmation references arrive in",
  },
};

const CATEGORY_LABELS: Record<PlaceCategory, string> = {
  food: "Food", coffee: "Coffee", drinks: "Drinks", activity: "Things to Do", other: "Other",
};

const formatScheduledBadge = (place: Place) =>
  place.scheduled_days.length === 0 ? "Unscheduled" : place.scheduled_days.map((d) => `Day ${d.day_number}`).join(", ");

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
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(initialTab);
  const [trip, setTrip] = useState<TripSummary | null>(null);
  const [tripLoading, setTripLoading] = useState(true);
  const [tripError, setTripError] = useState<{ notFound: boolean; message: string } | null>(null);
  const [tripReloadToken, setTripReloadToken] = useState(0);

  const [places, setPlaces] = useState<Place[]>([]);
  const [placesLoading, setPlacesLoading] = useState(true);
  const [placesError, setPlacesError] = useState<string | null>(null);
  const [placesReloadToken, setPlacesReloadToken] = useState(0);
  const [addPlaceHint, setAddPlaceHint] = useState(false);
  const tabRefs = useRef<Partial<Record<WorkspaceTab, HTMLButtonElement | null>>>({});

  useEffect(() => { setAddPlaceHint(false); }, [tripId]);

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
    setAddPlaceHint(true);
  };

  const mapCenter: [number, number] =
    trip?.center_lng != null && trip?.center_lat != null ? [trip.center_lng, trip.center_lat] : DEFAULT_MAP_CENTER;
  const unscheduledCount = places.filter((p) => p.scheduled_days.length === 0).length;

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-2.5">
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
          + Add Place
        </button>
      </header>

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
            {tripLoading && (
              <div role="status" aria-label="Loading trip" className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 py-12 text-sm text-slate-600">
                <Loader2 className="h-4 w-4 animate-spin text-sky-600" aria-hidden="true" />
                Loading trip...
              </div>
            )}

            {!tripLoading && tripError?.notFound && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-5 py-8 text-center">
                <Compass className="mx-auto h-8 w-8 text-slate-400" aria-hidden="true" />
                <h3 className="mt-3 text-base font-semibold text-slate-900">Trip not found</h3>
                <p className="mt-1 text-xs text-slate-600">{tripError.message}</p>
                <Link to="/" className="mt-4 inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Return to all trips
                </Link>
              </div>
            )}

            {!tripLoading && tripError && !tripError.notFound && (
              <RetryAlert message={tripError.message} onRetry={() => setTripReloadToken((n) => n + 1)} />
            )}

            {!tripLoading && !tripError && trip && activeTab !== "shortlists" && (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-5 py-8 text-center">
                <h3 className="text-sm font-semibold text-slate-900">{PLACEHOLDERS[activeTab].title}</h3>
                <p className="mt-1 text-xs text-slate-600">
                  {PLACEHOLDERS[activeTab].detail} <span className="font-medium text-slate-800">{PLACEHOLDERS[activeTab].milestone}</span>.
                </p>
              </div>
            )}

            {!tripLoading && !tripError && trip && activeTab === "shortlists" && (
              <div className="space-y-3">
                {addPlaceHint && (
                  <p className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-800">
                    Place search &amp; creation modal is wired next in issue #26.
                  </p>
                )}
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
                  <>
                    <div className="flex items-center justify-between text-xs text-slate-600">
                      <span className="font-medium text-slate-800">{formatCount(places.length, "saved place")}</span>
                      <span>{formatCount(unscheduledCount, "unscheduled")}</span>
                    </div>
                    {places.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-7 text-center">
                        <MapPin className="mx-auto h-6 w-6 text-slate-400" aria-hidden="true" />
                        <p className="mt-2 text-xs font-medium text-slate-800">No saved places yet</p>
                        <p className="mt-1 text-xs text-slate-500">Shortlist filters and Photon place search arrive in #26.</p>
                      </div>
                    ) : (
                      <ul className="space-y-2">
                        {places.map((place) => (
                          <li key={place.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2">
                            <div className="min-w-0">
                              <p className="truncate text-xs font-medium text-slate-900">{place.name}</p>
                              <p className="text-[11px] text-slate-500">
                                {CATEGORY_LABELS[place.category]}{place.neighborhood ? ` · ${place.neighborhood}` : ""}
                              </p>
                            </div>
                            <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                              {formatScheduledBadge(place)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </aside>

        <div className="relative min-h-[320px] flex-1 md:w-[60%]">
          <BaseMap center={mapCenter} zoom={trip?.default_zoom ?? DEFAULT_MAP_ZOOM} />
        </div>
      </div>
    </section>
  );
}
