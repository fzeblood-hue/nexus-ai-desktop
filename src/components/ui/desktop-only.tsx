"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Download, MonitorDown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * True only inside the Nexus AI Desktop shell (Electron bridge present).
 * Returns null until the client has checked, so pages render neither the
 * desktop controls nor the "needs the desktop app" notice on the server-rendered
 * HTML (which used to flash inside the actual desktop app before hydration).
 */
export function useIsDesktop(): boolean | null {
  const [desktop, setDesktop] = useState<boolean | null>(null);
  useEffect(() => {
    const bridge = Boolean(window.nexusDesktop?.isDesktop);
    const marked =
      document.documentElement.classList.contains("nexus-desktop") ||
      document.documentElement.dataset.desktop === "true";
    setDesktop(bridge || marked);
  }, []);
  return desktop;
}

/** Tiny "desktop app only" sign that links straight to the download page. */
export function DesktopOnlyBadge({
  className,
  compact = false,
  label
}: {
  className?: string;
  compact?: boolean;
  label?: string;
}) {
  return (
    <Link
      href="/download"
      onClick={(e) => e.stopPropagation()}
      title="This feature runs on your computer — download the Nexus AI Desktop app to use it"
      className={cn(
        "inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200 transition hover:border-amber-400/70 hover:bg-amber-500/20 hover:text-amber-100",
        className
      )}
    >
      <MonitorDown className="h-3 w-3" />
      {label ?? (compact ? "App only" : "Desktop app only")}
      {!compact && <Download className="h-3 w-3 opacity-80" />}
    </Link>
  );
}

/** Full-width notice for pages that have desktop-only features. */
export function DesktopFeatureNotice({
  title = "Some features here need the desktop app",
  text,
  className
}: {
  title?: string;
  text?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/35 bg-amber-500/[0.08] px-4 py-3",
        className
      )}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-amber-500/35 bg-amber-500/15 text-amber-200">
          <MonitorDown className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-amber-100">{title}</p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-amber-100/70">
            {text ??
              "Opening folders and files on your PC, running commands, screenshots and computer control only work in the Nexus AI Desktop app — your account and projects carry over."}
          </p>
        </div>
      </div>
      <Link
        href="/download"
        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-ink-950 transition hover:bg-amber-400"
      >
        <Download className="h-3.5 w-3.5" /> Download the app
      </Link>
    </div>
  );
}
