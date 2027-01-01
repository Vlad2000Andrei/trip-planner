import { useEffect, useState } from "react";
import { ArrowUpDown, Clock, Coffee, Compass, ExternalLink, MapPin, Navigation, Pencil, Plus, Search, Sparkles, Trash2, Utensils, Wine } from "lucide-react";
import type { Place, PlaceCategory, PlacePriority, PlaceStatus } from "../api/places";
import { formatDistance, hasFiniteCoords, type LatLng } from "../utils/geo";
import { CATEGORY_META, DEFAULT_PLACE_FILTER, filterPlaces, formatDuration, formatScheduledBadge, isSafeHttpUrl, PLACE_CATEGORIES, PLACE_PRIORITIES, PLACE_STATUSES, PRIORITY_META, rankShortlistPlaces, STATUS_META, type PlaceFilterState } from "../utils/places";
import { formatCount } from "../utils/trips";

export interface ShortlistPanelProps {
  places: Place[];
  userCoords?: LatLng | null;
  sortByDistance?: boolean;
  onSortByDistanceChange?: (next: boolean) => void;
  selectedPlaceId?: string | null;
  hoveredPlaceId?: string | null;
  onSelectPlace?: (place: Place) => void;
  onHoverPlace?: (place: Place | null) => void;
  onAddPlace: () => void;
  onEditPlace: (place: Place) => void;
  onDeletePlace: (place: Place) => Promise<void>;
}

const ICONS: Record<PlaceCategory, typeof Utensils> = { food: Utensils, coffee: Coffee, drinks: Wine, activity: Compass, other: Sparkles };

export function ShortlistPanel({
  places, userCoords = null, sortByDistance, onSortByDistanceChange,
  selectedPlaceId, hoveredPlaceId, onSelectPlace, onHoverPlace, onAddPlace, onEditPlace, onDeletePlace,
}: ShortlistPanelProps) {
  const [filter, setFilter] = useState<PlaceFilterState>(DEFAULT_PLACE_FILTER);
  const [internalSortByDistance, setInternalSortByDistance] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<Place | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    if (!pendingDelete) return;
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === "Escape" && !isDeleting) { setPendingDelete(null); setDeleteError(null); } };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pendingDelete, isDeleting]);

  const hasUserCoords = hasFiniteCoords(userCoords);
  const effectiveSortByDistance = hasUserCoords && (sortByDistance ?? internalSortByDistance);
  const filtered = filterPlaces(places, filter);
  const ranked = rankShortlistPlaces(filtered, userCoords, effectiveSortByDistance);
  const unscheduledCount = places.filter((p) => p.scheduled_days.length === 0).length;
  const hasFilters = filter.category !== "all" || filter.priority !== "all" || filter.status !== "all" || filter.unscheduledOnly || filter.q.trim() !== "";

  const handleToggleDistanceSort = () => {
    const next = !effectiveSortByDistance;
    if (sortByDistance === undefined) setInternalSortByDistance(next);
    onSortByDistanceChange?.(next);
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete || isDeleting) return;
    setIsDeleting(true); setDeleteError(null);
    try { await onDeletePlace(pendingDelete); setPendingDelete(null); }
    catch (err: unknown) { setDeleteError(err instanceof Error ? err.message : "Failed to delete place"); }
    finally { setIsDeleting(false); }
  };

  return (
    <div className="space-y-3">
      <div role="group" aria-label="Category filter" className="flex flex-wrap gap-1.5">
        <button type="button" aria-pressed={filter.category === "all"} onClick={() => setFilter((f) => ({ ...f, category: "all" }))}
          className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${filter.category === "all" ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}>All</button>
        {PLACE_CATEGORIES.map((cat) => (
          <button key={cat} type="button" aria-pressed={filter.category === cat} onClick={() => setFilter((f) => ({ ...f, category: cat }))}
            className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${filter.category === cat ? "bg-sky-600 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}>
            {CATEGORY_META[cat].label}
          </button>
        ))}
      </div>

      <div className="space-y-2">
        <div className="relative">
          <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
          <input type="search" aria-label="Search places" value={filter.q} onChange={(e) => setFilter((f) => ({ ...f, q: e.target.value }))}
            placeholder="Search name, neighborhood, tags, notes..."
            className="block w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 focus:border-sky-500 focus:outline-hidden focus:ring-2 focus:ring-sky-500/20" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Filter by priority" value={filter.priority} onChange={(e) => setFilter((f) => ({ ...f, priority: e.target.value as PlacePriority | "all" }))} className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700">
            <option value="all">All priorities</option>
            {PLACE_PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_META[p].label}</option>)}
          </select>
          <select aria-label="Filter by status" value={filter.status} onChange={(e) => setFilter((f) => ({ ...f, status: e.target.value as PlaceStatus | "all" }))} className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700">
            <option value="all">All statuses</option>
            {PLACE_STATUSES.map((s) => <option key={s} value={s}>{STATUS_META[s].label}</option>)}
          </select>
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-700">
            <input type="checkbox" checked={filter.unscheduledOnly} onChange={(e) => setFilter((f) => ({ ...f, unscheduledOnly: e.target.checked }))} className="rounded border-slate-300 text-sky-600 focus:ring-sky-500" />
            Unscheduled only
          </label>
          {hasUserCoords && (
            <button
              type="button"
              aria-pressed={effectiveSortByDistance}
              onClick={handleToggleDistanceSort}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                effectiveSortByDistance ? "border-sky-600 bg-sky-600 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
              Sort by Distance
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between text-xs text-slate-600">
        <span className="font-medium text-slate-800">{hasFilters ? `${filtered.length} of ${formatCount(places.length, "saved place")}` : formatCount(places.length, "saved place")}</span>
        <span>{formatCount(unscheduledCount, "unscheduled", "unscheduled")}</span>
      </div>

      {places.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-7 text-center">
          <MapPin className="mx-auto h-6 w-6 text-slate-400" aria-hidden="true" />
          <p className="mt-2 text-xs font-medium text-slate-800">No saved places yet</p>
          <p className="mt-1 text-xs text-slate-500">Search via Photon or add coordinates manually to start your shortlist.</p>
          <button type="button" onClick={onAddPlace} className="mt-3 inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-700">
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />Add your first place
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center">
          <p className="text-xs font-medium text-slate-700">No places match the current filters.</p>
          <button type="button" onClick={() => setFilter(DEFAULT_PLACE_FILTER)} className="mt-2 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100">Clear filters</button>
        </div>
      ) : (
        <ul className="space-y-2.5">
          {ranked.map(({ place, distanceMeters }) => {
            const cat = CATEGORY_META[place.category];
            const prio = PRIORITY_META[place.priority];
            const Icon = ICONS[place.category];
            const duration = formatDuration(place.estimated_duration_min);
            const scheduled = place.scheduled_days.length > 0;
            const isSelected = selectedPlaceId === place.id;
            const isHovered = hoveredPlaceId === place.id;
            return (
              <li
                key={place.id}
                data-place-id={place.id}
                data-selected={isSelected ? "true" : undefined}
                data-hovered={isHovered ? "true" : undefined}
                onMouseEnter={() => onHoverPlace?.(place)}
                onMouseLeave={() => onHoverPlace?.(null)}
                className={`rounded-xl border p-3 transition ${isSelected ? "border-sky-500 bg-sky-50/30 ring-1 ring-sky-500/30" : isHovered ? "border-sky-300 bg-sky-50/20" : "border-slate-200 bg-white"}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${cat.badgeClass}`}>
                        <Icon className="h-3 w-3" aria-hidden="true" />{cat.label}
                      </span>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${prio.badgeClass}`}>{prio.label}</span>
                      {place.status !== "shortlist" && <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_META[place.status].badgeClass}`}>{STATUS_META[place.status].label}</span>}
                      {distanceMeters !== null && (
                        <span data-testid={`distance-badge-${place.id}`} className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700 ring-1 ring-sky-600/20">
                          <Navigation className="h-3 w-3" aria-hidden="true" />{formatDistance(distanceMeters)}
                        </span>
                      )}
                    </div>
                    <h4 className="mt-1.5 truncate text-sm font-semibold text-slate-900">{place.name}</h4>
                    {(place.neighborhood || duration) && (
                      <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        {place.neighborhood && <span>{place.neighborhood}</span>}
                        {duration && <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" aria-hidden="true" />{duration}</span>}
                      </p>
                    )}
                  </div>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${scheduled ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>{formatScheduledBadge(place)}</span>
                </div>
                {place.tags.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{place.tags.map((t) => <span key={t} className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">{t}</span>)}</div>}
                {place.notes && <p className="mt-2 line-clamp-2 text-xs text-slate-600">{place.notes}</p>}
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
                  <div>{isSafeHttpUrl(place.url) && <a href={place.url!} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:underline"><ExternalLink className="h-3 w-3" aria-hidden="true" />Website</a>}</div>
                  <div className="flex items-center gap-1.5">
                    {onSelectPlace && <button type="button" aria-label={`Focus ${place.name}`} onClick={() => onSelectPlace(place)} className="rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50">Focus</button>}
                    <button type="button" aria-label={`Edit ${place.name}`} onClick={() => onEditPlace(place)} className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"><Pencil className="h-3 w-3" aria-hidden="true" />Edit</button>
                    <button type="button" aria-label={`Delete ${place.name}`} onClick={() => { setDeleteError(null); setPendingDelete(place); }} className="inline-flex items-center gap-1 rounded-md border border-rose-200 px-2 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"><Trash2 className="h-3 w-3" aria-hidden="true" />Delete</button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {pendingDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div role="alertdialog" aria-modal="true" aria-labelledby="delete-place-title" className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
            <h3 id="delete-place-title" className="text-base font-semibold text-slate-900">Delete &ldquo;{pendingDelete.name}&rdquo;?</h3>
            <p className="mt-2 text-xs text-slate-600">This removes the place from your shortlist and unlinks any scheduled day stops.</p>
            {deleteError && <p role="alert" className="mt-3 rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-700">{deleteError}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" disabled={isDeleting} onClick={() => { setPendingDelete(null); setDeleteError(null); }} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">Cancel</button>
              <button type="button" disabled={isDeleting} onClick={handleConfirmDelete} className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-50">{isDeleting ? "Deleting..." : "Delete place"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
