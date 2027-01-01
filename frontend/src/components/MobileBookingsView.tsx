import { BedDouble, Calendar, ExternalLink, MapPin, Route, Ticket, Train } from "lucide-react";
import type { Accommodation, Transport } from "../api/logistics";
import {
  formatStayDateRange, formatStayTimes, formatTransportCarrierRef, formatTransportRoute,
  formatTransportSchedule, getTransportHubTargets, getTransportModeMeta,
  hasAnyTransportCoords, hasStayCoords, sortAccommodationsChronologically, sortTransportsChronologically,
} from "../utils/logistics";
import { isSafeHttpUrl } from "../utils/places";
import { formatCount } from "../utils/trips";
import { CopyButton } from "./CopyButton";
import { SectionStatus, TRANSPORT_MODE_ICONS } from "./LogisticsPanel";
import { MapsLinkPair, MOBILE_TOUCH_BTN_CLS } from "./MobileTodayView";

export interface MobileBookingsViewProps {
  accommodations: readonly Accommodation[];
  transports: readonly Transport[];
  staysLoading?: boolean;
  staysError?: string | null;
  onRetryStays?: () => void;
  transportsLoading?: boolean;
  transportsError?: string | null;
  onRetryTransports?: () => void;
}

const UNGEOCODED_CLS = "shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-600/20";

export function MobileBookingsView({
  accommodations, transports, staysLoading, staysError, onRetryStays, transportsLoading, transportsError, onRetryTransports,
}: MobileBookingsViewProps) {
  const sortedStays = sortAccommodationsChronologically(accommodations);
  const sortedTransports = sortTransportsChronologically(transports);
  const allEmpty = !staysLoading && !staysError && !transportsLoading && !transportsError && sortedStays.length === 0 && sortedTransports.length === 0;

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900">Bookings</h2>
        {!allEmpty && !staysLoading && !staysError && !transportsLoading && !transportsError && (
          <p className="text-xs text-slate-500">
            {formatCount(sortedStays.length, "stay")} · {formatCount(sortedTransports.length, "transport")}
          </p>
        )}
      </div>

      {allEmpty ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-5 py-8 text-center">
          <Ticket className="mx-auto h-7 w-7 text-slate-400" aria-hidden="true" />
          <p className="mt-2.5 text-sm font-semibold text-slate-900">No bookings added yet</p>
          <p className="mt-1 text-xs text-slate-600">Add stays and transports in Logistics on desktop to keep confirmation codes and map links at hand.</p>
        </div>
      ) : (
        <>
          <section aria-labelledby="mobile-bookings-stays-heading" className="min-w-0 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 id="mobile-bookings-stays-heading" className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <BedDouble className="h-4 w-4 text-sky-600" aria-hidden="true" />
                Accommodations
              </h3>
              {!staysLoading && !staysError && <span className="text-xs text-slate-500">{formatCount(sortedStays.length, "stay")}</span>}
            </div>
            <SectionStatus label="accommodations" loading={staysLoading} error={staysError} onRetry={onRetryStays} retryClassName={MOBILE_TOUCH_BTN_CLS} />
            {!staysLoading && !staysError && (sortedStays.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-4 text-center text-xs text-slate-600">No stays added yet.</p>
            ) : (
              <ul className="space-y-2.5">
                {sortedStays.map((stay) => {
                  const geocoded = hasStayCoords(stay);
                  const times = formatStayTimes(stay.check_in_time, stay.check_out_time);
                  return (
                    <li key={stay.id} className="min-w-0 space-y-2 rounded-xl border border-slate-200 bg-white p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h4 className="min-w-0 break-words text-sm font-semibold text-slate-900">{stay.name}</h4>
                          <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-600">
                            <Calendar className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                            <span className="min-w-0 break-words">{formatStayDateRange(stay.check_in_date, stay.check_out_date)}</span>
                          </p>
                          {times && <p className="mt-0.5 text-xs text-slate-500">{times}</p>}
                        </div>
                        {!geocoded && <span className={UNGEOCODED_CLS}>Ungeocoded</span>}
                      </div>
                      {stay.address && (
                        <p className="flex min-w-0 items-start gap-1 text-xs text-slate-600">
                          <MapPin className="mt-0.5 h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                          <span className="min-w-0 break-all">{stay.address}</span>
                        </p>
                      )}
                      {stay.booking_ref && (
                        <div className="min-w-0">
                          <CopyButton text={stay.booking_ref} label={stay.booking_ref} ariaLabel={`Copy booking reference for ${stay.name}`} className={MOBILE_TOUCH_BTN_CLS} />
                        </div>
                      )}
                      {stay.notes && <p className="min-w-0 break-words text-xs text-slate-600">{stay.notes}</p>}
                      {(geocoded || isSafeHttpUrl(stay.url)) && (
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          {geocoded && <MapsLinkPair target={stay} label={stay.name} />}
                          {isSafeHttpUrl(stay.url) && (
                            <a href={stay.url!} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-sky-700 hover:bg-slate-50">
                              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                              Booking link
                            </a>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            ))}
          </section>

          <section aria-labelledby="mobile-bookings-transports-heading" className="min-w-0 space-y-2.5 border-t border-slate-200 pt-4">
            <div className="flex items-center justify-between gap-2">
              <h3 id="mobile-bookings-transports-heading" className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <Train className="h-4 w-4 text-sky-600" aria-hidden="true" />
                Transports
              </h3>
              {!transportsLoading && !transportsError && <span className="text-xs text-slate-500">{formatCount(sortedTransports.length, "transport")}</span>}
            </div>
            <SectionStatus label="transports" loading={transportsLoading} error={transportsError} onRetry={onRetryTransports} retryClassName={MOBILE_TOUCH_BTN_CLS} />
            {!transportsLoading && !transportsError && (sortedTransports.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-4 text-center text-xs text-slate-600">No transports added yet.</p>
            ) : (
              <ul className="space-y-2.5">
                {sortedTransports.map((t) => {
                  const Icon = TRANSPORT_MODE_ICONS[t.mode] ?? Route;
                  const [geocoded, carrierRef, route, hubs] = [
                    hasAnyTransportCoords(t), formatTransportCarrierRef(t), formatTransportRoute(t), getTransportHubTargets(t),
                  ];
                  return (
                    <li key={t.id} className="min-w-0 space-y-2 rounded-xl border border-slate-200 bg-white p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                              <Icon className="h-3 w-3 text-sky-600" aria-hidden="true" />
                              {getTransportModeMeta(t.mode).label}
                            </span>
                            {carrierRef && <span className="min-w-0 break-words text-xs text-slate-500">{carrierRef}</span>}
                          </div>
                          <h4 className="mt-1 min-w-0 break-words text-sm font-semibold text-slate-900">{t.title}</h4>
                          <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-600">
                            <Calendar className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                            <span className="min-w-0 break-words">{formatTransportSchedule(t)}</span>
                          </p>
                        </div>
                        {!geocoded && <span className={UNGEOCODED_CLS}>Ungeocoded</span>}
                      </div>
                      {route && (
                        <p className="flex min-w-0 items-start gap-1 text-xs text-slate-600">
                          <MapPin className="mt-0.5 h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                          <span className="min-w-0 break-words">{route}</span>
                        </p>
                      )}
                      {t.booking_ref && (
                        <div className="min-w-0">
                          <CopyButton text={t.booking_ref} label={t.booking_ref} ariaLabel={`Copy booking reference for ${t.title}`} className={MOBILE_TOUCH_BTN_CLS} />
                        </div>
                      )}
                      {t.notes && <p className="min-w-0 break-words text-xs text-slate-600">{t.notes}</p>}
                      {hubs.length > 0 && (
                        <div className="space-y-2 pt-0.5">
                          {hubs.map((hub) => (
                            <div key={hub.kind} className="min-w-0 space-y-1">
                              <p className="min-w-0 break-words text-[11px] font-medium text-slate-600">
                                {hub.roleLabel}: {hub.hubLabel}
                              </p>
                              <MapsLinkPair target={hub.target} label={`${t.title} ${hub.kind}`} />
                            </div>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
