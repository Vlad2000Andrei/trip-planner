import { useEffect, useRef, useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from "react";
import { AlertTriangle, Loader2, MapPin, Search, X } from "lucide-react";
import { ApiError, isAbortError } from "../api/client";
import { searchGeo, type GeoResult } from "../api/geo";
import { createTrip, updateTrip, type ConflictingDay, type TripSummary } from "../api/trips";
import { extractDayHasStopsConflict, tripToFormValues, validateTripForm, type TripFormErrors, type TripFormField, type ValidTripPayload } from "../utils/tripForm";
import { formatCount } from "../utils/trips";

export interface TripFormModalProps {
  trip?: TripSummary | null;
  onClose: () => void;
  onSaved: (trip: TripSummary) => void;
}

const inputCls = (err?: string) =>
  `mt-1 block w-full rounded-lg border px-3 py-2 text-sm text-slate-900 shadow-xs focus:outline-hidden focus:ring-2 ${
    err ? "border-rose-400 focus:ring-rose-500/30" : "border-slate-300 focus:border-sky-500 focus:ring-sky-500/20"
  }`;

interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "onChange"> {
  id: string;
  label: ReactNode;
  error?: string;
  compact?: boolean;
  onValueChange: (value: string) => void;
}

function InputField({ id, label, error, compact, onValueChange, ...rest }: FieldProps) {
  return (
    <div>
      <label htmlFor={id} className={`block font-medium ${compact ? "text-xs text-slate-600" : "text-sm text-slate-700"}`}>{label}</label>
      <input id={id} aria-invalid={Boolean(error)} onChange={(e) => onValueChange(e.target.value)} className={inputCls(error)} {...rest} />
      {error && <p className="mt-1 text-xs text-rose-600">{error}</p>}
    </div>
  );
}

export function TripFormModal({ trip, onClose, onSaved }: TripFormModalProps) {
  const isEdit = Boolean(trip);
  const [values, setValues] = useState(() => tripToFormValues(trip));
  const [errors, setErrors] = useState<TripFormErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [conflict, setConflict] = useState<{ days: ConflictingDay[]; payload: ValidTripPayload } | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<GeoResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const searchTimerRef = useRef<number | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);

  const cancelPendingSearch = () => {
    if (searchTimerRef.current !== null) {
      window.clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    if (searchAbortRef.current) {
      searchAbortRef.current.abort();
      searchAbortRef.current = null;
    }
    setIsSearching(false);
  };

  useEffect(() => {
    setValues(tripToFormValues(trip));
    setErrors({});
    setSubmitError(null);
    setConflict(null);
  }, [trip]);

  useEffect(() => cancelPendingSearch, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === "Escape" && !isSubmitting) onClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isSubmitting, onClose]);

  const handleSearchChange = (nextQuery: string) => {
    setSearchQuery(nextQuery);
    cancelPendingSearch();
    const q = nextQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      setSearchError(null);
      setHasSearched(false);
      return;
    }
    const controller = new AbortController();
    searchAbortRef.current = controller;
    searchTimerRef.current = window.setTimeout(() => {
      searchTimerRef.current = null;
      setIsSearching(true);
      setSearchError(null);
      searchGeo({ q, limit: 6 }, controller.signal)
        .then((results) => {
          if (!controller.signal.aborted) { setSearchResults(results); setHasSearched(true); setIsSearching(false); }
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted || isAbortError(err)) return;
          setSearchError(err instanceof ApiError ? err.message : "Destination search failed");
          setSearchResults([]);
          setHasSearched(false);
          setIsSearching(false);
        });
    }, 300);
  };

  const updateField = (field: TripFormField, value: string) => {
    setValues((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));
    if (field === "startDate" || field === "endDate") setConflict(null);
  };

  const handleSelectPlace = (place: GeoResult) => {
    cancelPendingSearch();
    setSearchQuery(place.name);
    setSearchResults([]);
    setHasSearched(false);
    setSearchError(null);
    setValues((prev) => ({ ...prev, centerLat: String(place.lat), centerLng: String(place.lng) }));
    setErrors((prev) => ({ ...prev, centerLat: undefined, centerLng: undefined }));
  };

  const runSave = async (payload: ValidTripPayload, force = false) => {
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      onSaved(trip ? await updateTrip(trip.id, payload, force ? { force: true } : undefined) : await createTrip(payload));
    } catch (err: unknown) {
      if (!force) {
        const days = extractDayHasStopsConflict(err);
        if (days) { setConflict({ days, payload }); return; }
      }
      setConflict(null);
      setSubmitError(err instanceof ApiError ? err.message : "Failed to save trip");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    const { errors: nextErrors, payload } = validateTripForm(values);
    setErrors(nextErrors);
    setConflict(null);
    if (payload) void runSave(payload, false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="trip-form-modal-title" className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h3 id="trip-form-modal-title" className="text-lg font-semibold text-slate-900">{isEdit ? "Edit Trip" : "Create Trip"}</h3>
          <button type="button" aria-label="Close modal" disabled={isSubmitting} onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-4">
          {submitError && (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{submitError}</span>
            </div>
          )}

          {conflict && (
            <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-950">
              <p className="font-semibold">Some removed days already have scheduled stops</p>
              <p className="mt-1 text-xs text-amber-900">Confirming will remove those stops from the day itinerary while keeping the places in your shortlist:</p>
              <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs">
                {conflict.days.map((day) => <li key={day.day_id}>{day.date} &middot; {formatCount(day.stop_count, "stop")}</li>)}
              </ul>
              <div className="mt-3 flex justify-end gap-2">
                <button type="button" disabled={isSubmitting} onClick={() => setConflict(null)} className="rounded-md border border-amber-300 bg-white px-2.5 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100">Keep Dates</button>
                <button type="button" disabled={isSubmitting} onClick={() => void runSave(conflict.payload, true)} className="rounded-md bg-amber-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-amber-700 disabled:opacity-50">
                  {isSubmitting ? "Removing..." : "Confirm & Remove Stops"}
                </button>
              </div>
            </div>
          )}

          <InputField id="trip-title" type="text" label={<>Title <span className="text-rose-600">*</span></>} value={values.title} error={errors.title} placeholder="e.g., Kyoto Autumn 2026" onValueChange={(v) => updateField("title", v)} />
          <div>
            <label htmlFor="trip-description" className="block text-sm font-medium text-slate-700">Description</label>
            <textarea id="trip-description" rows={2} value={values.description} onChange={(e) => updateField("description", e.target.value)} placeholder="Optional notes or trip summary" className={inputCls()} />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <InputField id="trip-start-date" type="date" label="Start date" value={values.startDate} error={errors.startDate} onValueChange={(v) => updateField("startDate", v)} />
            <InputField id="trip-end-date" type="date" label="End date" value={values.endDate} error={errors.endDate} onValueChange={(v) => updateField("endDate", v)} />
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <label htmlFor="trip-destination-search" className="block text-sm font-medium text-slate-700">Destination search</label>
            <div className="relative mt-1">
              <Search className="pointer-events-none absolute top-2.5 left-2.5 h-4 w-4 text-slate-400" aria-hidden="true" />
              <input id="trip-destination-search" type="text" value={searchQuery} onChange={(e) => handleSearchChange(e.target.value)} placeholder="Search city or region to prefill map center" className="block w-full rounded-lg border border-slate-300 bg-white py-2 pr-8 pl-8 text-sm text-slate-900 focus:border-sky-500 focus:outline-hidden focus:ring-2 focus:ring-sky-500/20" />
              {isSearching && <Loader2 aria-label="Searching destinations" className="absolute top-2.5 right-2.5 h-4 w-4 animate-spin text-sky-600" />}
            </div>
            {searchError && <p className="mt-1.5 text-xs text-amber-700">{searchError}</p>}
            {!searchError && hasSearched && searchResults.length === 0 && <p className="mt-1.5 text-xs text-slate-500">No matching places found.</p>}
            {searchResults.length > 0 && (
              <ul role="listbox" aria-label="Destination suggestions" className="mt-2 max-h-40 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-xs">
                {searchResults.map((place, idx) => (
                  <li key={`${place.osm_type ?? "p"}-${place.osm_id ?? idx}-${place.lat}`}>
                    <button type="button" role="option" aria-selected={false} onClick={() => handleSelectPlace(place)} className="flex w-full items-start gap-2 px-3 py-2 text-left text-xs hover:bg-sky-50">
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600" aria-hidden="true" />
                      <span>
                        <span className="font-medium text-slate-900">{place.name}</span>
                        {(place.address ?? place.neighborhood) && <span className="block text-slate-500">{place.address ?? place.neighborhood}</span>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              <InputField compact id="trip-center-lat" type="text" inputMode="decimal" label="Center latitude" value={values.centerLat} error={errors.centerLat} onValueChange={(v) => updateField("centerLat", v)} />
              <InputField compact id="trip-center-lng" type="text" inputMode="decimal" label="Center longitude" value={values.centerLng} error={errors.centerLng} onValueChange={(v) => updateField("centerLng", v)} />
              <InputField compact id="trip-default-zoom" type="text" inputMode="decimal" label="Default zoom" value={values.defaultZoom} error={errors.defaultZoom} onValueChange={(v) => updateField("defaultZoom", v)} />
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
            <button type="button" disabled={isSubmitting} onClick={onClose} className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">Cancel</button>
            <button type="submit" disabled={isSubmitting} className="rounded-lg bg-sky-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-sky-700 disabled:opacity-50">{isSubmitting ? "Saving..." : isEdit ? "Save Changes" : "Create Trip"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
