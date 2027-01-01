import { useEffect, useRef, useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from "react";
import { AlertTriangle, Loader2, MapPin, Search, X } from "lucide-react";
import { ApiError, isAbortError } from "../api/client";
import { searchGeo, type GeoResult } from "../api/geo";
import { createTransport, updateTransport, type Transport, type TransportMode } from "../api/logistics";
import { TRANSPORT_MODES, transportToFormValues, validateTransportForm, type TransportFormErrors, type TransportFormField } from "../utils/logistics";

export interface TransportFormModalProps {
  tripId: string; tripCenter?: { lat: number; lng: number } | null;
  transport?: Transport | null; onClose: () => void; onSaved: (transport: Transport) => void;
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

interface HubFieldGroupProps {
  kind: "origin" | "destination"; tripCenter?: { lat: number; lng: number } | null;
  location: string; lat: string; lng: string; errors: { location?: string; lat?: string; lng?: string };
  onChange: (patch: { location?: string; lat?: string; lng?: string }) => void; onClearCoords: () => void;
}

function HubFieldGroup({ kind, tripCenter, location, lat, lng, errors, onChange, onClearCoords }: HubFieldGroupProps) {
  const title = kind === "origin" ? "Origin" : "Destination";
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GeoResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [timerRef, abortRef] = [useRef<number | null>(null), useRef<AbortController | null>(null)];

  const cancelSearch = () => {
    if (timerRef.current !== null) { window.clearTimeout(timerRef.current); timerRef.current = null; }
    if (abortRef.current) { abortRef.current.abort(); abortRef.current = null; }
    setIsSearching(false);
  };
  useEffect(() => cancelSearch, []);

  const handleQueryChange = (next: string) => {
    setQuery(next); cancelSearch();
    const q = next.trim();
    if (q.length < 2) { setResults([]); setSearchError(null); setHasSearched(false); return; }
    const ctrl = new AbortController(); abortRef.current = ctrl;
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null; setIsSearching(true); setSearchError(null);
      searchGeo({ q, lat: tripCenter?.lat, lng: tripCenter?.lng, limit: 6 }, ctrl.signal)
        .then((res) => { if (!ctrl.signal.aborted) { setResults(res); setHasSearched(true); setIsSearching(false); } })
        .catch((err: unknown) => {
          if (!ctrl.signal.aborted && !isAbortError(err)) {
            setSearchError(err instanceof ApiError ? err.message : "Hub search failed");
            setResults([]); setHasSearched(false); setIsSearching(false);
          }
        });
    }, 300);
  };

  return (
    <fieldset className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
      <legend className="px-1 text-xs font-semibold text-slate-800">{title} hub</legend>
      <div>
        <label htmlFor={`transport-${kind}-search`} className="block text-xs font-medium text-slate-700">{title} hub search</label>
        <div className="relative mt-1">
          <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
          <input id={`transport-${kind}-search`} type="text" value={query} onChange={(e) => handleQueryChange(e.target.value)} placeholder={`Search ${title.toLowerCase()} airport, station, or port...`} className="block w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-8 pl-8 text-sm text-slate-900 focus:border-sky-500 focus:outline-hidden focus:ring-2 focus:ring-sky-500/20" />
          {isSearching && <Loader2 aria-label={`Searching ${title.toLowerCase()} hubs`} className="absolute top-2.5 right-2.5 h-4 w-4 animate-spin text-sky-600" />}
        </div>
        {searchError && <p className="mt-1 text-xs text-amber-700">{searchError}</p>}
        {!searchError && hasSearched && results.length === 0 && <p className="mt-1 text-xs text-slate-500">No matching hubs found.</p>}
        {results.length > 0 && (
          <ul role="listbox" aria-label={`${title} hub suggestions`} className="mt-2 max-h-36 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-xs">
            {results.map((geo, idx) => (
              <li key={`${geo.osm_type ?? "g"}-${geo.osm_id ?? idx}-${geo.lat}`}>
                <button type="button" role="option" aria-selected={false} onClick={() => { cancelSearch(); setQuery(geo.name); setResults([]); setHasSearched(false); setSearchError(null); onChange({ location: geo.name, lat: String(geo.lat), lng: String(geo.lng) }); }} className="flex w-full items-start gap-2 px-3 py-2 text-left text-xs hover:bg-sky-50">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600" aria-hidden="true" />
                  <span><span className="font-medium text-slate-900">{geo.name}</span>{(geo.address ?? geo.neighborhood) && <span className="block text-slate-500">{geo.address ?? geo.neighborhood}</span>}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <Field id={`transport-${kind}-location`} type="text" label={`${title} location`} value={location} error={errors.location} placeholder={kind === "origin" ? "e.g., Tokyo Station" : "e.g., Kyoto Station"} onValueChange={(v) => onChange({ location: v })} />
      <div className="grid gap-2 sm:grid-cols-2">
        <Field id={`transport-${kind}-lat`} type="text" inputMode="decimal" label={`${title} latitude (optional)`} value={lat} error={errors.lat} onValueChange={(v) => onChange({ lat: v })} />
        <Field id={`transport-${kind}-lng`} type="text" inputMode="decimal" label={`${title} longitude (optional)`} value={lng} error={errors.lng} onValueChange={(v) => onChange({ lng: v })} />
      </div>
      {(lat || lng) && <div className="flex justify-end"><button type="button" onClick={onClearCoords} className="text-[11px] font-medium text-sky-700 hover:underline">Clear {title.toLowerCase()} coordinates</button></div>}
    </fieldset>
  );
}

export function TransportFormModal({ tripId, tripCenter, transport, onClose, onSaved }: TransportFormModalProps) {
  const isEdit = Boolean(transport);
  const [values, setValues] = useState(() => transportToFormValues(transport));
  const [errors, setErrors] = useState<TransportFormErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => { setValues(transportToFormValues(transport)); setErrors({}); setSubmitError(null); }, [transport]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !isSubmitting) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isSubmitting, onClose]);

  const setField = <K extends TransportFormField>(field: K, value: (typeof values)[K]) => {
    setValues((p) => ({ ...p, [field]: value }));
    setErrors((p) => (p[field] ? { ...p, [field]: undefined } : p));
  };
  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    const { errors: nextErrors, payload } = validateTransportForm(values);
    setErrors(nextErrors);
    if (!payload) return;
    setIsSubmitting(true); setSubmitError(null);
    try { onSaved(transport ? await updateTransport(transport.id, payload) : await createTransport(tripId, payload)); }
    catch (err: unknown) { setSubmitError(err instanceof ApiError ? err.message : "Failed to save transport"); }
    finally { setIsSubmitting(false); }
  };

  const hubProps = (kind: "origin" | "destination", prefix: "departure" | "arrival") => ({
    kind, tripCenter, location: values[`${prefix}Location`], lat: values[`${prefix}Lat`], lng: values[`${prefix}Lng`],
    errors: { location: errors[`${prefix}Location`], lat: errors[`${prefix}Lat`], lng: errors[`${prefix}Lng`] },
    onChange: (p: { location?: string; lat?: string; lng?: string }) => {
      if (p.location !== undefined) setField(`${prefix}Location`, p.location);
      if (p.lat !== undefined) setField(`${prefix}Lat`, p.lat);
      if (p.lng !== undefined) setField(`${prefix}Lng`, p.lng);
    },
    onClearCoords: () => { setField(`${prefix}Lat`, ""); setField(`${prefix}Lng`, ""); },
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="transport-form-modal-title" className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h3 id="transport-form-modal-title" className="text-lg font-semibold text-slate-900">{isEdit ? "Edit Transport" : "Add Transport"}</h3>
          <button type="button" aria-label="Close modal" disabled={isSubmitting} onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"><X className="h-4 w-4" aria-hidden="true" /></button>
        </div>
        <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-3">
          {submitError && <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><span>{submitError}</span></div>}
          <div className="grid gap-2.5 sm:grid-cols-3">
            <div>
              <label htmlFor="transport-mode" className="block text-xs font-medium text-slate-700">Mode <span className="text-rose-600">*</span></label>
              <select id="transport-mode" value={values.mode} onChange={(e) => setField("mode", e.target.value as TransportMode)} className={cls(errors.mode)}>
                {TRANSPORT_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
              {errors.mode && <p className="mt-1 text-xs text-rose-600">{errors.mode}</p>}
            </div>
            <div className="sm:col-span-2"><Field id="transport-title" type="text" label={<>Title <span className="text-rose-600">*</span></>} value={values.title} error={errors.title} placeholder="e.g., Tokyo → Kyoto Shinkansen" onValueChange={(v) => setField("title", v)} /></div>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-3">
            <Field id="transport-carrier" type="text" label="Carrier" value={values.carrier} error={errors.carrier} placeholder="e.g., JR Central" onValueChange={(v) => setField("carrier", v)} />
            <Field id="transport-ref-num" type="text" label="Reference number" value={values.referenceNumber} error={errors.referenceNumber} placeholder="e.g., Nozomi 23" onValueChange={(v) => setField("referenceNumber", v)} />
            <Field id="transport-booking-ref" type="text" label="Booking reference / PNR" value={values.bookingRef} error={errors.bookingRef} placeholder="e.g., PNR-77" onValueChange={(v) => setField("bookingRef", v)} />
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {([["transport-dep-date", "Departure date", "date", "departureDate", true, undefined], ["transport-dep-time", "Departure time", "text", "departureTime", false, "09:00"], ["transport-arr-date", "Arrival date", "date", "arrivalDate", false, undefined], ["transport-arr-time", "Arrival time", "text", "arrivalTime", false, "11:15"]] as const).map(([id, text, type, field, req, ph]) => (
              <Field key={id} id={id} type={type} label={req ? <>{text} <span className="text-rose-600">*</span></> : text} value={values[field]} error={errors[field]} placeholder={ph} onValueChange={(v) => setField(field, v)} />
            ))}
          </div>
          <HubFieldGroup {...hubProps("origin", "departure")} />
          <HubFieldGroup {...hubProps("destination", "arrival")} />
          <div>
            <label htmlFor="transport-notes" className="block text-xs font-medium text-slate-700">Notes</label>
            <textarea id="transport-notes" rows={2} value={values.notes} onChange={(e) => setField("notes", e.target.value)} placeholder="Platform, terminal, seat, baggage info..." className={cls(errors.notes)} />
            {errors.notes && <p className="mt-1 text-xs text-rose-600">{errors.notes}</p>}
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
            <button type="button" disabled={isSubmitting} onClick={onClose} className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">Cancel</button>
            <button type="submit" disabled={isSubmitting} className="rounded-lg bg-sky-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-sky-700 disabled:opacity-50">{isSubmitting ? "Saving..." : isEdit ? "Save Changes" : "Add Transport"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
