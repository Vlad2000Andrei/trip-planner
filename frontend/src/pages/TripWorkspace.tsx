import { useEffect, useState } from "react";
import { ArrowLeft, Calendar } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { ApiError, isAbortError } from "../api/client";
import { getTrip, type TripSummary } from "../api/trips";
import { BaseMap } from "../components/BaseMap";
import { DEFAULT_MAP_CENTER, DEFAULT_MAP_ZOOM } from "../components/mapConfig";
import { formatTripDateRange } from "../utils/trips";

export function TripWorkspace() {
  const { tripId } = useParams<{ tripId: string }>();
  const [trip, setTrip] = useState<TripSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!tripId) return;
    const controller = new AbortController();
    setTrip(null);
    setError(null);
    getTrip(tripId, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setTrip(data);
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted && !isAbortError(err)) {
          setError(err instanceof ApiError ? err.message : "Unable to load trip");
        }
      });
    return () => controller.abort();
  }, [tripId]);

  const mapCenter: [number, number] =
    trip?.center_lng != null && trip?.center_lat != null ? [trip.center_lng, trip.center_lat] : DEFAULT_MAP_CENTER;

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-2.5">
        <div className="flex items-center gap-3">
          <Link to="/" className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to trips
          </Link>
          <h2 className="text-base font-semibold text-slate-900">
            {trip ? trip.title : error ? "Trip unavailable" : "Loading trip..."}
          </h2>
          {trip && (
            <span className="inline-flex items-center gap-1 text-xs text-slate-600">
              <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
              {formatTripDateRange(trip.start_date, trip.end_date)}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 text-xs text-slate-500">
          <span className="rounded-md bg-slate-100 px-2.5 py-1 font-medium text-slate-700">Shortlists</span>
          <span className="rounded-md px-2.5 py-1">Day Planner</span>
          <span className="rounded-md px-2.5 py-1">Logistics</span>
        </div>
      </div>
      {error && <div role="alert" className="border-b border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800">{error}</div>}
      <div className="relative flex min-h-0 flex-1">
        <BaseMap center={mapCenter} zoom={trip?.default_zoom ?? DEFAULT_MAP_ZOOM} className="flex-1" />
      </div>
    </section>
  );
}
