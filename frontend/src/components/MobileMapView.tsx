import { useEffect, useState } from "react";
import { Loader2, LocateFixed, LocateOff, RotateCw, X } from "lucide-react";
import type { PlaceCategory } from "../api/places";
import type { GeolocationState } from "../hooks/useGeolocation";
import { CATEGORY_META } from "../utils/places";
import { TripMap, type TripMapProps } from "./TripMap";

const MOBILE_CATEGORIES: readonly PlaceCategory[] = ["food", "coffee", "drinks", "activity"];
const TOUCH_BTN_CLS = "inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition";

export interface MobileMapViewProps extends Omit<TripMapProps, "userCoords" | "activeCategories"> {
  geolocation: Pick<GeolocationState, "status" | "coords" | "errorMessage" | "errorKind">;
  onRequestLocation: () => void;
  onClearLocation: () => void;
}

export function MobileMapView({ geolocation, onRequestLocation, onClearLocation, ...mapProps }: MobileMapViewProps) {
  const [activeCategories, setActiveCategories] = useState<PlaceCategory[]>([]);
  const [errorDismissed, setErrorDismissed] = useState(false);

  useEffect(() => {
    if (geolocation.status === "loading") setErrorDismissed(false);
  }, [geolocation.status]);

  const toggleCategory = (cat: PlaceCategory) => {
    setActiveCategories((prev) => (prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]));
  };

  const isLoading = geolocation.status === "loading";
  const isReady = geolocation.status === "ready" && geolocation.coords !== null;
  const showError = geolocation.status === "error" && Boolean(geolocation.errorMessage) && !errorDismissed;

  return (
    <div className="flex h-full min-h-[320px] flex-col">
      <div className="shrink-0 space-y-2 border-b border-slate-200 bg-white px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={isLoading}
            aria-busy={isLoading}
            aria-pressed={isReady}
            onClick={() => { setErrorDismissed(false); onRequestLocation(); }}
            className={`${TOUCH_BTN_CLS} ${
              isReady ? "border-sky-600 bg-sky-600 text-white hover:bg-sky-700" : "border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
            } disabled:opacity-60`}
          >
            {isLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" />}
            {isLoading ? "Locating..." : "Near Me"}
          </button>
          {isReady && (
            <button
              type="button"
              aria-label="Turn off location"
              onClick={onClearLocation}
              className={`${TOUCH_BTN_CLS} border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}
            >
              <LocateOff className="h-3.5 w-3.5" aria-hidden="true" />
              Turn off
            </button>
          )}
          <div role="group" aria-label="Category filters" className="flex flex-wrap items-center gap-1.5">
            {MOBILE_CATEGORIES.map((cat) => {
              const active = activeCategories.includes(cat);
              return (
                <button
                  key={cat}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleCategory(cat)}
                  className={`${TOUCH_BTN_CLS} rounded-full ${
                    active ? "border-sky-600 bg-sky-600 text-white" : "border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  {CATEGORY_META[cat].label}
                </button>
              );
            })}
          </div>
        </div>

        {showError && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <span className="min-w-0 flex-1 break-words">{geolocation.errorMessage}</span>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                aria-label="Retry location"
                onClick={() => { setErrorDismissed(false); onRequestLocation(); }}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-md border border-amber-300 bg-white px-2.5 text-xs font-medium text-amber-900 hover:bg-amber-100"
              >
                <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                Retry
              </button>
              <button
                type="button"
                aria-label="Dismiss location error"
                onClick={() => setErrorDismissed(true)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-amber-800 hover:bg-amber-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="relative min-h-0 flex-1">
        <TripMap {...mapProps} userCoords={geolocation.coords} activeCategories={activeCategories} />
      </div>
    </div>
  );
}
