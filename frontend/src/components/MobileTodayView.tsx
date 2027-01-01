import { BedDouble, Calendar, Clock, ExternalLink, Navigation, Route } from "lucide-react";
import type { DayRouteResponse, DayWithStops, TravelMode } from "../api/days";
import type { TransportDayRole } from "../api/logistics";
import { resolveTodayOrFirstDay } from "../utils/date";
import { formatDayTabDate, TRAVEL_MODE_LABELS } from "../utils/days";
import { formatDistance, formatDuration as formatRouteDuration } from "../utils/geo";
import { formatStayTimes, formatTransportCarrierRef, formatTransportRoute, formatTransportSchedule, getTransportModeMeta } from "../utils/logistics";
import { splitDayRouteLegs } from "../utils/mapGeometry";
import { buildMapsLinks, type MapsTarget } from "../utils/mapsLinks";
import { CATEGORY_META, formatDuration } from "../utils/places";
import { CopyButton } from "./CopyButton";
import type { MobileTab } from "./MobileNav";

export interface MobileTodayViewProps {
  days: readonly DayWithStops[];
  activeDayId: string | null;
  dayRoute?: DayRouteResponse | null;
  todayIso?: string;
  onSelectDay: (dayId: string) => void;
  onOpenTab?: (tab: MobileTab) => void;
}

const ROLE_LABELS: Record<TransportDayRole, { label: string; cls: string }> = {
  departure: { label: "Departure", cls: "bg-amber-50 text-amber-800 ring-amber-600/20" },
  arrival: { label: "Arrival", cls: "bg-emerald-50 text-emerald-700 ring-emerald-600/20" },
  same_day: { label: "Same day", cls: "bg-sky-50 text-sky-700 ring-sky-600/20" },
};

export const MOBILE_TOUCH_BTN_CLS = "min-h-[44px] min-w-[44px] px-3 py-2 text-xs";
const LINK_CLS = "inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium hover:bg-slate-50";

export function MapsLinkPair({ target, label, mode }: { target: MapsTarget; label: string; mode?: TravelMode }) {
  const { googleUrl, appleUrl } = buildMapsLinks(target, mode);
  if (!googleUrl && !appleUrl) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {googleUrl && (
        <a href={googleUrl} target="_blank" rel="noopener noreferrer" aria-label={`Open ${label} in Google Maps`} className={`${LINK_CLS} text-sky-700`}>
          <Navigation className="h-3.5 w-3.5" aria-hidden="true" />Google Maps
        </a>
      )}
      {appleUrl && (
        <a href={appleUrl} target="_blank" rel="noopener noreferrer" aria-label={`Open ${label} in Apple Maps`} className={`${LINK_CLS} text-slate-700`}>
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />Apple Maps
        </a>
      )}
    </div>
  );
}

export function MobileTodayView({ days, activeDayId, dayRoute = null, todayIso, onSelectDay, onOpenTab }: MobileTodayViewProps) {
  const activeDay = (activeDayId ? days.find((d) => d.id === activeDayId) : null) ?? resolveTodayOrFirstDay(days, todayIso);

  if (days.length === 0 || !activeDay) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-5 py-8 text-center">
        <Calendar className="mx-auto h-7 w-7 text-slate-400" aria-hidden="true" />
        <h3 className="mt-2.5 text-sm font-semibold text-slate-900">No trip dates set yet</h3>
        <p className="mt-1 text-xs text-slate-600">This draft trip has no scheduled days yet. Browse your Shortlists or Bookings while planning.</p>
        {onOpenTab && (
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button type="button" onClick={() => onOpenTab("shortlists")} className="min-h-[44px] rounded-lg bg-sky-600 px-4 py-2 text-xs font-medium text-white hover:bg-sky-700">Browse Shortlists</button>
            <button type="button" onClick={() => onOpenTab("bookings")} className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50">View Bookings</button>
          </div>
        )}
      </div>
    );
  }

  const matchedRoute = dayRoute?.day_id === activeDay.id ? dayRoute : null;
  const { stopLegs } = matchedRoute ? splitDayRouteLegs(matchedRoute.legs) : { stopLegs: [] };
  const stayRows = [
    ...activeDay.staying_accommodations.map((s) => ({
      stay: s, badge: s.is_check_in ? "Check-in" : "Staying",
      cls: s.is_check_in ? "bg-indigo-100 text-indigo-800" : "bg-slate-200 text-slate-800",
      timeText: s.is_check_in ? formatStayTimes(s.check_in_time, null) : formatStayTimes(s.check_in_time, s.check_out_time),
    })),
    ...activeDay.check_out_accommodations.map((s) => ({
      stay: s, badge: "Check-out", cls: "bg-amber-100 text-amber-800", timeText: formatStayTimes(null, s.check_out_time),
    })),
  ];

  return (
    <div className="min-w-0 space-y-3">
      <div role="tablist" aria-label="Trip days" className="flex gap-1.5 overflow-x-auto pb-1">
        {days.map((day) => {
          const selected = day.id === activeDay.id;
          return (
            <button key={day.id} type="button" role="tab" aria-selected={selected} onClick={() => onSelectDay(day.id)}
              className={`min-h-[44px] shrink-0 rounded-lg border px-3 py-2 text-xs font-medium transition ${
                selected ? "border-sky-600 bg-sky-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}>
              Day {day.day_number} · {formatDayTabDate(day.date)}
            </button>
          );
        })}
      </div>

      {(activeDay.title || activeDay.notes) && (
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
          {activeDay.title && <h3 className="break-words text-sm font-semibold text-slate-900">{activeDay.title}</h3>}
          {activeDay.notes && <p className="mt-1 break-words text-slate-600">{activeDay.notes}</p>}
        </div>
      )}

      {stayRows.length > 0 && (
        <section aria-label="Day accommodations" className="space-y-2">
          {stayRows.map(({ stay, badge, cls, timeText }) => (
            <div key={`${badge}-${stay.id}`} className="space-y-2 rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-3 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <BedDouble className="h-3.5 w-3.5 shrink-0 text-indigo-600" aria-hidden="true" />
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${cls}`}>{badge}</span>
                <span className="min-w-0 break-words font-semibold text-slate-900">{stay.name}</span>
              </div>
              {timeText && <p className="text-slate-600">{timeText}</p>}
              {stay.address && <p className="break-words text-slate-600">{stay.address}</p>}
              <div className="flex flex-wrap items-center gap-2">
                {stay.booking_ref && <CopyButton text={stay.booking_ref} label={stay.booking_ref} ariaLabel={`Copy booking reference for ${stay.name}`} className={MOBILE_TOUCH_BTN_CLS} />}
                <MapsLinkPair target={stay} label={stay.name} />
              </div>
            </div>
          ))}
        </section>
      )}

      {activeDay.transports.length > 0 && (
        <section aria-label="Day transports" className="space-y-2">
          {activeDay.transports.map((t) => {
            const role = ROLE_LABELS[t.day_role];
            const [carrierRef, routeText] = [formatTransportCarrierRef(t), formatTransportRoute(t)];
            return (
              <div key={t.id} className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${role.cls}`}>{role.label}</span>
                  <span className="inline-flex items-center gap-1 font-medium text-slate-700"><Route className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" />{getTransportModeMeta(t.mode).label}</span>
                  {carrierRef && <span className="break-words text-slate-500">{carrierRef}</span>}
                </div>
                <p className="break-words text-sm font-semibold text-slate-900">{t.title}</p>
                <p className="break-words text-slate-600">{formatTransportSchedule(t)}{routeText ? ` · ${routeText}` : ""}</p>
                {t.booking_ref && <CopyButton text={t.booking_ref} label={t.booking_ref} ariaLabel={`Copy booking reference for ${t.title}`} className={MOBILE_TOUCH_BTN_CLS} />}
              </div>
            );
          })}
        </section>
      )}

      {activeDay.stops.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-7 text-center">
          <p className="text-xs font-medium text-slate-700">No stops scheduled for Day {activeDay.day_number} yet.</p>
          {onOpenTab && (
            <button type="button" onClick={() => onOpenTab("shortlists")} className="mt-3 min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50">Browse Shortlists</button>
          )}
        </div>
      ) : (
        <ol aria-label={`Day ${activeDay.day_number} stops`} className="space-y-2.5">
          {activeDay.stops.map((stop, idx) => {
            const prevStop = idx > 0 ? activeDay.stops[idx - 1]! : null;
            const legMode = prevStop?.travel_mode_to_next ?? activeDay.default_travel_mode;
            const leg = prevStop ? stopLegs.find((l) => l.from_stop_id === prevStop.id && l.to_stop_id === stop.id) ?? null : null;
            const cat = CATEGORY_META[stop.place.category];
            const duration = formatDuration(stop.duration_min ?? stop.place.estimated_duration_min);
            const snippet = stop.notes ?? stop.place.notes;
            return (
              <li key={stop.id} className="space-y-2">
                {leg && <p className="ml-3 border-l-2 border-slate-200 pl-3 text-[11px] font-medium text-slate-600">{TRAVEL_MODE_LABELS[leg.mode]} · {formatRouteDuration(leg.duration_seconds)} · {formatDistance(leg.distance_meters)}</p>}
                <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 text-[11px] font-semibold text-white">{idx + 1}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${cat.badgeClass}`}>{cat.label}</span>
                    <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">{stop.start_time ?? "Flexible"}</span>
                    {duration && <span className="inline-flex items-center gap-1 text-xs text-slate-500"><Clock className="h-3 w-3" aria-hidden="true" />{duration}</span>}
                  </div>
                  <h4 className="break-words text-sm font-semibold text-slate-900">{stop.place.name}</h4>
                  {(stop.place.address || stop.place.neighborhood) && <p className="break-words text-xs text-slate-500">{stop.place.address ?? stop.place.neighborhood}</p>}
                  {snippet && <p className="break-words text-xs text-slate-600">{snippet}</p>}
                  <MapsLinkPair target={stop.place} label={stop.place.name} mode={legMode} />
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
