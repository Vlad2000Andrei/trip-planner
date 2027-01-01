import { useEffect, useRef, useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from "react";
import { AlertTriangle, Loader2, MapPin, Search, X } from "lucide-react";
import { ApiError, isAbortError } from "../api/client";
import { searchGeo, type GeoResult } from "../api/geo";
import { createAccommodation, updateAccommodation, type Accommodation } from "../api/logistics";
import { accommodationToFormValues, validateAccommodationForm, type AccommodationFormErrors, type AccommodationFormField } from "../utils/logistics";

export interface AccommodationFormModalProps {
  tripId: string; tripCenter?: { lat: number; lng: number } | null;
  accommodation?: Accommodation | null; onClose: () => void; onSaved: (accommodation: Accommodation) => void;
}
const cls = (err?: string) =>
  `mt-1 block w-full rounded-lg border px-3 py-1.5 text-sm text-slate-900 shadow-xs focus:outline-hidden focus:ring-2 ${err ? "border-rose-400 focus:ring-rose-500/30" : "border-slate-300 focus:border-sky-500 focus:ring-sky-500/20"}`;

function Field({ id, label, error, onValueChange, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "onChange"> & {
  id: string; label: ReactNode; error?: string; onValueChange: (v: string) => void;
}) {
  return (
    <div>
      <label htmlFor={id} className="block text-xs font-medium text-slate-700">{label}</label>
      <input id={id} aria-invalid={Boolean(error)} onChange={(e) => onValueChange(e.target.value)} className={cls(error)} {...rest} />
      {error && <p className="mt-1 text-xs text-rose-600">{error}</p>}
    </div>
  );
}

export function AccommodationFormModal({ tripId, tripCenter, accommodation, onClose, onSaved }: AccommodationFormModalProps) {
  const isEdit = Boolean(accommodation);
  const [values, setValues] = useState(() => accommodationToFormValues(accommodation));
  const [errors, setErrors] = useState<AccommodationFormErrors>({});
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
  useEffect(() => { setValues(accommodationToFormValues(accommodation)); setErrors({}); setSubmitError(null); }, [accommodation]);
  useEffect(() => cancelSearch, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !isSubmitting) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isSubmitting, onClose]);

  const handleSearchChange = (next: string) => {
    setSearchQuery(next); cancelSearch();
    const q = next.trim();
    if (q.length < 2) { setSearchResults([]); setSearchError(null); setHasSearched(false); return; }
    const ctrl = new AbortController(); abortRef.current = ctrl;
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null; setIsSearching(true); setSearchError(null);
      searchGeo({ q, lat: tripCenter?.lat, lng: tripCenter?.lng, limit: 6 }, ctrl.signal)
        .then((res) => { if (!ctrl.signal.aborted) { setSearchResults(res); setHasSearched(true); setIsSearching(false); } })
        .catch((err: unknown) => {
          if (!ctrl.signal.aborted && !isAbortError(err)) {
            setSearchError(err instanceof ApiError ? err.message : "Address search failed");
            setSearchResults([]); setHasSearched(false); setIsSearching(false);
          }
        });
    }, 300);
  };

  const setField = (field: AccommodationFormField, value: string) => {
    setValues((p) => ({ ...p, [field]: value }));
    setErrors((p) => (p[field] ? { ...p, [field]: undefined } : p));
  };
  const selectGeo = (geo: GeoResult) => {
    cancelSearch(); setSearchQuery(geo.name); setSearchResults([]); setHasSearched(false); setSearchError(null);
    setValues((p) => ({ ...p, name: geo.name, address: geo.address ?? p.address, lat: String(geo.lat), lng: String(geo.lng) }));
    setErrors((p) => ({ ...p, name: undefined, lat: undefined, lng: undefined }));
  };
  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    const { errors: nextErrors, payload } = validateAccommodationForm(values);
    setErrors(nextErrors);
    if (!payload) return;
    setIsSubmitting(true); setSubmitError(null);
    try { onSaved(accommodation ? await updateAccommodation(accommodation.id, payload) : await createAccommodation(tripId, payload)); }
    catch (err: unknown) { setSubmitError(err instanceof ApiError ? err.message : "Failed to save stay"); }
    finally { setIsSubmitting(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="stay-form-modal-title" className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h3 id="stay-form-modal-title" className="text-lg font-semibold text-slate-900">{isEdit ? "Edit Stay" : "Add Stay"}</h3>
          <button type="button" aria-label="Close modal" disabled={isSubmitting} onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"><X className="h-4 w-4" aria-hidden="true" /></button>
        </div>
        <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-3">
          {submitError && <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><span>{submitError}</span></div>}
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <label htmlFor="stay-geo-search" className="block text-xs font-medium text-slate-700">Address search</label>
            <div className="relative mt-1">
              <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <input id="stay-geo-search" type="text" value={searchQuery} onChange={(e) => handleSearchChange(e.target.value)} placeholder="Search hotel, hostel, or street address..." className="block w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-8 pl-8 text-sm text-slate-900 focus:border-sky-500 focus:outline-hidden focus:ring-2 focus:ring-sky-500/20" />
              {isSearching && <Loader2 aria-label="Searching addresses" className="absolute top-2.5 right-2.5 h-4 w-4 animate-spin text-sky-600" />}
            </div>
            {searchError && <p className="mt-1.5 text-xs text-amber-700">{searchError}</p>}
            {!searchError && hasSearched && searchResults.length === 0 && <p className="mt-1.5 text-xs text-slate-500">No matching addresses found.</p>}
            {searchResults.length > 0 && (
              <ul role="listbox" aria-label="Address suggestions" className="mt-2 max-h-40 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-xs">
                {searchResults.map((geo, idx) => (
                  <li key={`${geo.osm_type ?? "g"}-${geo.osm_id ?? idx}-${geo.lat}`}>
                    <button type="button" role="option" aria-selected={false} onClick={() => selectGeo(geo)} className="flex w-full items-start gap-2 px-3 py-2 text-left text-xs hover:bg-sky-50">
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600" aria-hidden="true" />
                      <span><span className="font-medium text-slate-900">{geo.name}</span>{(geo.address ?? geo.neighborhood) && <span className="block text-slate-500">{geo.address ?? geo.neighborhood}</span>}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <Field id="stay-name" type="text" label={<>Stay name <span className="text-rose-600">*</span></>} value={values.name} error={errors.name} placeholder="e.g., Hotel Kanra Kyoto" onValueChange={(v) => setField("name", v)} />
          <div className="grid gap-2.5 sm:grid-cols-2">
            {(
              [
                ["stay-ci-date", "Check-in date", "date", "checkInDate", true, undefined],
                ["stay-ci-time", "Check-in time", "text", "checkInTime", false, "15:00"],
                ["stay-co-date", "Check-out date", "date", "checkOutDate", true, undefined],
                ["stay-co-time", "Check-out time", "text", "checkOutTime", false, "11:00"],
              ] as const
            ).map(([id, text, type, field, req, ph]) => (
              <Field key={id} id={id} type={type} label={req ? <>{text} <span className="text-rose-600">*</span></> : text} value={values[field]} error={errors[field]} placeholder={ph} onValueChange={(v) => setField(field, v)} />
            ))}
          </div>
          <Field id="stay-address" type="text" label="Address" value={values.address} error={errors.address} placeholder="Street address" onValueChange={(v) => setField("address", v)} />
          <div className="grid gap-2.5 sm:grid-cols-2">
            <Field id="stay-lat" type="text" inputMode="decimal" label="Latitude (optional)" value={values.lat} error={errors.lat} onValueChange={(v) => setField("lat", v)} />
            <Field id="stay-lng" type="text" inputMode="decimal" label="Longitude (optional)" value={values.lng} error={errors.lng} onValueChange={(v) => setField("lng", v)} />
          </div>
          <div className="-mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>Leave both blank to save an ungeocoded stay without a map pin.</span>
            {(values.lat || values.lng) && <button type="button" onClick={() => setValues((p) => ({ ...p, lat: "", lng: "" }))} className="shrink-0 font-medium text-sky-700 hover:underline">Clear coordinates</button>}
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <Field id="stay-ref" type="text" label="Booking reference" value={values.bookingRef} error={errors.bookingRef} placeholder="e.g., KANRA-42" onValueChange={(v) => setField("bookingRef", v)} />
            <Field id="stay-url" type="url" label="Booking URL" value={values.url} error={errors.url} placeholder="https://..." onValueChange={(v) => setField("url", v)} />
          </div>
          <div>
            <label htmlFor="stay-notes" className="block text-xs font-medium text-slate-700">Notes</label>
            <textarea id="stay-notes" rows={2} value={values.notes} onChange={(e) => setField("notes", e.target.value)} placeholder="Keybox codes, luggage drop-off..." className={cls(errors.notes)} />
            {errors.notes && <p className="mt-1 text-xs text-rose-600">{errors.notes}</p>}
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
            <button type="button" disabled={isSubmitting} onClick={onClose} className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">Cancel</button>
            <button type="submit" disabled={isSubmitting} className="rounded-lg bg-sky-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-sky-700 disabled:opacity-50">{isSubmitting ? "Saving..." : isEdit ? "Save Changes" : "Add Stay"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
