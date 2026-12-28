"use client";

import { useEffect, useState } from "react";
import { Brain, Check, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { Markdown } from "@/components/ui/markdown";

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

/** First meaningful line of the reasoning → short title, ChatGPT-style. */
export function thoughtTitle(text: string): string {
  const lines = text
    .split(/\r?\n/)
    .map((l) =>
      l
        .replace(/^[\s>*#\-–—•]+/, "")
        .replace(/[*_`~]/g, "")
        .trim()
    )
    .filter((l) => l.length > 2);
  if (lines.length === 0) return "";
  const first = lines[0];
  const trimmed = first.length > 64 ? first.slice(0, 64).replace(/[\s,.;:]+$/, "") + "…" : first;
  return trimmed.replace(/[.:]+$/, "");
}

/**
 * Collapsible chain-of-thought panel. While the model is still thinking it
 * shows "Thinking … · 12s" with a shimmer and a ticking timer; when done it
 * collapses to a single muted line: `Thought <title> · 5m 14s` — click to open
 * and read the reasoning.
 */
export function ThoughtBlock({
  text,
  ms,
  startedAt,
  live,
  defaultOpen = false
}: {
  text: string;
  /** Final duration in milliseconds (persisted or measured). */
  ms?: number;
  /** Wall-clock start time (Date.now()) for the live timer. */
  startedAt?: number;
  /** True while the model is still producing reasoning tokens. */
  live?: boolean;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!live) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [live]);

  const title = thoughtTitle(text);
  const elapsedMs = live && startedAt ? Math.max(0, now - startedAt) : ms ?? 0;
  const hasDuration = elapsedMs >= 1000;

  if (!text.trim() && !live) return null;

  return (
    <div className={cn("group/thought mb-2 w-full max-w-full animate-fade-up", open && "rounded-2xl border border-ink-700/50 bg-ink-900/40")}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-1.5 rounded-xl px-1 py-1 text-left text-[13px] leading-5 transition-colors hover:bg-ink-850/50"
      >
        <span
          className={cn(
            "grid h-4 w-4 shrink-0 place-items-center text-muted/60",
            live ? "text-violet-300" : "text-muted/55"
          )}
        >
          {live ? <Brain className="h-3.5 w-3.5 animate-pulse" /> : <ChevronRight className={cn("h-3.5 w-3.5 transition-transform duration-200", open && "rotate-90")} />}
        </span>
        <span
          className={cn(
            "shrink-0 font-medium",
            live ? "text-shimmer" : "text-muted/85"
          )}
        >
          {live ? "Thinking" : "Thought"}
        </span>
        {title && !live && (
          <span className="min-w-0 truncate text-muted/55">{title}</span>
        )}
        {hasDuration && (
          <>
            <span className="shrink-0 text-muted/35">·</span>
            <span className="shrink-0 tabular-nums text-muted/55">{formatThoughtDuration(elapsedMs)}</span>
          </>
        )}
        {!live && !open && (
          <Check className="ml-auto h-3 w-3 shrink-0 text-muted/35" aria-hidden />
        )}
      </button>

      {open && (
        <div className="max-h-80 overflow-y-auto border-t border-ink-700/40 px-4 py-3 text-[13.5px] leading-6 text-muted/85 animate-fade-in">
          {text.trim() ? (
            <Markdown content={text} />
          ) : (
            <span className="text-muted/60">Thinking…</span>
          )}
        </div>
      )}
    </div>
  );
}
