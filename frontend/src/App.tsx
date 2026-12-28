import { useEffect, useState } from "react";
import { Route, Routes } from "react-router-dom";
import { AlertTriangle, CheckCircle2, Compass, Loader2, RefreshCw } from "lucide-react";
import {
  ApiError,
  getHealth,
  isAbortError,
  type HealthResponse,
} from "./api/client";

type HealthState =
  | { kind: "loading" }
  | { kind: "healthy"; data: HealthResponse }
  | { kind: "error"; message: string };

function WorkspaceShell() {
  return (
    <section className="flex flex-1 items-center justify-center p-6">
      <div className="max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm">
        <Compass className="mx-auto mb-3 h-10 w-10 text-sky-600" aria-hidden="true" />
        <h2 className="text-lg font-semibold text-slate-900">
          Map Workspace Ready
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          Frontend scaffold and API health checks are active. Interactive map
          and trip views plug in here next.
        </p>
      </div>
    </section>
  );
}

export default function App() {
  const [health, setHealth] = useState<HealthState>({ kind: "loading" });
  const [retryToken, setRetryToken] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setHealth({ kind: "loading" });

    getHealth(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setHealth({ kind: "healthy", data });
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || isAbortError(err)) {
          return;
        }
        const message =
          err instanceof ApiError ? err.message : "Unable to reach API";
        setHealth({ kind: "error", message });
      });

    return () => {
      controller.abort();
    };
  }, [retryToken]);

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 shadow-xs">
        <div className="flex items-center gap-2.5">
          <Compass className="h-6 w-6 text-sky-600" aria-hidden="true" />
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">
            Trip Planner
          </h1>
        </div>

        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2 text-sm"
        >
          {health.kind === "loading" && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 font-medium text-slate-700">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              Checking API...
            </span>
          )}

          {health.kind === "healthy" && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 font-medium text-emerald-700 ring-1 ring-emerald-600/20">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>API Healthy</span>
              <span className="text-xs text-emerald-600">
                v{health.data.version}
              </span>
            </span>
          )}

          {health.kind === "error" && (
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-3 py-1 font-medium text-rose-700 ring-1 ring-rose-600/20">
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>API Unavailable:</span>
                <span className="text-xs font-normal">{health.message}</span>
              </span>
              <button
                type="button"
                onClick={() => setRetryToken((prev) => prev + 1)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                Retry
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="flex flex-1 flex-col">
        <Routes>
          <Route path="/" element={<WorkspaceShell />} />
          <Route path="*" element={<WorkspaceShell />} />
        </Routes>
      </main>
    </div>
  );
}
