import { useEffect, useRef, useState } from "react";
import { AlertCircle, Check, Copy } from "lucide-react";

export interface CopyButtonProps {
  text: string; label?: string; copiedLabel?: string; ariaLabel?: string; className?: string; timeoutMs?: number;
}

function copyWithExecCommand(text: string): boolean {
  if (typeof document === "undefined" || typeof document.execCommand !== "function" || !document.body) return false;
  const ta = document.createElement("textarea");
  ta.value = text; ta.readOnly = true; ta.setAttribute("aria-hidden", "true");
  ta.style.cssText = "position:fixed;top:-9999px;left:-9999px;opacity:0;";
  document.body.appendChild(ta); ta.focus(); ta.select();
  try { return document.execCommand("copy"); } catch { return false; } finally { ta.remove(); }
}

export function CopyButton({ text, label = "Copy", copiedLabel = "Copied", ariaLabel, className = "", timeoutMs = 1800 }: CopyButtonProps) {
  const [status, setStatus] = useState<"idle" | "copied" | "error">("idle");
  const timerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; if (timerRef.current !== null) window.clearTimeout(timerRef.current); };
  }, []);

  const handleCopy = async () => {
    let ok = false;
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      try { await navigator.clipboard.writeText(text); ok = true; } catch { ok = false; }
    }
    if (!ok) ok = copyWithExecCommand(text);
    if (!mountedRef.current) return;
    setStatus(ok ? "copied" : "error");
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => { timerRef.current = null; if (mountedRef.current) setStatus("idle"); }, timeoutMs);
  };

  const textLabel = status === "copied" ? copiedLabel : status === "error" ? "Copy failed" : label;
  const tone = status === "copied" ? "border-emerald-300 bg-emerald-50 text-emerald-700"
    : status === "error" ? "border-rose-300 bg-rose-50 text-rose-700"
    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50";
  const Icon = status === "copied" ? Check : status === "error" ? AlertCircle : Copy;

  return (
    <button type="button" aria-label={status === "idle" ? (ariaLabel ?? label) : textLabel} onClick={() => void handleCopy()}
      className={`inline-flex max-w-full items-center gap-1 rounded-md border px-2 py-0.5 text-left text-[11px] font-medium transition ${tone} ${className}`}>
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span aria-live="polite" className="min-w-0 break-all">{textLabel}</span>
    </button>
  );
}
