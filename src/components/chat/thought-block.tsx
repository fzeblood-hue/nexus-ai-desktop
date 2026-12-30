"use client";

import { useEffect, useState } from "react";
import { Brain, Check } from "lucide-react";
import { cn } from "@/lib/utils";

/** "45s" · "5m 14s" · "1h 2m" — compact duration like ChatGPT's thought timer. */
export function formatThoughtDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  if (total < 60) return `${total}s`;
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  if (minutes < 60) return seconds ? `${minutes}m ${seconds}s` : `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return rem ? `${hours}h ${rem}m` : `${hours}h`;
}

/**
 * Compact reasoning indicator.
 *
 * Private chain-of-thought / raw reasoning tokens are never shown to the user
 * and never rendered as assistant text. This only displays that the model is
 * thinking and how long it took — the answer lives in the message bubble.
 */
export function ThoughtBlock({
  ms,
  startedAt,
  live
}: {
  /** Kept for API compatibility; the text is intentionally NOT displayed. */
  text?: string;
  /** Final duration in milliseconds (persisted or measured). */
  ms?: number;
  /** Wall-clock start time (Date.now()) for the live timer. */
  startedAt?: number;
  /** True while the model is still producing reasoning tokens. */
  live?: boolean;
  defaultOpen?: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!live) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [live]);

  const elapsedMs = live && startedAt ? Math.max(0, now - startedAt) : ms ?? 0;
  const hasDuration = elapsedMs >= 1000;

  if (!live && !hasDuration) return null;

  return (
    <div className="mb-2 flex w-full max-w-full items-center gap-1.5 px-1 py-1 text-[13px] leading-5 text-muted/70">
      <span className={cn("grid h-4 w-4 shrink-0 place-items-center", live ? "text-violet-300" : "text-muted/55")}>
        {live ? <Brain className="h-3.5 w-3.5 animate-pulse" /> : <Check className="h-3 w-3" />}
      </span>
      <span className={cn("shrink-0 font-medium", live ? "text-shimmer" : "text-muted/75")}>
        {live ? "Thinking" : "Thought"}
      </span>
      {hasDuration && (
        <>
          <span className="shrink-0 text-muted/35">·</span>
          <span className="shrink-0 tabular-nums text-muted/55">{formatThoughtDuration(elapsedMs)}</span>
        </>
      )}
    </div>
  );
}
