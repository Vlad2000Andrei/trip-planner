import { useEffect, useState } from "react";
import { AlertTriangle, Clock, MapPin, Plus, Search, X } from "lucide-react";
import type { DayStop } from "../api/days";
import type { Place, PlaceCategory } from "../api/places";
import { formatDistance, getDayProximityOrigin, hasFiniteCoords, haversineMeters, sortPlacesByProximity, type LatLng, type ProximityStrategy } from "../utils/geo";
import { CATEGORY_META, DEFAULT_PLACE_FILTER, filterPlaces, formatDuration, PLACE_CATEGORIES, PRIORITY_META } from "../utils/places";

export interface PullShortlistModalProps {
  dayNumber: number; dayLabel?: string; dayStops: DayStop[]; places: Place[]; tripCenter?: LatLng | null;
  onAddPlaceToDay: (place: Place) => Promise<void>; onClose: () => void;
}

export function PullShortlistModal({ dayNumber, dayLabel, dayStops, places, tripCenter, onAddPlaceToDay, onClose }: PullShortlistModalProps) {
  const [category, setCategory] = useState<PlaceCategory | "all">("all");
  const [query, setQuery] = useState("");
  const [originStrategy, setOriginStrategy] = useState<ProximityStrategy>("last_stop");
  const [sortBy, setSortBy] = useState<"proximity" | "name">(() => (getDayProximityOrigin(dayStops, tripCenter) ? "proximity" : "name"));
  const [addingPlaceId, setAddingPlaceId] = useState<string | null>(null);
  const [addError, setAddError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === "Escape" && addingPlaceId === null) onClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [addingPlaceId, onClose]);

  const unscheduled = places.filter((p) => p.scheduled_days.length === 0);
  const origin = getDayProximityOrigin(dayStops, tripCenter, originStrategy);
  const activeSort = origin && sortBy === "proximity" ? origin : null;
  const filtered = filterPlaces(unscheduled, { ...DEFAULT_PLACE_FILTER, category, q: query });
  const ranked = sortPlacesByProximity(filtered, activeSort).map((entry) => ({
    place: entry.place,
    distanceMeters: activeSort ? entry.distanceMeters : origin && hasFiniteCoords(entry.place) ? haversineMeters(origin.lat, origin.lng, entry.place.lat, entry.place.lng) : null,
  }));

  const handleAdd = async (place: Place) => {
    if (addingPlaceId !== null) return;
    setAddingPlaceId(place.id); setAddError(null);
    try { await onAddPlaceToDay(place); }
    catch (err) { setAddError(err instanceof Error ? err.message : "Failed to schedule place"); }
    finally { setAddingPlaceId(null); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="pull-shortlist-title" className="flex max-h-[85vh] w-full max-w-lg flex-col rounded-xl bg-white p-5 shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h3 id="pull-shortlist-title" className="text-base font-semibold text-slate-900">Pull from Shortlist &middot; Day {dayNumber}</h3>
            {dayLabel && <p className="mt-0.5 text-xs text-slate-500">{dayLabel}</p>}
          </div>
          <button type="button" aria-label="Close modal" disabled={addingPlaceId !== null} onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"><X className="h-4 w-4" aria-hidden="true" /></button>
        </div>
        <div className="mt-3 space-y-2">
          <div role="group" aria-label="Filter unscheduled by category" className="flex flex-wrap gap-1.5">
            <button type="button" aria-pressed={category === "all"} onClick={() => setCategory("all")} className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${category === "all" ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}>All</button>
            {PLACE_CATEGORIES.map((cat) => (
              <button key={cat} type="button" aria-pressed={category === cat} onClick={() => setCategory(cat)} className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${category === cat ? "bg-sky-600 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}>{CATEGORY_META[cat].label}</button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <input type="search" aria-label="Search unscheduled places" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search unscheduled places..." className="block w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 focus:border-sky-500 focus:outline-hidden focus:ring-2 focus:ring-sky-500/20" />
            </div>
            {origin && (
              <select aria-label="Sort unscheduled places" value={sortBy} onChange={(e) => setSortBy(e.target.value as "proximity" | "name")} className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-700">
                <option value="proximity">Nearest {origin.source === "trip_center" ? "to trip center" : origin.source === "centroid" ? "to day center" : "to last stop"}</option>
                <option value="name">Name (A–Z)</option>
              </select>
            )}
            {dayStops.length >= 2 && sortBy === "proximity" && (
              <select aria-label="Proximity anchor" value={originStrategy} onChange={(e) => setOriginStrategy(e.target.value as ProximityStrategy)} className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-700">
                <option value="last_stop">From last stop</option>
                <option value="centroid">From day center</option>
              </select>
            )}
          </div>
        </div>
        {addError && <div role="alert" className="mt-3 flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"><AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span>{addError}</span></div>}
        <div className="mt-3 min-h-0 flex-1 overflow-y-auto">
          {unscheduled.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center"><MapPin className="mx-auto h-6 w-6 text-slate-400" aria-hidden="true" /><p className="mt-2 text-xs font-medium text-slate-700">All saved places are already scheduled.</p></div>
          ) : ranked.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center"><p className="text-xs font-medium text-slate-700">No unscheduled places match your filters.</p><button type="button" onClick={() => { setCategory("all"); setQuery(""); }} className="mt-2 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100">Clear filters</button></div>
          ) : (
            <ul className="space-y-2">
              {ranked.map(({ place, distanceMeters }) => {
                const dur = formatDuration(place.estimated_duration_min);
                return (
                  <li key={place.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${CATEGORY_META[place.category].badgeClass}`}>{CATEGORY_META[place.category].label}</span>
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${PRIORITY_META[place.priority].badgeClass}`}>{PRIORITY_META[place.priority].label}</span>
                        {distanceMeters !== null && <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700">{formatDistance(distanceMeters)}</span>}
                      </div>
                      <p className="mt-1 truncate text-sm font-semibold text-slate-900">{place.name}</p>
                      {(place.neighborhood || dur) && <p className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">{place.neighborhood && <span>{place.neighborhood}</span>}{dur && <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" aria-hidden="true" />{dur}</span>}</p>}
                    </div>
                    <button type="button" aria-label={`Add ${place.name} to Day ${dayNumber}`} disabled={addingPlaceId !== null} onClick={() => void handleAdd(place)} className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-50"><Plus className="h-3.5 w-3.5" aria-hidden="true" />{addingPlaceId === place.id ? "Adding..." : `Add to Day ${dayNumber}`}</button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
