"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  Clock,
  FolderKanban,
  History,
  MessageSquare,
  RefreshCw,
  Save,
  ShieldCheck,
  Terminal,
  type LucideIcon
} from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { cn, formatRelative } from "@/lib/utils";
import type { ActivityData, ActivityItem, ActivityKind, ActivityStatus } from "@/lib/activity";

type FilterKind = "all" | ActivityKind;

const KIND_META: Record<ActivityKind, { label: string; icon: LucideIcon; tone: string }> = {
  chat: { label: "Chat", icon: MessageSquare, tone: "bg-violet-500/15 text-violet-300" },
  project: { label: "Project", icon: FolderKanban, tone: "bg-sky-500/15 text-sky-300" },
  revision: { label: "Revision", icon: Save, tone: "bg-amber-500/15 text-amber-300" },
  build: { label: "Build", icon: Terminal, tone: "bg-emerald-500/15 text-emerald-300" },
  capability: { label: "Capability", icon: ShieldCheck, tone: "bg-fuchsia-500/15 text-fuchsia-300" }
};

const STATUS_DOT: Record<ActivityStatus, string> = {
  ok: "bg-emerald-400",
  error: "bg-red-400",
  info: "bg-violet-400"
};

const FILTERS: { kind: FilterKind; label: string }[] = [
  { kind: "all", label: "All" },
  { kind: "chat", label: "Chats" },
  { kind: "project", label: "Projects" },
  { kind: "revision", label: "Revisions" },
  { kind: "build", label: "Builds" },
  { kind: "capability", label: "Capability" }
];

function dayKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "unknown";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function dayLabel(key: string): string {
  if (key === "unknown") return "Unknown date";
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (key === dayKey(today.toISOString())) return "Today";
  if (key === dayKey(yesterday.toISOString())) return "Yesterday";
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric"
  });
}

function RowBody({ item }: { item: ActivityItem }) {
  const meta = KIND_META[item.kind];
  const Icon = meta.icon;
  return (
    <>
      <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", meta.tone)}>
        <Icon className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", STATUS_DOT[item.status])} />
          <span className="min-w-0 truncate text-[13px] font-medium text-fg">{item.title}</span>
        </span>
        <span className="mt-0.5 block truncate text-[11.5px] text-muted">{item.detail}</span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1">
        <span className="whitespace-nowrap text-[10.5px] text-muted/60">{formatRelative(item.timestamp)}</span>
        <span className="rounded-full border border-ink-700/80 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.08em] text-muted/60">
          {meta.label}
        </span>
      </span>
    </>
  );
}

export function ActivityPanel() {
  const [data, setData] = useState<ActivityData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterKind>("all");

  const load = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    try {
      const res = await fetch("/api/activity", { cache: "no-store" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error || `Request failed (${res.status})`);
      }
      const next = (await res.json()) as ActivityData;
      setData({ activities: Array.isArray(next.activities) ? next.activities : [], summary: next.summary });
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load activity.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onFocus = () => void load(true);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load(true);
    }, 45000);
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.clearInterval(timer);
    };
  }, [load]);

  const activities = data?.activities ?? [];
  const filtered = useMemo(
    () => (filter === "all" ? activities : activities.filter((item) => item.kind === filter)),
    [activities, filter]
  );

  const counts = useMemo(() => {
    const result: Record<FilterKind, number> = {
      all: activities.length,
      chat: 0,
      project: 0,
      revision: 0,
      build: 0,
      capability: 0
    };
    for (const item of activities) result[item.kind]++;
    return result;
  }, [activities]);

  const groups = useMemo(() => {
    const out: { key: string; items: ActivityItem[] }[] = [];
    for (const item of filtered) {
      const key = dayKey(item.timestamp);
      const last = out[out.length - 1];
      if (last && last.key === key) last.items.push(item);
      else out.push({ key, items: [item] });
    }
    return out;
  }, [filtered]);

  const summary = data?.summary;

  return (
    <div className="mx-auto max-w-5xl px-5 py-8 sm:px-8">
      <div className="flex flex-wrap items-start justify-between gap-4 animate-fade-up">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-semibold tracking-tight sm:text-3xl">
            <Activity className="h-6 w-6 text-violet-400" />
            Activity
          </h1>
          <p className="mt-1.5 text-sm text-muted">
            Everything happening across your chats, projects, revisions and builds.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={refreshing || loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-ink-700/80 bg-ink-900/70 px-3 py-2 text-xs font-medium text-muted transition hover:border-violet-500/40 hover:text-fg disabled:cursor-default disabled:opacity-60"
        >
          {refreshing ? <Spinner className="h-3.5 w-3.5 text-violet-300" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Refresh
        </button>
      </div>

      <section className="mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6" aria-label="Workspace summary">
        {[
          { label: "Chats", value: summary ? String(summary.conversations) : "—" },
          { label: "Messages", value: summary ? String(summary.messages) : "—" },
          { label: "Projects", value: summary ? String(summary.projects) : "—" },
          { label: "Revisions", value: summary ? String(summary.revisions) : "—" },
          { label: "Builds", value: summary ? String(summary.builds) : "—" },
          {
            label: "Last active",
            value: summary?.lastActivityAt ? formatRelative(summary.lastActivityAt) : "—",
            icon: Clock
          }
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border border-ink-700/70 bg-ink-900/70 px-3 py-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted/60">{stat.label}</p>
            <p className="mt-1 truncate text-lg font-semibold tracking-tight text-fg">{stat.value}</p>
          </div>
        ))}
      </section>

      <section className="mt-6 rounded-2xl border border-ink-700/70 bg-ink-900/50 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-fg">
              <History className="h-4 w-4 text-violet-300" />
              ACTIVITY PANEL
            </h2>
            <p className="mt-0.5 text-[11.5px] text-muted/70">
              {data ? `${summary?.total ?? 0} event${(summary?.total ?? 0) === 1 ? "" : "s"} across your workspace` : "Loading your workspace history"}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter activity">
            {FILTERS.map((f) => (
              <button
                key={f.kind}
                type="button"
                role="tab"
                aria-selected={filter === f.kind}
                onClick={() => setFilter(f.kind)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition",
                  filter === f.kind
                    ? "border-violet-500/50 bg-violet-600/20 text-violet-100"
                    : "border-ink-700/80 bg-ink-950/40 text-muted hover:border-violet-500/30 hover:text-fg"
                )}
              >
                {f.label}
                <span className="text-[10px] text-muted/60">{counts[f.kind]}</span>
              </button>
            ))}
          </div>
        </div>

        {loading && !data ? (
          <div className="flex items-center justify-center gap-2 py-16 text-xs text-muted">
            <Spinner className="h-4 w-4 text-violet-300" />
            Loading activity...
          </div>
        ) : error && !data ? (
          <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-xs text-red-200">
            <p>{error}</p>
            <button
              type="button"
              onClick={() => void load()}
              className="mt-2 rounded-lg border border-red-400/40 px-2.5 py-1 text-[11px] font-medium text-red-100 transition hover:bg-red-500/20"
            >
              Try again
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-ink-700/80 px-4 py-12 text-center">
            <p className="text-sm font-medium text-fg">
              {activities.length === 0 ? "No activity yet" : `No ${filter} activity`}
            </p>
            <p className="mt-1 text-xs text-muted/70">
              {activities.length === 0
                ? "Start a chat or create a project and it will appear here."
                : "Pick another filter to see the rest of your workspace history."}
            </p>
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            {error && (
              <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                Could not refresh: {error}
              </p>
            )}
            {groups.map((group) => (
              <div key={group.key}>
                <p className="mb-2 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted/60">
                  <span className="h-1.5 w-1.5 rounded-full bg-violet-400/70" />
                  {dayLabel(group.key)}
                  <span className="font-medium normal-case tracking-normal text-muted/40">
                    {group.items.length} event{group.items.length === 1 ? "" : "s"}
                  </span>
                </p>
                <ul className="space-y-1.5">
                  {group.items.map((item) => (
                    <li key={item.id}>
                      {item.href ? (
                        <Link
                          href={item.href}
                          className="flex items-center gap-3 rounded-xl border border-ink-700/70 bg-ink-950/40 px-3 py-2.5 transition hover:border-violet-500/40 hover:bg-violet-600/10"
                        >
                          <RowBody item={item} />
                        </Link>
                      ) : (
                        <div className="flex items-center gap-3 rounded-xl border border-ink-700/70 bg-ink-950/40 px-3 py-2.5">
                          <RowBody item={item} />
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>

      <p className="mt-4 flex items-start gap-2 text-[11px] leading-relaxed text-muted/60">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400/80" />
        Read-only view built from the data already in your workspace. No chats, messages, projects or storage are moved, rewritten, or replaced.
      </p>
    </div>
  );
}
