import { useEffect, useRef, useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from "react";
import { AlertTriangle, Loader2, MapPin, Search, X } from "lucide-react";
import { ApiError, isAbortError } from "../api/client";
import { searchGeo, type GeoResult } from "../api/geo";
import { createPlace, updatePlace, type Place, type PlaceCategory, type PlacePriority, type PlaceStatus } from "../api/places";
import { CATEGORY_META, geoCategoryToPlaceCategory, PLACE_CATEGORIES, PLACE_PRIORITIES, PLACE_STATUSES, placeToFormValues, PRIORITY_META, STATUS_META, validatePlaceForm, type PlaceFormErrors, type PlaceFormField } from "../utils/places";

export interface PlaceFormModalProps {
  tripId: string; tripCenter?: { lat: number; lng: number } | null;
  place?: Place | null; initialCoords?: { lat: number; lng: number } | null;
  onClose: () => void; onSaved: (place: Place) => void;
}

const fieldCls = (err?: string) =>
  `mt-1 block w-full rounded-lg border px-3 py-1.5 text-sm text-slate-900 shadow-xs focus:outline-hidden focus:ring-2 ${err ? "border-rose-400 focus:ring-rose-500/30" : "border-slate-300 focus:border-sky-500 focus:ring-sky-500/20"}`;

function InputField({ id, label, error, onValueChange, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "onChange"> & { id: string; label: ReactNode; error?: string; onValueChange: (v: string) => void }) {
  return (
    <div>
      <label htmlFor={id} className="block text-xs font-medium text-slate-700">{label}</label>
      <input id={id} aria-invalid={Boolean(error)} onChange={(e) => onValueChange(e.target.value)} className={fieldCls(error)} {...rest} />
      {error && <p className="mt-1 text-xs text-rose-600">{error}</p>}
    </div>
  );
}

export function PlaceFormModal({ tripId, tripCenter, place, initialCoords, onClose, onSaved }: PlaceFormModalProps) {
  const isEdit = Boolean(place);
  const [values, setValues] = useState(() => placeToFormValues(place, initialCoords));
  const [errors, setErrors] = useState<PlaceFormErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<GeoResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const cancelSearch = () => {
    if (timerRef.current !== null) { window.clearTimeout(timerRef.current); timerRef.current = null; }
    if (abortRef.current) { abortRef.current.abort(); abortRef.current = null; }
    setIsSearching(false);
  };

  useEffect(() => { setValues(placeToFormValues(place, initialCoords)); setErrors({}); setSubmitError(null); }, [place, initialCoords]);
  useEffect(() => cancelSearch, []);
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === "Escape" && !isSubmitting) onClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isSubmitting, onClose]);

  const handleSearchChange = (next: string) => {
    setSearchQuery(next); cancelSearch();
    const q = next.trim();
    if (q.length < 2) { setSearchResults([]); setSearchError(null); setHasSearched(false); return; }
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null; setIsSearching(true); setSearchError(null);
      searchGeo({ q, lat: tripCenter?.lat, lng: tripCenter?.lng, limit: 6 }, ctrl.signal)
        .then((res) => { if (!ctrl.signal.aborted) { setSearchResults(res); setHasSearched(true); setIsSearching(false); } })
        .catch((err: unknown) => {
          if (ctrl.signal.aborted || isAbortError(err)) return;
          setSearchError(err instanceof ApiError ? err.message : "Place search failed");
          setSearchResults([]); setHasSearched(false); setIsSearching(false);
        });
    }, 300);
  };

  const updateField = (field: PlaceFormField, value: string) => {
    setValues((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));
  };

  const handleSelectGeo = (geo: GeoResult) => {
    cancelSearch(); setSearchQuery(geo.name); setSearchResults([]); setHasSearched(false); setSearchError(null);
    const hinted = geoCategoryToPlaceCategory(geo.category_hint);
    setValues((prev) => ({
      ...prev, name: geo.name, address: geo.address ?? prev.address, neighborhood: geo.neighborhood ?? prev.neighborhood,
      lat: String(geo.lat), lng: String(geo.lng), category: hinted ?? prev.category,
    }));
    setErrors((prev) => ({ ...prev, name: undefined, lat: undefined, lng: undefined }));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    const { errors: nextErrors, payload } = validatePlaceForm(values);
    setErrors(nextErrors);
    if (!payload) return;
    setIsSubmitting(true); setSubmitError(null);
    try { onSaved(place ? await updatePlace(place.id, payload) : await createPlace(tripId, payload)); }
    catch (err: unknown) { setSubmitError(err instanceof ApiError ? err.message : "Failed to save place"); }
    finally { setIsSubmitting(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="place-form-modal-title" className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h3 id="place-form-modal-title" className="text-lg font-semibold text-slate-900">{isEdit ? "Edit Place" : "Add Place"}</h3>
          <button type="button" aria-label="Close modal" disabled={isSubmitting} onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"><X className="h-4 w-4" aria-hidden="true" /></button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-3">
          {submitError && <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><span>{submitError}</span></div>}

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <label htmlFor="place-geo-search" className="block text-xs font-medium text-slate-700">Place search</label>
            <div className="relative mt-1">
              <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <input id="place-geo-search" type="text" value={searchQuery} onChange={(e) => handleSearchChange(e.target.value)} placeholder="Search cafes, restaurants, sights..." className="block w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-8 pl-8 text-sm text-slate-900 focus:border-sky-500 focus:outline-hidden focus:ring-2 focus:ring-sky-500/20" />
              {isSearching && <Loader2 aria-label="Searching places" className="absolute top-2.5 right-2.5 h-4 w-4 animate-spin text-sky-600" />}
            </div>
            {searchError && <p className="mt-1.5 text-xs text-amber-700">{searchError}</p>}
            {!searchError && hasSearched && searchResults.length === 0 && <p className="mt-1.5 text-xs text-slate-500">No matching places found.</p>}
            {searchResults.length > 0 && (
              <ul role="listbox" aria-label="Place suggestions" className="mt-2 max-h-40 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-xs">
                {searchResults.map((geo, idx) => (
                  <li key={`${geo.osm_type ?? "p"}-${geo.osm_id ?? idx}-${geo.lat}`}>
                    <button type="button" role="option" aria-selected={false} onClick={() => handleSelectGeo(geo)} className="flex w-full items-start gap-2 px-3 py-2 text-left text-xs hover:bg-sky-50">
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600" aria-hidden="true" />
                      <span><span className="font-medium text-slate-900">{geo.name}</span>{(geo.address ?? geo.neighborhood) && <span className="block text-slate-500">{geo.address ?? geo.neighborhood}</span>}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <InputField id="place-name" type="text" label={<>Name <span className="text-rose-600">*</span></>} value={values.name} error={errors.name} placeholder="e.g., Weekenders Coffee" onValueChange={(v) => updateField("name", v)} />

          <div className="grid gap-2.5 sm:grid-cols-3">
            <div><label htmlFor="place-category" className="block text-xs font-medium text-slate-700">Category</label><select id="place-category" value={values.category} onChange={(e) => updateField("category", e.target.value as PlaceCategory)} className={fieldCls()}>{PLACE_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_META[c].label}</option>)}</select></div>
            <div><label htmlFor="place-priority" className="block text-xs font-medium text-slate-700">Priority</label><select id="place-priority" value={values.priority} onChange={(e) => updateField("priority", e.target.value as PlacePriority)} className={fieldCls()}>{PLACE_PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_META[p].label}</option>)}</select></div>
            <div><label htmlFor="place-status" className="block text-xs font-medium text-slate-700">Status</label><select id="place-status" value={values.status} onChange={(e) => updateField("status", e.target.value as PlaceStatus)} className={fieldCls()}>{PLACE_STATUSES.map((s) => <option key={s} value={s}>{STATUS_META[s].label}</option>)}</select></div>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            <InputField id="place-lat" type="text" inputMode="decimal" label={<>Latitude <span className="text-rose-600">*</span></>} value={values.lat} error={errors.lat} onValueChange={(v) => updateField("lat", v)} />
            <InputField id="place-lng" type="text" inputMode="decimal" label={<>Longitude <span className="text-rose-600">*</span></>} value={values.lng} error={errors.lng} onValueChange={(v) => updateField("lng", v)} />
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <InputField id="place-neighborhood" type="text" label="Neighborhood" value={values.neighborhood} placeholder="e.g., Nakagyo" onValueChange={(v) => updateField("neighborhood", v)} />
            <InputField id="place-duration" type="text" inputMode="numeric" label="Duration (min)" value={values.estimatedDurationMin} error={errors.estimatedDurationMin} placeholder="e.g., 45" onValueChange={(v) => updateField("estimatedDurationMin", v)} />
          </div>
          <InputField id="place-address" type="text" label="Address" value={values.address} placeholder="Street address" onValueChange={(v) => updateField("address", v)} />
          <InputField id="place-url" type="url" label="Website / Link" value={values.url} error={errors.url} placeholder="https://..." onValueChange={(v) => updateField("url", v)} />
          <InputField id="place-tags" type="text" label="Tags" value={values.tagsText} placeholder="espresso, book-ahead, rainy-day" onValueChange={(v) => updateField("tagsText", v)} />
          <div><label htmlFor="place-notes" className="block text-xs font-medium text-slate-700">Notes</label><textarea id="place-notes" rows={2} value={values.notes} onChange={(e) => updateField("notes", e.target.value)} placeholder="Must-order dishes, reservation tips..." className={fieldCls()} /></div>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
            <button type="button" disabled={isSubmitting} onClick={onClose} className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">Cancel</button>
            <button type="submit" disabled={isSubmitting} className="rounded-lg bg-sky-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-sky-700 disabled:opacity-50">{isSubmitting ? "Saving..." : isEdit ? "Save Changes" : "Add Place"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
