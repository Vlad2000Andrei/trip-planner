import { CalendarDays, ListChecks, Map as MapIcon, Ticket } from "lucide-react";

export type MobileTab = "today" | "map" | "shortlists" | "bookings";

export interface MobileNavProps {
  activeTab: MobileTab;
  onSelectTab: (tab: MobileTab) => void;
}

const MOBILE_TABS: readonly { id: MobileTab; label: string; Icon: typeof CalendarDays }[] = [
  { id: "today", label: "Today", Icon: CalendarDays },
  { id: "map", label: "Map", Icon: MapIcon },
  { id: "shortlists", label: "Shortlists", Icon: ListChecks },
  { id: "bookings", label: "Bookings", Icon: Ticket },
];

export function MobileNav({ activeTab, onSelectTab }: MobileNavProps) {
  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] backdrop-blur-xs"
    >
      <div className="mx-auto grid max-w-lg grid-cols-4">
        {MOBILE_TABS.map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => onSelectTab(id)}
              className={`flex min-h-[44px] min-w-[44px] w-full flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium transition ${
                active ? "text-sky-700" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Icon className={`h-4 w-4 ${active ? "text-sky-600" : "text-slate-500"}`} aria-hidden="true" />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
