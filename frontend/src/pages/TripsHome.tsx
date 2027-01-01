import { useEffect, useState } from "react";
import { AlertTriangle, Calendar, Compass, Loader2, MapPin, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { ApiError, isAbortError } from "../api/client";
import { deleteTrip, listTrips, type TripStatus, type TripSummary } from "../api/trips";
import { TripFormModal } from "../components/TripFormModal";
import { formatCount, formatTripDateRange, groupTripsByStatus } from "../utils/trips";

export interface TripsHomeProps {
  onCreateTrip?: () => void;
  onEditTrip?: (trip: TripSummary) => void;
}

const SECTIONS: readonly { key: TripStatus; label: string; emptyHint: string }[] = [
  { key: "upcoming", label: "Upcoming", emptyHint: "No upcoming trips." },
  { key: "draft", label: "Draft", emptyHint: "No draft trips." },
  { key: "past", label: "Past", emptyHint: "No past trips." },
];

export function TripsHome({ onCreateTrip, onEditTrip }: TripsHomeProps) {
  const [trips, setTrips] = useState<TripSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [pendingDelete, setPendingDelete] = useState<TripSummary | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [modalState, setModalState] = useState<{ trip: TripSummary | null } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    listTrips(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setTrips(data);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted && !isAbortError(err)) {
          setError(err instanceof ApiError ? err.message : "Unable to load trips");
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [reloadToken]);

  useEffect(() => {
    if (!pendingDelete) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isDeleting) {
        setPendingDelete(null);
        setDeleteError(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pendingDelete, isDeleting]);

  const handleCreateClick = () => (onCreateTrip ? onCreateTrip() : setModalState({ trip: null }));
  const handleEditClick = (trip: TripSummary) => (onEditTrip ? onEditTrip(trip) : setModalState({ trip }));
  const handleTripSaved = (saved: TripSummary) => {
    setTrips((prev) => (prev.some((t) => t.id === saved.id) ? prev.map((t) => (t.id === saved.id ? saved : t)) : [saved, ...prev]));
    setModalState(null);
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete || isDeleting) return;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      await deleteTrip(pendingDelete.id);
      setTrips((prev) => prev.filter((item) => item.id !== pendingDelete.id));
      setPendingDelete(null);
    } catch (err: unknown) {
      setDeleteError(err instanceof ApiError ? err.message : "Failed to delete trip");
    } finally {
      setIsDeleting(false);
    }
  };

  const grouped = groupTripsByStatus(trips);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]">
      <div className="mx-auto max-w-5xl px-4 pt-8 pb-[calc(2rem+env(safe-area-inset-bottom))] sm:px-6">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Your Trips</h2>
            <p className="mt-1 text-sm text-slate-600">Organize upcoming adventures, draft ideas, and past journeys.</p>
          </div>
          <button type="button" onClick={handleCreateClick} className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-sm font-medium text-white shadow-xs hover:bg-sky-700">
            <Plus className="h-4 w-4" aria-hidden="true" />
            New trip
          </button>
        </div>

        {loading && (
          <div role="status" aria-label="Loading trips" className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white py-16 text-sm text-slate-600">
            <Loader2 className="h-4 w-4 animate-spin text-sky-600" aria-hidden="true" />
            Loading trips...
          </div>
        )}

        {!loading && error && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-4 text-sm text-rose-800">
            <div className="flex items-center gap-2"><AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" /><span>{error}</span></div>
            <button type="button" onClick={() => setReloadToken((n) => n + 1)} className="inline-flex items-center gap-1.5 rounded-md border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50">
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />Retry
            </button>
          </div>
        )}

        {!loading && !error && trips.length === 0 && (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
            <Compass className="mx-auto h-10 w-10 text-sky-600" aria-hidden="true" />
            <h3 className="mt-3 text-lg font-semibold text-slate-900">No trips yet</h3>
            <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">Start planning your next itinerary with saved places, daily routes, and booking details.</p>
            <button type="button" onClick={handleCreateClick} className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white shadow-xs hover:bg-sky-700">
              <Plus className="h-4 w-4" aria-hidden="true" />Create your first trip
            </button>
          </div>
        )}

        {!loading && !error && trips.length > 0 && (
          <div className="space-y-8">
            {SECTIONS.map(({ key, label, emptyHint }) => {
              const items = grouped[key];
              const headingId = `trips-section-${key}`;
              return (
                <section key={key} aria-labelledby={headingId}>
                  <div className="mb-3 flex items-center gap-2">
                    <h3 id={headingId} className="text-base font-semibold text-slate-900">{label}</h3>
                    <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs font-medium text-slate-700">{items.length}</span>
                  </div>
                  {items.length === 0 ? (
                    <p className="rounded-xl border border-slate-200 bg-white px-4 py-4 text-sm text-slate-500">{emptyHint}</p>
                  ) : (
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {items.map((trip) => (
                        <article key={trip.id} className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-sky-300">
                          <div>
                            <Link to={`/trips/${trip.id}`} className="text-base font-semibold text-slate-900 hover:text-sky-700">{trip.title}</Link>
                            <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-600">
                              <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                              {formatTripDateRange(trip.start_date, trip.end_date)}
                            </p>
                            {trip.description && <p className="mt-2 line-clamp-2 text-sm text-slate-600">{trip.description}</p>}
                          </div>
                          <div className="mt-4 border-t border-slate-100 pt-3">
                            <div className="flex flex-wrap gap-2 text-xs text-slate-600">
                              <span className="rounded-md bg-slate-100 px-2 py-0.5">{formatCount(trip.day_count, "day")}</span>
                              <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5"><MapPin className="h-3 w-3" aria-hidden="true" />{formatCount(trip.place_count, "place")}</span>
                              <span className="rounded-md bg-slate-100 px-2 py-0.5">{formatCount(trip.accommodation_count, "stay")}</span>
                              <span className="rounded-md bg-slate-100 px-2 py-0.5">{formatCount(trip.transport_count, "transport")}</span>
                            </div>
                            <div className="mt-3 flex items-center justify-end gap-2">
                              <button type="button" aria-label={`Edit ${trip.title}`} onClick={() => handleEditClick(trip)} className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50">Edit</button>
                              <button type="button" aria-label={`Delete ${trip.title}`} onClick={() => { setDeleteError(null); setPendingDelete(trip); }} className="inline-flex items-center gap-1 rounded-md border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50">
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />Delete
                              </button>
                            </div>
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>

      {pendingDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div role="alertdialog" aria-modal="true" aria-labelledby="delete-trip-title" className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
            <h3 id="delete-trip-title" className="text-lg font-semibold text-slate-900">Delete &ldquo;{pendingDelete.title}&rdquo;?</h3>
            <p className="mt-2 text-sm text-slate-600">This will permanently remove the trip along with all its days, shortlisted places, accommodations, and transports.</p>
            {deleteError && <p role="alert" className="mt-3 rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-700">{deleteError}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" disabled={isDeleting} onClick={() => { setPendingDelete(null); setDeleteError(null); }} className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">Cancel</button>
              <button type="button" disabled={isDeleting} onClick={handleConfirmDelete} className="rounded-lg bg-rose-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-rose-700 disabled:opacity-50">{isDeleting ? "Deleting..." : "Delete trip"}</button>
            </div>
          </div>
        </div>
      )}
      {modalState && (
        <TripFormModal
          key={modalState.trip?.id ?? "create"}
          trip={modalState.trip}
          onClose={() => setModalState(null)}
          onSaved={handleTripSaved}
        />
      )}
    </div>
  );
}
