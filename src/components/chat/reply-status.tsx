"use client";

import { useEffect, useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatThoughtDuration } from "@/components/chat/thought-block";

/**
 * Unambiguous turn status under an assistant reply:
 *  - while the model (or its tools) is still running → spinner + "Still working · 12s"
 *  - once the reply is complete → green check + "Done · 14s"
 * The timer ticks live so a long tool chain never looks frozen.
 */
export function ReplyStatus({
  live,
  startedAt,
  ms,
  className
}: {
  live: boolean;
  /** Wall-clock start (Date.now()) for the live timer. */
  startedAt?: number;
  /** Final duration in ms once the turn completed. */
  ms?: number;
  className?: string;
}) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!live) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [live]);

  const elapsed = live ? Math.max(0, now - (startedAt ?? now)) : (ms ?? 0);

  if (live) {
    return (
      <div
        className={cn(
          "inline-flex items-center gap-2 rounded-xl border border-violet-500/35 bg-violet-500/10 px-2.5 py-1.5 text-[12px] font-medium text-violet-100 animate-fade-up",
          className
        )}
        role="status"
        aria-live="polite"
      >
        <span className="grid h-4 w-4 shrink-0 place-items-center rounded-full border border-violet-400/50 text-violet-300">
          <Loader2 className="h-3 w-3 animate-spin" />
        </span>
        <span className="text-shimmer">Still working</span>
        <span className="text-violet-200/45">·</span>
        <span className="tabular-nums text-violet-200/70">
          {elapsed >= 1000 ? formatThoughtDuration(elapsed) : "starting…"}
        </span>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "inline-flex items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.08] px-2.5 py-1.5 text-[12px] font-medium text-emerald-100/90 animate-fade-up",
        className
      )}
      role="status"
      aria-live="polite"
    >
      <span className="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-emerald-500/20">
        <Check className="h-3 w-3 text-emerald-300" />
      </span>
      <span>Done</span>
      {elapsed >= 1000 && (
        <>
          <span className="text-emerald-200/40">·</span>
          <span className="tabular-nums text-emerald-200/60">{formatThoughtDuration(elapsed)}</span>
        </>
      )}
    </div>
  );
}
