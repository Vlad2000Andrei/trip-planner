import { useEffect, useState } from "react";
import {
  AlertTriangle, BedDouble, Bus, Calendar, Car, CarTaxiFront, ExternalLink, Loader2, MapPin, Pencil, Plane, Plus, RefreshCw, Route, Ship, Train, Trash2,
} from "lucide-react";
import type { Accommodation, Transport, TransportMode } from "../api/logistics";
import {
  formatStayDateRange, formatStayTimes, formatTransportCarrierRef, formatTransportRoute, formatTransportSchedule,
  getTransportModeMeta, hasAnyTransportCoords, hasStayCoords, sortAccommodationsChronologically, sortTransportsChronologically,
} from "../utils/logistics";
import { isSafeHttpUrl } from "../utils/places";
import { formatCount } from "../utils/trips";
import { CopyButton } from "./CopyButton";

export interface LogisticsPanelProps {
  accommodations: readonly Accommodation[]; transports: readonly Transport[];
  staysLoading?: boolean; staysError?: string | null; onRetryStays?: () => void;
  transportsLoading?: boolean; transportsError?: string | null; onRetryTransports?: () => void;
  onAddStay: () => void; onEditStay: (stay: Accommodation) => void; onDeleteStay: (stay: Accommodation) => Promise<void>; onFocusStay?: (stay: Accommodation) => void;
  onAddTransport: () => void; onEditTransport: (t: Transport) => void; onDeleteTransport: (t: Transport) => Promise<void>; onFocusTransport?: (t: Transport) => void;
}
export const TRANSPORT_MODE_ICONS: Record<TransportMode, typeof Train> = {
  flight: Plane, train: Train, bus: Bus, ferry: Ship, car: Car, taxi: CarTaxiFront, other: Route,
};
type PendingDelete = { kind: "stay"; item: Accommodation } | { kind: "transport"; item: Transport };

export function SectionStatus({ label, loading, error, onRetry, retryClassName = "" }: { label: string; loading?: boolean; error?: string | null; onRetry?: () => void; retryClassName?: string }) {
  if (loading) return <div role="status" aria-label={`Loading ${label}`} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-4 text-xs text-slate-600"><Loader2 className="h-3.5 w-3.5 animate-spin text-sky-600" aria-hidden="true" />Loading {label}...</div>;
  if (!error) return null;
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800">
      <div className="flex min-w-0 items-center gap-2"><AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="break-words">{error}</span></div>
      {onRetry && <button type="button" onClick={onRetry} className={`inline-flex items-center gap-1 rounded-md border border-rose-300 bg-white px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 ${retryClassName}`}><RefreshCw className="h-3 w-3" aria-hidden="true" />Retry</button>}
    </div>
  );
}

function EmptyCard({ icon: Icon, title, body, cta, onAdd }: { icon: typeof BedDouble; title: string; body: string; cta: string; onAdd: () => void }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-7 text-center">
      <Icon className="mx-auto h-6 w-6 text-slate-400" aria-hidden="true" />
      <p className="mt-2 text-xs font-medium text-slate-800">{title}</p>
      <p className="mt-1 text-xs text-slate-500">{body}</p>
      <button type="button" onClick={onAdd} className="mt-3 inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-700"><Plus className="h-3.5 w-3.5" aria-hidden="true" />{cta}</button>
    </div>
  );
}

export function LogisticsPanel(props: LogisticsPanelProps) {
  const { accommodations, transports, staysLoading, staysError, onRetryStays, transportsLoading, transportsError, onRetryTransports, onAddStay, onEditStay, onDeleteStay, onFocusStay } = props;
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    if (!pendingDelete) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !isDeleting) { setPendingDelete(null); setDeleteError(null); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pendingDelete, isDeleting]);

  const sorted = sortAccommodationsChronologically(accommodations);
  const sortedTransports = sortTransportsChronologically(transports);
  const handleConfirmDelete = async () => {
    if (!pendingDelete || isDeleting) return;
    setIsDeleting(true); setDeleteError(null);
    try { await (pendingDelete.kind === "stay" ? onDeleteStay(pendingDelete.item) : props.onDeleteTransport(pendingDelete.item)); setPendingDelete(null); }
    catch (err: unknown) { setDeleteError(err instanceof Error ? err.message : `Failed to delete ${pendingDelete.kind}`); }
    finally { setIsDeleting(false); }
  };

  return (
    <div className="space-y-6">
      <section aria-labelledby="logistics-accommodations-heading" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 id="logistics-accommodations-heading" className="flex items-center gap-1.5 text-sm font-semibold text-slate-900"><BedDouble className="h-4 w-4 text-sky-600" aria-hidden="true" />Accommodations</h3>
            <p className="text-xs text-slate-500">{formatCount(sorted.length, "stay")}</p>
          </div>
          <button type="button" disabled={staysLoading || Boolean(staysError)} onClick={onAddStay} className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-50"><Plus className="h-3.5 w-3.5" aria-hidden="true" />Add Stay</button>
        </div>
        <SectionStatus label="accommodations" loading={staysLoading} error={staysError} onRetry={onRetryStays} />
        {!staysLoading && !staysError && (sorted.length === 0 ? (
          <EmptyCard icon={BedDouble} title="No stays added yet" body="Save hotels or rentals with check-in times and confirmation codes." cta="Add your first stay" onAdd={onAddStay} />
        ) : (
          <ul className="space-y-2.5">
            {sorted.map((stay) => {
              const geocoded = hasStayCoords(stay);
              const times = formatStayTimes(stay.check_in_time, stay.check_out_time);
              return (
                <li key={stay.id} className="rounded-xl border border-slate-200 bg-white p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="truncate text-sm font-semibold text-slate-900">{stay.name}</h4>
                      <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-600"><Calendar className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" /><span>{formatStayDateRange(stay.check_in_date, stay.check_out_date)}</span></p>
                      {times && <p className="mt-0.5 text-xs text-slate-500">{times}</p>}
                    </div>
                    {!geocoded && <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-600/20">Ungeocoded</span>}
                  </div>
                  {stay.address && <p className="mt-1.5 flex items-start gap-1 text-xs text-slate-600"><MapPin className="mt-0.5 h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" /><span>{stay.address}</span></p>}
                  {stay.booking_ref && (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-800">{stay.booking_ref}</span>
                      <CopyButton text={stay.booking_ref} ariaLabel={`Copy booking reference for ${stay.name}`} />
                    </div>
                  )}
                  {stay.notes && <p className="mt-2 line-clamp-2 text-xs text-slate-600">{stay.notes}</p>}
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
                    <div>{isSafeHttpUrl(stay.url) && <a href={stay.url!} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:underline"><ExternalLink className="h-3 w-3" aria-hidden="true" />Booking link</a>}</div>
                    <div className="flex items-center gap-1.5">
                      {geocoded && onFocusStay && <button type="button" onClick={() => onFocusStay(stay)} className="rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50">Focus on Map</button>}
                      <button type="button" aria-label={`Edit ${stay.name}`} onClick={() => onEditStay(stay)} className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"><Pencil className="h-3 w-3" aria-hidden="true" />Edit</button>
                      <button type="button" aria-label={`Delete ${stay.name}`} onClick={() => { setDeleteError(null); setPendingDelete({ kind: "stay", item: stay }); }} className="inline-flex items-center gap-1 rounded-md border border-rose-200 px-2 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"><Trash2 className="h-3 w-3" aria-hidden="true" />Delete</button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        ))}
      </section>

      <section aria-labelledby="logistics-transports-heading" className="space-y-3 border-t border-slate-200 pt-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 id="logistics-transports-heading" className="flex items-center gap-1.5 text-sm font-semibold text-slate-900"><Train className="h-4 w-4 text-sky-600" aria-hidden="true" />Transports</h3>
            <p className="text-xs text-slate-500">{formatCount(sortedTransports.length, "transport")}</p>
          </div>
          <button type="button" disabled={transportsLoading || Boolean(transportsError)} onClick={props.onAddTransport} className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-50"><Plus className="h-3.5 w-3.5" aria-hidden="true" />Add Transport</button>
        </div>
        <SectionStatus label="transports" loading={transportsLoading} error={transportsError} onRetry={onRetryTransports} />
        {!transportsLoading && !transportsError && sortedTransports.length === 0 && <EmptyCard icon={Train} title="No transports added yet" body="Save flights, trains, buses, and ferries with hub locations and PNR codes." cta="Add your first transport" onAdd={props.onAddTransport} />}
        {!transportsLoading && !transportsError && sortedTransports.length > 0 && (
          <ul className="space-y-2.5">
            {sortedTransports.map((t) => {
              const Icon = TRANSPORT_MODE_ICONS[t.mode] ?? Route;
              const [geocoded, carrierRef, route] = [hasAnyTransportCoords(t), formatTransportCarrierRef(t), formatTransportRoute(t)];
              return (
                <li key={t.id} className="rounded-xl border border-slate-200 bg-white p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"><Icon className="h-3 w-3 text-sky-600" aria-hidden="true" />{getTransportModeMeta(t.mode).label}</span>
                        {carrierRef && <span className="text-xs text-slate-500">{carrierRef}</span>}
                      </div>
                      <h4 className="mt-1 truncate text-sm font-semibold text-slate-900">{t.title}</h4>
                      <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-600"><Calendar className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" /><span>{formatTransportSchedule(t)}</span></p>
                    </div>
                    {!geocoded && <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-600/20">Ungeocoded</span>}
                  </div>
                  {route && <p className="mt-1.5 flex items-start gap-1 text-xs text-slate-600"><MapPin className="mt-0.5 h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" /><span>{route}</span></p>}
                  {t.booking_ref && <div className="mt-2 flex flex-wrap items-center gap-2"><span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-800">{t.booking_ref}</span><CopyButton text={t.booking_ref} ariaLabel={`Copy booking reference for ${t.title}`} /></div>}
                  {t.notes && <p className="mt-2 line-clamp-2 text-xs text-slate-600">{t.notes}</p>}
                  <div className="mt-2.5 flex flex-wrap items-center justify-end gap-1.5 border-t border-slate-100 pt-2">
                    {geocoded && props.onFocusTransport && <button type="button" onClick={() => props.onFocusTransport!(t)} className="rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50">Focus on Map</button>}
                    <button type="button" aria-label={`Edit ${t.title}`} onClick={() => props.onEditTransport(t)} className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"><Pencil className="h-3 w-3" aria-hidden="true" />Edit</button>
                    <button type="button" aria-label={`Delete ${t.title}`} onClick={() => { setDeleteError(null); setPendingDelete({ kind: "transport", item: t }); }} className="inline-flex items-center gap-1 rounded-md border border-rose-200 px-2 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"><Trash2 className="h-3 w-3" aria-hidden="true" />Delete</button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {pendingDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div role="alertdialog" aria-modal="true" aria-labelledby="delete-logistics-title" className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
            <h3 id="delete-logistics-title" className="text-base font-semibold text-slate-900">Delete &ldquo;{pendingDelete.kind === "stay" ? pendingDelete.item.name : pendingDelete.item.title}&rdquo;?</h3>
            <p className="mt-2 text-xs text-slate-600">This removes the {pendingDelete.kind} and clears its automatic day links without changing scheduled stops.</p>
            {deleteError && <p role="alert" className="mt-3 rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-700">{deleteError}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" disabled={isDeleting} onClick={() => { setPendingDelete(null); setDeleteError(null); }} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">Cancel</button>
              <button type="button" disabled={isDeleting} onClick={() => void handleConfirmDelete()} className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-50">{isDeleting ? "Deleting..." : `Delete ${pendingDelete.kind}`}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
