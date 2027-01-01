import { useState } from "react";
import { ExternalLink, Loader2 } from "lucide-react";
import type { DayRouteLeg, DayStop, TravelMode } from "../api/days";
import { TRAVEL_MODE_LABELS, TRAVEL_MODES } from "../utils/days";
import { formatDistance, formatDuration } from "../utils/geo";
import { isSafeHttpUrl } from "../utils/places";

export interface LegConnectorProps {
  fromStop?: DayStop; toStop?: DayStop; anchorLabel?: string; dayDefaultMode: TravelMode; leg?: DayRouteLeg | null;
  loading?: boolean; disabled?: boolean; onChangeMode?: (stopId: string, mode: TravelMode | null) => Promise<void>;
}

export function LegConnector({ fromStop, toStop, anchorLabel, dayDefaultMode, leg, loading = false, disabled = false, onChangeMode }: LegConnectorProps) {
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const effectiveMode: TravelMode = fromStop?.travel_mode_to_next ?? dayDefaultMode;
  const showTransitLink = effectiveMode === "transit" && leg?.mode === "transit" && isSafeHttpUrl(leg.external_maps_url);

  const handleModeChange = async (raw: string) => {
    if (!fromStop || !onChangeMode) return;
    setUpdating(true); setError(null);
    try { await onChangeMode(fromStop.id, raw === "" ? null : (raw as TravelMode)); }
    catch (err) { setError(err instanceof Error ? err.message : "Failed to update leg mode"); }
    finally { setUpdating(false); }
  };

  return (
    <div className="ml-5 border-l-2 border-slate-200 py-1.5 pl-3 text-xs text-slate-600">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {anchorLabel && <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[11px] font-medium text-indigo-700">{anchorLabel}</span>}
          {leg ? (
            <span className="font-medium text-slate-700">{TRAVEL_MODE_LABELS[leg.mode]} &middot; {formatDuration(leg.duration_seconds)} &middot; {formatDistance(leg.distance_meters)}</span>
          ) : loading ? (
            <span className="inline-flex items-center gap-1 text-slate-500"><Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />Calculating route...</span>
          ) : (
            <span className="text-slate-500">{TRAVEL_MODE_LABELS[effectiveMode]} &middot; Route unavailable</span>
          )}
          {leg?.is_estimate && <span title="Estimated straight-line route" className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 ring-1 ring-amber-600/20">Est.</span>}
          {showTransitLink && leg && (
            <a href={leg.external_maps_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-sky-700 hover:underline">
              <ExternalLink className="h-3 w-3" aria-hidden="true" />Transit in Google Maps
            </a>
          )}
        </div>
        {fromStop && toStop && onChangeMode && (
          <select aria-label={`Travel mode from ${fromStop.place.name} to ${toStop.place.name}`} value={fromStop.travel_mode_to_next ?? ""} disabled={disabled || updating}
            onChange={(e) => void handleModeChange(e.target.value)} className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] text-slate-700 disabled:opacity-50">
            <option value="">Day default ({TRAVEL_MODE_LABELS[dayDefaultMode]})</option>
            {TRAVEL_MODES.map((m) => <option key={m} value={m}>{TRAVEL_MODE_LABELS[m]}</option>)}
          </select>
        )}
      </div>
      {error && <p role="alert" className="mt-1 text-[11px] text-rose-700">{error}</p>}
    </div>
  );
}
