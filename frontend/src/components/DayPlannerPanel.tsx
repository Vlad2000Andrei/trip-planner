import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { BedDouble, Calendar, Clock, GripVertical, ListPlus, MapPin, Pencil, RefreshCw, Route, Sparkles, Trash2, X } from "lucide-react";
import type { DayRouteResponse, DayStop, DayWithStops, TravelMode, UpdateDayRequest, UpdateDayStopRequest } from "../api/days";
import type { Accommodation, Transport, TransportDayRole } from "../api/logistics";
import { formatDayTabDate, reorderStopList, TRAVEL_MODE_LABELS, TRAVEL_MODES, validateDayMetaForm, validateStopEditForm, type StopEditValues } from "../utils/days";
import { formatDistance, formatDuration as formatRouteDuration } from "../utils/geo";
import { formatStayTimes, formatTransportCarrierRef, formatTransportRoute, formatTransportSchedule, getTransportModeMeta, hasAnyTransportCoords, hasStayCoords } from "../utils/logistics";
import { splitDayRouteLegs } from "../utils/mapGeometry";
import { CATEGORY_META, formatDuration } from "../utils/places";
import { CopyButton } from "./CopyButton";
import { LegConnector } from "./LegConnector";
import { TRANSPORT_MODE_ICONS } from "./LogisticsPanel";

const ROLE_BADGES: Record<TransportDayRole, { label: string; cls: string }> = {
  departure: { label: "Departure", cls: "bg-amber-50 text-amber-800 ring-amber-600/20" },
  arrival: { label: "Arrival", cls: "bg-emerald-50 text-emerald-700 ring-emerald-600/20" },
  same_day: { label: "Same day", cls: "bg-sky-50 text-sky-700 ring-sky-600/20" },
};

export interface DayPlannerPanelProps {
  days: DayWithStops[];
  activeDayId: string | null;
  dayRoute?: DayRouteResponse | null;
  routeLoading?: boolean;
  routeError?: string | null;
  includeHotelAnchors?: boolean;
  onToggleHotelAnchors?: (enabled: boolean) => void;
  onRetryRoute?: () => void;
  onSelectDay: (dayId: string) => void;
  onUpdateDay: (dayId: string, payload: UpdateDayRequest) => Promise<void>;
  onUpdateStop: (stopId: string, payload: UpdateDayStopRequest) => Promise<void>;
  onRemoveStop: (stop: DayStop) => Promise<void>;
  onReorderStops: (dayId: string, nextStops: DayStop[]) => Promise<void>;
  onSelectPlace?: (placeId: string) => void;
  onHoverPlace?: (placeId: string | null) => void;
  onFocusStay?: (stay: Accommodation) => void;
  onFocusTransport?: (transport: Transport) => void;
  onPullFromShortlist?: () => void;
  onOptimizeDay?: () => void;
}

const toEditValues = (s: DayStop): StopEditValues => ({
  startTime: s.start_time ?? "", durationMin: s.duration_min != null ? String(s.duration_min) : "",
  travelModeToNext: s.travel_mode_to_next ?? "", notes: s.notes ?? "",
});

function SortableStopCard({
  stop, index, dragDisabled, actionsDisabled, connector, onSelectPlace, onHoverPlace, onUpdateStop, onRemoveStop,
}: {
  stop: DayStop; index: number; dragDisabled: boolean; actionsDisabled: boolean; connector?: ReactNode;
  onSelectPlace?: (placeId: string) => void; onHoverPlace?: (placeId: string | null) => void;
  onUpdateStop: (stopId: string, payload: UpdateDayStopRequest) => Promise<void>;
  onRemoveStop: (stop: DayStop) => Promise<void>;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: stop.id, disabled: dragDisabled });
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<StopEditValues>(() => toEditValues(stop));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);

  useEffect(() => {
    if (!editing) { setForm(toEditValues(stop)); setErrors({}); setSaveErr(null); }
  }, [stop, editing]);

  const style: CSSProperties = { transform: CSS.Transform.toString(transform), transition };
  const cat = CATEGORY_META[stop.place.category];
  const duration = formatDuration(stop.duration_min ?? stop.place.estimated_duration_min);
  const snippet = stop.notes ?? stop.place.notes;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = validateStopEditForm(form);
    setErrors(res.errors);
    if (!res.payload) return;
    setSaving(true); setSaveErr(null);
    try { await onUpdateStop(stop.id, res.payload); setEditing(false); }
    catch (err) { setSaveErr(err instanceof Error ? err.message : "Failed to update stop"); }
    finally { setSaving(false); }
  };

  return (
    <li ref={setNodeRef} style={style}>
      <div onMouseEnter={() => onHoverPlace?.(stop.place_id)} onMouseLeave={() => onHoverPlace?.(null)}
        className={`rounded-xl border border-slate-200 bg-white p-3 transition ${isDragging ? "opacity-60 shadow-md ring-2 ring-sky-400" : ""}`}>
        <div className="flex items-start gap-2">
        <button type="button" aria-label={`Reorder ${stop.place.name}`} disabled={dragDisabled} {...attributes} {...listeners}
          className="mt-0.5 shrink-0 cursor-grab rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:cursor-not-allowed disabled:opacity-40">
          <GripVertical className="h-4 w-4" aria-hidden="true" />
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 text-[11px] font-semibold text-white">{index + 1}</span>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${cat.badgeClass}`}>{cat.label}</span>
            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">{stop.start_time ?? "Flexible"}</span>
            {duration && <span className="inline-flex items-center gap-1 text-xs text-slate-500"><Clock className="h-3 w-3" aria-hidden="true" />{duration}</span>}
            {stop.travel_mode_to_next && <span className="rounded-md bg-sky-50 px-1.5 py-0.5 text-[11px] font-medium text-sky-700">Next: {TRAVEL_MODE_LABELS[stop.travel_mode_to_next]}</span>}
          </div>
          <h4 className="mt-1 truncate text-sm font-semibold text-slate-900">{stop.place.name}</h4>
          {snippet && <p className="mt-1 line-clamp-2 text-xs text-slate-600">{snippet}</p>}

          {editing ? (
            <form onSubmit={handleSave} className="mt-2.5 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-slate-700">Start time
                  <input type="text" placeholder="HH:MM" value={form.startTime} onChange={(e) => setForm((f) => ({ ...f, startTime: e.target.value }))}
                    className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900" />
                  {errors.startTime && <span className="mt-0.5 block text-[11px] text-rose-600">{errors.startTime}</span>}
                </label>
                <label className="block text-slate-700">Duration (min)
                  <input type="text" inputMode="numeric" placeholder="e.g. 60" value={form.durationMin} onChange={(e) => setForm((f) => ({ ...f, durationMin: e.target.value }))}
                    className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900" />
                  {errors.durationMin && <span className="mt-0.5 block text-[11px] text-rose-600">{errors.durationMin}</span>}
                </label>
              </div>
              <label className="block text-slate-700">Travel mode to next
                <select value={form.travelModeToNext} onChange={(e) => setForm((f) => ({ ...f, travelModeToNext: e.target.value as TravelMode | "" }))}
                  className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900">
                  <option value="">Day default</option>
                  {TRAVEL_MODES.map((m) => <option key={m} value={m}>{TRAVEL_MODE_LABELS[m]}</option>)}
                </select>
              </label>
              <label className="block text-slate-700">Stop notes
                <textarea rows={2} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900" />
                {errors.notes && <span className="mt-0.5 block text-[11px] text-rose-600">{errors.notes}</span>}
              </label>
              {saveErr && <p role="alert" className="text-[11px] text-rose-700">{saveErr}</p>}
              <div className="flex justify-end gap-1.5">
                <button type="button" disabled={saving || actionsDisabled} onClick={() => { setForm(toEditValues(stop)); setEditing(false); }} className="rounded-md border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50">Cancel</button>
                <button type="submit" disabled={saving || actionsDisabled} className="rounded-md bg-sky-600 px-2.5 py-1 font-medium text-white hover:bg-sky-700 disabled:opacity-50">{saving ? "Saving..." : "Save"}</button>
              </div>
            </form>
          ) : (
            <div className="mt-2 flex flex-wrap items-center justify-end gap-1.5 border-t border-slate-100 pt-2">
              {onSelectPlace && (
                <button type="button" aria-label={`Focus ${stop.place.name}`} onClick={() => onSelectPlace(stop.place_id)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50">
                  <MapPin className="h-3 w-3" aria-hidden="true" />Focus
                </button>
              )}
              <button type="button" aria-label={`Edit ${stop.place.name}`} disabled={actionsDisabled} onClick={() => setEditing(true)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                <Pencil className="h-3 w-3" aria-hidden="true" />Edit
              </button>
              <button type="button" aria-label={`Remove ${stop.place.name} from day`} disabled={actionsDisabled} onClick={() => onRemoveStop(stop)}
                className="inline-flex items-center gap-1 rounded-md border border-rose-200 px-2 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50">
                <Trash2 className="h-3 w-3" aria-hidden="true" />Remove
              </button>
            </div>
          )}
        </div>
      </div>
      </div>
      {connector}
    </li>
  );
}

export function DayPlannerPanel({
  days, activeDayId, dayRoute, routeLoading = false, routeError = null, includeHotelAnchors = false, onToggleHotelAnchors, onRetryRoute,
  onSelectDay, onUpdateDay, onUpdateStop, onRemoveStop, onReorderStops,
  onSelectPlace, onHoverPlace, onFocusStay, onFocusTransport, onPullFromShortlist, onOptimizeDay,
}: DayPlannerPanelProps) {
  const activeDay = days.find((d) => d.id === activeDayId) ?? days[0] ?? null;
  const [title, setTitle] = useState(activeDay?.title ?? "");
  const [notes, setNotes] = useState(activeDay?.notes ?? "");
  const [metaErrors, setMetaErrors] = useState<Record<string, string>>({});
  const [savingDay, setSavingDay] = useState(false);
  const [removingStopId, setRemovingStopId] = useState<string | null>(null);
  const [reordering, setReordering] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    setTitle(activeDay?.title ?? ""); setNotes(activeDay?.notes ?? ""); setMetaErrors({}); setActionError(null);
  }, [activeDay?.id, activeDay?.title, activeDay?.notes]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  if (days.length === 0 || !activeDay) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-5 py-8 text-center">
        <Calendar className="mx-auto h-7 w-7 text-slate-400" aria-hidden="true" />
        <h3 className="mt-2.5 text-sm font-semibold text-slate-900">No trip dates set yet</h3>
        <p className="mt-1 text-xs text-slate-600">This draft trip has no scheduled days. Add start and end dates on Trips Home to generate your daily tabs.</p>
      </div>
    );
  }

  const stopBusy = reordering || removingStopId !== null;
  const metaDirty = (title.trim() || null) !== (activeDay.title ?? null) || (notes.trim() || null) !== (activeDay.notes ?? null);
  const runDayAction = async (fn: () => Promise<void>, fallback: string, setBusy: (v: boolean) => void) => {
    setBusy(true); setActionError(null);
    try { await fn(); }
    catch (err) { setActionError(err instanceof Error ? err.message : fallback); }
    finally { setBusy(false); }
  };

  const handleSaveMeta = (e: React.FormEvent) => {
    e.preventDefault();
    const res = validateDayMetaForm({ title, notes });
    setMetaErrors(res.errors);
    if (res.payload) void runDayAction(() => onUpdateDay(activeDay.id, res.payload!), "Failed to save day details", setSavingDay);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    if (!event.over || stopBusy) return;
    const nextStops = reorderStopList(activeDay.stops, String(event.active.id), String(event.over.id));
    if (nextStops) void runDayAction(() => onReorderStops(activeDay.id, nextStops), "Failed to reorder stops; order restored.", setReordering);
  };

  const hasGeocodedStayingHotel = activeDay.staying_accommodations.some(hasStayCoords);
  const hasAnchoredStay = Boolean(includeHotelAnchors && hasGeocodedStayingHotel);
  const minRouteStops = hasAnchoredStay ? 1 : 2;
  const matchedRoute = dayRoute?.day_id === activeDay.id && activeDay.stops.length >= minRouteStops ? dayRoute : null;
  const { hotelStartLeg, stopLegs, hotelEndLeg } = matchedRoute
    ? splitDayRouteLegs(matchedRoute.legs)
    : { hotelStartLeg: null, stopLegs: [], hotelEndLeg: null };
  const firstGeocodedStay = activeDay.staying_accommodations.find(hasStayCoords) ?? null;
  const anchorStayName =
    activeDay.staying_accommodations.find((s) => s.id === (hotelStartLeg?.from_stop_id ?? hotelEndLeg?.to_stop_id))?.name ??
    firstGeocodedStay?.name ??
    "Stay";
  const stayRows = [
    ...activeDay.staying_accommodations.map((s) => ({
      stay: s,
      badge: s.is_check_in ? "Check-in" : "Staying",
      badgeCls: s.is_check_in ? "bg-indigo-100 text-indigo-800" : "bg-slate-200 text-slate-800",
      timeText: s.is_check_in ? formatStayTimes(s.check_in_time, null) : formatStayTimes(s.check_in_time, s.check_out_time),
    })),
    ...activeDay.check_out_accommodations.map((s) => ({
      stay: s,
      badge: "Check-out",
      badgeCls: "bg-amber-100 text-amber-800",
      timeText: formatStayTimes(null, s.check_out_time),
    })),
  ];

  return (
    <div className="space-y-3">
      <div role="tablist" aria-label="Trip days" className="flex gap-1.5 overflow-x-auto pb-1">
        {days.map((day) => (
          <button key={day.id} type="button" role="tab" aria-selected={day.id === activeDay.id} onClick={() => onSelectDay(day.id)}
            className={`shrink-0 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
              day.id === activeDay.id ? "border-sky-600 bg-sky-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}>
            Day {day.day_number} · {formatDayTabDate(day.date)} ({day.stops.length})
          </button>
        ))}
      </div>

      {actionError && (
        <div role="alert" className="flex items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
          <span>{actionError}</span>
          <button type="button" aria-label="Dismiss error" onClick={() => setActionError(null)} className="rounded p-0.5 hover:bg-rose-100"><X className="h-3.5 w-3.5" aria-hidden="true" /></button>
        </div>
      )}

      <form onSubmit={handleSaveMeta} className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-0 flex-1 text-slate-700">Day title
            <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Day theme (e.g. Higashiyama & Gion)"
              className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900" />
          </label>
          <label className="w-36 text-slate-700">Default travel mode
            <select value={activeDay.default_travel_mode} disabled={savingDay}
              onChange={(e) => void runDayAction(() => onUpdateDay(activeDay.id, { default_travel_mode: e.target.value as TravelMode }), "Failed to update travel mode", setSavingDay)}
              className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900">
              {TRAVEL_MODES.map((m) => <option key={m} value={m}>{TRAVEL_MODE_LABELS[m]}</option>)}
            </select>
          </label>
        </div>
        {metaErrors.title && <p className="text-[11px] text-rose-600">{metaErrors.title}</p>}
        <label className="block text-slate-700">Day notes
          <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Reminders or rainy-day backup..."
            className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900" />
        </label>
        {metaErrors.notes && <p className="text-[11px] text-rose-600">{metaErrors.notes}</p>}
        {metaDirty && <div className="flex justify-end"><button type="submit" disabled={savingDay} className="rounded-md bg-sky-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-sky-700 disabled:opacity-50">{savingDay ? "Saving..." : "Save day"}</button></div>}
      </form>

      {stayRows.length > 0 && (
        <section aria-label="Day accommodations" className="space-y-2 rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-3 text-xs">
          {stayRows.map(({ stay, badge, badgeCls, timeText }) => (
            <div key={`${badge}-${stay.id}`} className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <BedDouble className="h-3.5 w-3.5 shrink-0 text-indigo-600" aria-hidden="true" />
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${badgeCls}`}>{badge}</span>
                  <span className="truncate font-semibold text-slate-900">{stay.name}</span>
                  {timeText && <span className="text-slate-600">{timeText}</span>}
                </div>
                {stay.address && <p className="truncate text-[11px] text-slate-600">{stay.address}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {stay.booking_ref && <CopyButton text={stay.booking_ref} label={stay.booking_ref} ariaLabel={`Copy booking reference for ${stay.name}`} />}
                {hasStayCoords(stay) && onFocusStay && (
                  <button type="button" aria-label={`Focus ${stay.name} on map`} onClick={() => onFocusStay(stay)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50">
                    <MapPin className="h-3 w-3" aria-hidden="true" />Focus
                  </button>
                )}
              </div>
            </div>
          ))}
          {activeDay.staying_accommodations.length > 0 && (
            <div className="border-t border-indigo-200/60 pt-2">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-800">
                <input type="checkbox" checked={hasAnchoredStay} disabled={!hasGeocodedStayingHotel || !onToggleHotelAnchors}
                  onChange={(e) => onToggleHotelAnchors?.(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 disabled:cursor-not-allowed disabled:opacity-50" />
                <span>Anchor route to stay</span>
              </label>
              {!hasGeocodedStayingHotel && <p className="mt-1 text-[11px] text-amber-800">Add coordinates to your staying accommodation to anchor routes.</p>}
            </div>
          )}
        </section>
      )}

      {activeDay.transports.length > 0 && (
        <section aria-label="Day transports" className="space-y-2">
          {activeDay.transports.map((t) => {
            const Icon = TRANSPORT_MODE_ICONS[t.mode] ?? Route;
            const role = ROLE_BADGES[t.day_role];
            const [carrierRef, routeText] = [formatTransportCarrierRef(t), formatTransportRoute(t)];
            return (
              <div key={t.id} className="rounded-xl border border-slate-200 bg-white p-2.5 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${role.cls}`}>{role.label}</span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-700">
                        <Icon className="h-3 w-3 text-sky-600" aria-hidden="true" />{getTransportModeMeta(t.mode).label}
                      </span>
                      {carrierRef && <span className="text-[11px] text-slate-500">{carrierRef}</span>}
                    </div>
                    <p className="truncate font-semibold text-slate-900">{t.title}</p>
                    <p className="text-[11px] text-slate-600">{formatTransportSchedule(t)}{routeText ? ` · ${routeText}` : ""}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {t.booking_ref && <CopyButton text={t.booking_ref} label={t.booking_ref} ariaLabel={`Copy booking reference for ${t.title}`} />}
                    {hasAnyTransportCoords(t) && onFocusTransport && (
                      <button type="button" aria-label={`Focus ${t.title} on map`} onClick={() => onFocusTransport(t)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50">
                        <MapPin className="h-3 w-3" aria-hidden="true" />Focus
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {activeDay.stops.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-7 text-center">
          <p className="text-xs font-medium text-slate-700">No stops scheduled for Day {activeDay.day_number} yet.</p>
        </div>
      ) : (
        <>
          {routeError && activeDay.stops.length >= minRouteStops && (
            <div role="status" className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-800">
              <span>{routeError}</span>
              {onRetryRoute && (
                <button type="button" onClick={onRetryRoute} className="inline-flex items-center gap-1 rounded border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-medium text-amber-800 hover:bg-amber-50">
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />Retry
                </button>
              )}
            </div>
          )}
          {matchedRoute && matchedRoute.legs.length > 0 && (
            <p className="text-xs text-slate-600">
              Total travel: <span className="font-medium text-slate-800">{formatRouteDuration(matchedRoute.total_duration_seconds)} &middot; {formatDistance(matchedRoute.total_distance_meters)}</span>
            </p>
          )}
          {hasAnchoredStay && (hotelStartLeg || routeLoading) && (
            <LegConnector anchorLabel={`${anchorStayName} → ${activeDay.stops[0]!.place.name}`} dayDefaultMode={activeDay.default_travel_mode}
              leg={hotelStartLeg} loading={routeLoading} />
          )}
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={activeDay.stops.map((s) => s.id)} strategy={verticalListSortingStrategy}>
              <ul aria-label={`Day ${activeDay.day_number} stops`} className="space-y-1">
                {activeDay.stops.map((stop, idx) => {
                  const nextStop = activeDay.stops[idx + 1];
                  const leg = nextStop
                    ? stopLegs.find((l) => l.from_stop_id === stop.id && l.to_stop_id === nextStop.id) ?? null
                    : null;
                  return (
                    <SortableStopCard key={stop.id} stop={stop} index={idx} dragDisabled={stopBusy} actionsDisabled={stopBusy}
                      connector={nextStop ? (
                        <LegConnector fromStop={stop} toStop={nextStop} dayDefaultMode={activeDay.default_travel_mode}
                          leg={leg} loading={routeLoading} disabled={stopBusy}
                          onChangeMode={(stopId, mode) => onUpdateStop(stopId, { travel_mode_to_next: mode })} />
                      ) : null}
                      onSelectPlace={onSelectPlace} onHoverPlace={onHoverPlace} onUpdateStop={onUpdateStop}
                      onRemoveStop={(s) => runDayAction(() => onRemoveStop(s), "Failed to remove stop", (v) => setRemovingStopId(v ? s.id : null))} />
                  );
                })}
              </ul>
            </SortableContext>
          </DndContext>
          {hasAnchoredStay && (hotelEndLeg || routeLoading) && (
            <LegConnector anchorLabel={`${activeDay.stops[activeDay.stops.length - 1]!.place.name} → ${anchorStayName}`}
              dayDefaultMode={activeDay.default_travel_mode} leg={hotelEndLeg} loading={routeLoading} />
          )}
        </>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3">
        <button type="button" disabled={!onPullFromShortlist} onClick={onPullFromShortlist} title={onPullFromShortlist ? undefined : "Available in #30"}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50">
          <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />+ Pull from Shortlist
        </button>
        <button type="button" disabled={!onOptimizeDay || activeDay.stops.length < 3 || stopBusy} onClick={onOptimizeDay}
          title={activeDay.stops.length < 3 ? "Add at least 3 stops to optimize route order" : undefined}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />Optimize Day Order
        </button>
        {activeDay.stops.length < 3 && (
          <p className="text-[11px] text-slate-500">Add at least 3 stops to optimize route order.</p>
        )}
      </div>
    </div>
  );
}
