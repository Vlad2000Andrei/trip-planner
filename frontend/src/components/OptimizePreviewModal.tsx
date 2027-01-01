import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowRight, CheckCircle2, Loader2, RefreshCw, Sparkles, X } from "lucide-react";
import { ApiError, isAbortError } from "../api/client";
import { optimizeDayOrder, type DayStop, type OptimizeDayResponse } from "../api/days";
import { mapOptimizeStops } from "../utils/days";
import { formatDistance, formatDuration, formatRouteDelta } from "../utils/geo";

export interface OptimizePreviewModalProps {
  dayId: string;
  dayNumber: number;
  dayLabel?: string;
  stops: DayStop[];
  includeHotelAnchors?: boolean;
  onApplied: (response: OptimizeDayResponse) => Promise<void> | void;
  onClose: () => void;
}

const DELTA_STYLES = {
  saved: "border-emerald-200 bg-emerald-50 text-emerald-800",
  unchanged: "border-slate-200 bg-slate-50 text-slate-700",
  longer: "border-amber-200 bg-amber-50 text-amber-800",
  mixed: "border-amber-200 bg-amber-50 text-amber-800",
} as const;

export function OptimizePreviewModal({ dayId, dayNumber, dayLabel, stops, includeHotelAnchors = false, onApplied, onClose }: OptimizePreviewModalProps) {
  const [preview, setPreview] = useState<OptimizeDayResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewToken, setPreviewToken] = useState(0);
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const applyAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      applyAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setPreviewError(null);
    setApplyError(null);
    optimizeDayOrder(dayId, { apply: false, ...(includeHotelAnchors ? { include_hotel_anchors: true } : {}) }, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted && mountedRef.current) {
          setPreview(res);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted && !isAbortError(err) && mountedRef.current) {
          setPreview(null);
          setPreviewError(err instanceof ApiError ? err.message : "Failed to calculate optimal order");
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [dayId, includeHotelAnchors, previewToken]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !applying) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [applying, onClose]);

  const handleApply = async () => {
    if (applying || !preview || preview.unchanged) return;
    applyAbortRef.current?.abort();
    const controller = new AbortController();
    applyAbortRef.current = controller;
    setApplying(true);
    setApplyError(null);
    try {
      const applied = await optimizeDayOrder(dayId, { apply: true, ...(includeHotelAnchors ? { include_hotel_anchors: true } : {}) }, controller.signal);
      if (controller.signal.aborted || !mountedRef.current) return;
      await onApplied(applied);
      if (mountedRef.current) onClose();
    } catch (err: unknown) {
      if (controller.signal.aborted || isAbortError(err) || !mountedRef.current) return;
      setApplyError(err instanceof ApiError ? err.message : "Failed to apply optimized stop order");
    } finally {
      if (mountedRef.current) setApplying(false);
    }
  };

  const delta = preview ? formatRouteDelta(preview.saved_distance_meters, preview.saved_duration_seconds) : null;
  const currentItems = preview ? mapOptimizeStops(preview.current_stop_ids, preview.stops, stops) : [];
  const proposedItems = preview ? mapOptimizeStops(preview.optimized_stop_ids, preview.stops, stops) : [];
  const currentPosMap = new Map(currentItems.map((item, idx) => [item.stopId, idx]));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="optimize-preview-title" className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-xl bg-white p-5 shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h3 id="optimize-preview-title" className="flex items-center gap-1.5 text-base font-semibold text-slate-900">
              <Sparkles className="h-4 w-4 text-sky-600" aria-hidden="true" />
              Optimize Day Order &middot; Day {dayNumber}
            </h3>
            {dayLabel && <p className="mt-0.5 text-xs text-slate-500">{dayLabel}</p>}
            {includeHotelAnchors && (
              <p className="mt-1 inline-block rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700">
                Anchored to staying accommodation (round trip)
              </p>
            )}
          </div>
          <button type="button" aria-label="Close modal" disabled={applying} onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto">
          {loading && (
            <div role="status" className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 py-10 text-xs text-slate-600">
              <Loader2 className="h-4 w-4 animate-spin text-sky-600" aria-hidden="true" />
              Calculating optimal stop order...
            </div>
          )}

          {!loading && previewError && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs text-rose-800">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{previewError}</span>
              </div>
              <button type="button" onClick={() => setPreviewToken((n) => n + 1)} className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-white px-2.5 py-1 font-medium text-rose-700 hover:bg-rose-50">
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                Retry
              </button>
            </div>
          )}

          {!loading && preview && delta && (
            <>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                  <p className="text-[11px] font-medium text-slate-500">Current route</p>
                  <p className="mt-0.5 text-sm font-semibold text-slate-900">
                    {formatDuration(preview.current_duration_seconds)} &middot; {formatDistance(preview.current_distance_meters)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                  <p className="text-[11px] font-medium text-slate-500">Optimized route</p>
                  <p className="mt-0.5 text-sm font-semibold text-slate-900">
                    {formatDuration(preview.optimized_duration_seconds)} &middot; {formatDistance(preview.optimized_distance_meters)}
                  </p>
                </div>
                <div className={`rounded-lg border px-3 py-2 ${DELTA_STYLES[delta.kind]}`}>
                  <p className="text-[11px] font-medium opacity-80">Estimated change</p>
                  <p className="mt-0.5 text-sm font-semibold">{delta.summary}</p>
                </div>
              </div>

              {preview.unchanged && (
                <div role="status" className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                  <span>
                    {!includeHotelAnchors && stops.length < 4 && preview.current_distance_meters === 0
                      ? "Current order is already optimal (unanchored optimization keeps routes under 4 stops unchanged)."
                      : "Your stops are already in the optimal order — no changes needed."}
                  </span>
                </div>
              )}

              {applyError && (
                <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{applyError}</span>
                  </div>
                  <button type="button" disabled={applying} onClick={() => setPreviewToken((n) => n + 1)} className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-white px-2 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50">
                    <RefreshCw className="h-3 w-3" aria-hidden="true" />
                    Refresh preview
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <h4 className="text-xs font-semibold text-slate-700">Current Order</h4>
                  <ol aria-label="Current order" className="mt-2 space-y-1.5">
                    {currentItems.map((item, idx) => (
                      <li key={item.stopId} className="flex items-center gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800">
                        <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[11px] font-semibold text-slate-700">{idx + 1}</span>
                        <span className="min-w-0 flex-1 truncate font-medium">{item.name}</span>
                        {item.startTime && <span className="shrink-0 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">{item.startTime}</span>}
                      </li>
                    ))}
                  </ol>
                </div>
                <div className="rounded-xl border border-sky-200 bg-sky-50/40 p-3">
                  <h4 className="text-xs font-semibold text-sky-900">Proposed Order</h4>
                  <ol aria-label="Proposed order" className="mt-2 space-y-1.5">
                    {proposedItems.map((item, idx) => {
                      const prevIdx = currentPosMap.get(item.stopId);
                      const moved = prevIdx !== undefined && prevIdx !== idx;
                      return (
                        <li key={item.stopId} className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs ${moved ? "bg-sky-100/70 text-sky-950" : "bg-white text-slate-800"}`}>
                          <span className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${moved ? "bg-sky-600 text-white" : "bg-slate-200 text-slate-700"}`}>{idx + 1}</span>
                          <span className="min-w-0 flex-1 truncate font-medium">{item.name}</span>
                          {moved && <span className="inline-flex shrink-0 items-center gap-0.5 text-[10px] font-medium text-sky-700">#{prevIdx + 1}<ArrowRight className="h-2.5 w-2.5" aria-hidden="true" />#{idx + 1}</span>}
                          {item.startTime && <span className="shrink-0 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">{item.startTime}</span>}
                        </li>
                      );
                    })}
                  </ol>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="mt-4 flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
          <button type="button" disabled={applying} onClick={onClose} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50">
            Cancel
          </button>
          <button type="button" disabled={loading || Boolean(previewError) || !preview || preview.unchanged || applying} onClick={() => void handleApply()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-50">
            {applying && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
            {applying ? "Applying..." : "Apply Order"}
          </button>
        </div>
      </div>
    </div>
  );
}
