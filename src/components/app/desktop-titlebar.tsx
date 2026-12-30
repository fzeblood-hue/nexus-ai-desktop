"use client";

import { useEffect, useState } from "react";
import { Maximize2, Minimize2 } from "lucide-react";

/**
 * Custom Windows title bar shown only inside the Electron desktop shell.
 * Native minimize / maximize / close buttons are drawn by Electron's
 * titleBarOverlay in the top-right corner; the CSS reserves that space through
 * env(titlebar-area-*) so nothing is ever hidden behind the window controls.
 */
export function DesktopTitlebar() {
  const [isDesktop, setIsDesktop] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [activity, setActivity] = useState<string | null>(null);

  useEffect(() => {
    const bridge = window.nexusDesktop;
    if (!bridge?.isDesktop) return;
    setIsDesktop(true);
    let mounted = true;
    const sync = async () => {
      try {
        const state = await bridge.window?.("state");
        if (mounted && state && typeof state === "object") {
          const s = state as { fullscreen?: boolean };
          if (typeof s.fullscreen === "boolean") setFullscreen(s.fullscreen);
        }
      } catch {
        // state IPC unavailable — keep defaults
      }
    };
    void sync();

    const onActivity = (e: Event) => {
      const detail = (e as CustomEvent<{ working: boolean; label?: string }>).detail;
      setActivity(detail?.working ? detail.label || "Working…" : null);
    };
    const onFs = () => void sync();
    const onMessage = (e: MessageEvent) => {
      const data = e.data as
        | { source?: string; type?: string; payload?: { working?: boolean; label?: string; fullscreen?: boolean } }
        | null;
      if (!data || data.source !== "nexus-desktop") return;
      if (data.type === "activity") {
        setActivity(data.payload?.working ? data.payload.label || "Working…" : null);
      } else if (data.type === "window-state") {
        if (typeof data.payload?.fullscreen === "boolean") setFullscreen(data.payload.fullscreen);
      }
    };
    window.addEventListener("nexus:desktop-activity", onActivity);
    window.addEventListener("nexus:desktop-window-state", onFs);
    window.addEventListener("resize", onFs);
    window.addEventListener("message", onMessage);
    return () => {
      mounted = false;
      window.removeEventListener("nexus:desktop-activity", onActivity);
      window.removeEventListener("nexus:desktop-window-state", onFs);
      window.removeEventListener("resize", onFs);
      window.removeEventListener("message", onMessage);
    };
  }, []);

  if (!isDesktop) return null;

  return (
    <div className="desktop-titlebar" role="presentation">
      <span className="flex items-center gap-2">
        <span className="flex h-4 w-4 items-center justify-center rounded-[5px] bg-gradient-to-br from-violet-500 to-fuchsia-500 text-[9px] font-bold text-white">
          N
        </span>
        <span className="font-medium tracking-tight text-fg/80">Nexus AI</span>
        {activity && (
          <span className="ml-1 truncate text-[11px] text-violet-300/90" aria-live="polite">
            · {activity}
          </span>
        )}
      </span>
      <button
        type="button"
        onClick={() => {
          void window.nexusDesktop?.window?.("toggle-fullscreen");
        }}
        className="ml-auto flex h-6 w-7 items-center justify-center rounded-md text-muted transition hover:bg-ink-800 hover:text-fg"
        title={fullscreen ? "Exit full screen (F11)" : "Full screen (F11)"}
        aria-label={fullscreen ? "Exit full screen" : "Full screen"}
      >
        {fullscreen ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
      </button>
    </div>
  );
}
