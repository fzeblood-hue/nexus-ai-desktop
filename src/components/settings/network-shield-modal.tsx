"use client";

import { useEffect, useState } from "react";
import { Loader2, RefreshCw, ShieldCheck, X } from "lucide-react";
import { cn } from "@/lib/utils";

type ShieldMode = "automatic" | "verified" | "warp" | "tor" | "off";

export interface ShieldNetworkInfo {
  ok: boolean;
  proxyConfigured: boolean;
  shielded: boolean;
  exitIpMasked: string;
  region: string;
  latencyMs: number;
  checkedAt: string;
}

const MODES: {
  id: ShieldMode;
  title: string;
  badge?: string;
  badgeTone?: "active" | "muted";
  text: string;
}[] = [
  {
    id: "automatic",
    title: "Automatic",
    badge: "Active",
    badgeTone: "active",
    text: "Auto-rotates verified proxies, WARP, and Tor the instant a usage limit hits."
  },
  {
    id: "verified",
    title: "Verified Proxies",
    badge: "Queue",
    badgeTone: "muted",
    text: "Pops pre-verified working proxies from the background queue in <1s."
  },
  {
    id: "warp",
    title: "Cloudflare WARP",
    badge: "Proxy",
    badgeTone: "muted",
    text: "Local SOCKS5 proxy (:40000). Never takes over your system Wi-Fi."
  },
  {
    id: "tor",
    title: "Built-in Tor",
    badge: "Backup",
    badgeTone: "muted",
    text: "Zero-setup backup privacy circuit whenever proxies or WARP are busy."
  },
  {
    id: "off",
    title: "Shield Off",
    badge: "Direct",
    badgeTone: "muted",
    text: "Pause routing and connect directly through your normal internet."
  }
];

export function NetworkShieldModal({
  open,
  onClose,
  enabled,
  onToggleEnabled,
  net,
  netLoading,
  onRefresh
}: {
  open: boolean;
  onClose: () => void;
  enabled: boolean;
  onToggleEnabled: (next: boolean) => void;
  net: ShieldNetworkInfo | null;
  netLoading: boolean;
  onRefresh: () => Promise<void> | void;
}) {
  const [simple, setSimple] = useState(true);
  const [showIp, setShowIp] = useState(false);
  const [mode, setMode] = useState<ShieldMode>("automatic");
  const [switching, setSwitching] = useState(false);
  const [tested, setTested] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    try {
      const saved = localStorage.getItem("nexus-shield-mode");
      if (saved && MODES.some((m) => m.id === saved)) setMode(saved as ShieldMode);
    } catch {
      // ignore
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const protectedNow = enabled && Boolean(net?.shielded && net?.ok);

  const chooseMode = (next: ShieldMode) => {
    setMode(next);
    try {
      localStorage.setItem("nexus-shield-mode", next);
    } catch {
      // ignore
    }
    const shouldEnable = next !== "off";
    if (shouldEnable !== enabled) onToggleEnabled(shouldEnable);
  };

  const switchIp = async () => {
    setSwitching(true);
    setTested(null);
    try {
      await onRefresh();
    } finally {
      setSwitching(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Network Shield"
      className="fixed inset-0 z-[95] flex items-center justify-center bg-black/70 p-3 backdrop-blur-md animate-fade-in sm:p-6"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-ink-700 bg-ink-900 shadow-[0_30px_90px_-20px_rgba(0,0,0,0.95)]">
        {/* Header */}
        <div className="flex items-start gap-3 px-5 py-4">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
            <ShieldCheck className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-base font-semibold tracking-tight">Network Shield</h2>
            <p className="mt-0.5 text-xs text-muted">Instant Wi-Fi-safe IP protection for obliterated.</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <div className="inline-flex rounded-lg border border-ink-700 bg-ink-950/60 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setSimple(true)}
                className={cn(
                  "rounded-md px-2 py-1 font-medium transition",
                  simple ? "bg-white/10 text-fg" : "text-muted hover:text-fg"
                )}
              >
                Simple
              </button>
              <button
                type="button"
                onClick={() => setSimple(false)}
                className={cn(
                  "rounded-md px-2 py-1 font-medium transition",
                  !simple ? "bg-white/10 text-fg" : "text-muted hover:text-fg"
                )}
              >
                Advanced
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Network Shield"
              className="rounded-lg p-1.5 text-muted transition hover:bg-ink-800 hover:text-fg"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Status card */}
        <div className="mx-5 mb-4 rounded-xl border border-ink-700/80 bg-ink-950/40 p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
              <span className="truncate font-mono text-sm text-fg">
                {netLoading ? "Checking…" : showIp && net ? net.exitIpMasked : "••••••••••••"}
              </span>
              <span className="shrink-0 rounded-md border border-ink-700 bg-ink-900/60 px-1.5 py-0.5 font-mono text-[10px] text-muted">
                {netLoading ? "…" : net ? `${net.latencyMs} ms` : "—"}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowIp((v) => !v)}
              className="shrink-0 text-[11px] font-medium text-fg underline-offset-2 hover:underline"
            >
              {showIp ? "Hide IP" : "Show IP"}
            </button>
          </div>

          <div className="mt-3 flex items-end justify-between gap-3">
            <p className="max-w-[280px] text-[11px] leading-relaxed text-muted">
              {protectedNow
                ? "Proxy-only routing active — your Wi-Fi and other apps stay untouched."
                : enabled
                  ? "Shield is on, but no proxy is configured yet (set NEXUS_PROXY_URL or HTTPS_PROXY)."
                  : "Shield is paused — requests connect directly through your normal internet."}
            </p>
            <span
              className={cn(
                "shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-semibold",
                protectedNow
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                  : "border-ink-700 bg-ink-900/60 text-muted"
              )}
            >
              {protectedNow ? "Protected" : enabled ? "Unverified" : "Off"}
            </span>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void switchIp()}
              disabled={switching}
              className="inline-flex items-center gap-2 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-ink-950 transition hover:bg-white/90 disabled:opacity-60"
            >
              {switching && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Switch IP Now
            </button>
            <button
              type="button"
              onClick={async () => {
                await onRefresh();
                setTested(`Checked at ${new Date().toLocaleTimeString()}`);
              }}
              disabled={netLoading}
              className="rounded-lg border border-ink-700 bg-ink-900/60 px-3 py-1.5 text-xs font-medium text-fg transition hover:border-ink-600 disabled:opacity-60"
            >
              Test Connection
            </button>
            {tested && <span className="text-[11px] text-muted">{tested}</span>}
          </div>
        </div>

        {/* Shield mode */}
        <div className="px-5 pb-4">
          <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted/70">Shield Mode</p>
          <div className={cn("grid gap-2", simple ? "grid-cols-1" : "sm:grid-cols-2")}>
            {MODES.map((m) => {
              const active = mode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => chooseMode(m.id)}
                  className={cn(
                    "rounded-xl border p-3 text-left transition",
                    active
                      ? "border-emerald-500/40 bg-emerald-500/[0.06]"
                      : "border-ink-700/80 bg-ink-950/40 hover:border-ink-600"
                  )}
                >
                  <span className="flex items-center gap-2">
                    <span
                      className={cn(
                        "h-1.5 w-1.5 shrink-0 rounded-full",
                        active ? "bg-emerald-400" : "bg-muted/50"
                      )}
                    />
                    <span className={cn("text-xs font-semibold", active ? "text-fg" : "text-fg/80")}>{m.title}</span>
                    {m.badge && (
                      <span
                        className={cn(
                          "ml-auto rounded-md border px-1.5 py-0.5 text-[10px] font-medium",
                          active && m.badgeTone === "active"
                            ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                            : "border-ink-700 bg-ink-900/60 text-muted"
                        )}
                      >
                        {m.badge}
                      </span>
                    )}
                  </span>
                  <span className="mt-1 block text-[11px] leading-relaxed text-muted">{m.text}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-ink-700/60 px-5 py-3">
          <button
            type="button"
            onClick={() => void onRefresh()}
            disabled={netLoading}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-muted transition hover:text-fg disabled:opacity-60"
          >
            {netLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Refresh
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-white px-4 py-1.5 text-xs font-semibold text-ink-950 transition hover:bg-white/90"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
