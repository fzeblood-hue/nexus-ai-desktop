"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Check, ChevronDown, Search, SlidersHorizontal, Star } from "lucide-react";
import type { PublicModel } from "@/lib/types";
import { cn } from "@/lib/utils";
import { LiquidHeart, TabPill, originStyle } from "@/components/ui/motion-kit";

const RECENT_KEY = "nexus-recent-models";
const FAV_KEY = "nexus-favorite-models";
const RECENT_MAX = 5;

export const THINK_VALUES = ["low", "medium", "high"] as const;
export type ThinkValue = (typeof THINK_VALUES)[number];
export const THINK_OPTIONS: { value: ThinkValue; label: string }[] = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" }
];

function readStoredList(key: string): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function writeStoredList(key: string, list: string[]) {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    // storage unavailable
  }
}

export function getFavoriteModels(): string[] {
  return typeof window === "undefined" ? [] : readStoredList(FAV_KEY);
}

export function toggleFavoriteModel(id: string): boolean {
  if (typeof window === "undefined") return false;
  const list = readStoredList(FAV_KEY);
  const has = list.includes(id);
  writeStoredList(FAV_KEY, has ? list.filter((x) => x !== id) : [id, ...list]);
  return !has;
}

const PROVIDER_NAMES: Record<string, string> = {
  free: "Nexus Free",
  openai: "OpenAI",
  google: "Google",
  anthropic: "Anthropic",
  xai: "xAI",
  deepseek: "DeepSeek",
  mistral: "Mistral",
  meta: "Meta · Llama",
  qwen: "Qwen",
  cohere: "Cohere",
  perplexity: "Perplexity",
  groq: "Groq",
  nvidia: "NVIDIA NIM",
  huggingface: "Hugging Face",
  ollama: "Ollama (Local)"
};

const PROVIDER_ORDER = ["free", "ollama", "google", "nvidia", "huggingface", "openai", "anthropic", "xai", "deepseek", "mistral", "meta", "qwen", "perplexity", "groq", "cohere"];

/** Badge colors for the honest free-access classification. */
export function freeBadgeClass(badge: string | undefined): string {
  switch (badge) {
    case "free":
      return "border-emerald-500/50 bg-emerald-500/15 text-emerald-300";
    case "free-local":
      return "border-sky-500/50 bg-sky-500/15 text-sky-300";
    case "free-limited":
      return "border-amber-500/50 bg-amber-500/15 text-amber-300";
    case "free-trial":
      return "border-fuchsia-500/50 bg-fuchsia-500/15 text-fuchsia-300";
    default:
      return "border-ink-600 bg-ink-800 text-muted";
  }
}

export function freeBadgeLabel(model: PublicModel): string | null {
  if (!model.free) return null;
  return model.free.label;
}

export function providerName(id: string): string {
  if (PROVIDER_NAMES[id]) return PROVIDER_NAMES[id];
  return id ? id.charAt(0).toUpperCase() + id.slice(1) : "Model";
}

/** Short context badge: 1M, 262K, 128K… */
export function contextLabel(model: PublicModel): string | null {
  const n = model.contextWindow;
  if (!n || n <= 0) return null;
  if (n >= 1_000_000) {
    const m = n / 1_000_000;
    return `${m >= 2 ? Number(m.toFixed(1)) : 1}M`;
  }
  return `${Math.round(n / 1000)}K`;
}

function capabilityLabels(model: PublicModel): string[] {
  const out: string[] = [];
  const caps = model.capabilities ?? [];
  if (caps.includes("chat")) out.push("Text");
  if (caps.includes("vision")) out.push("Image");
  if (caps.includes("tools")) out.push("Tools");
  if (caps.includes("streaming")) out.push("Streaming");
  if (caps.includes("long-context")) out.push("Long context");
  return out;
}

/** "Anthropic · 200K context · Text, Image, Tools" */
export function modelMetaText(model: PublicModel): string {
  const parts = [providerName(model.provider)];
  const ctx = contextLabel(model);
  if (ctx) parts.push(`${ctx} context`);
  const caps = capabilityLabels(model);
  if (caps.length) parts.push(caps.slice(0, 4).join(", "));
  return parts.join(" · ");
}

type Tab = { id: string; label: string };

type Row = { kind: "header"; label: string } | { kind: "model"; model: PublicModel };

export function ModelPicker({
  models,
  value,
  onChange,
  disabled
}: {
  models: PublicModel[];
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState("all");
  const [active, setActive] = useState<string | null>(null);
  const [recents, setRecents] = useState<string[]>([]);
  const [favorites, setFavorites] = useState<string[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; bottom: number; width: number } | null>(null);

  const selected = useMemo(() => models.find((m) => m.id === value) ?? null, [models, value]);

  // The composer deck clips overflow, so the popup is portaled to <body> and
  // positioned above its trigger button with fixed coordinates.
  const place = useCallback(() => {
    const el = rootRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const width = Math.min(window.innerWidth - 16, 560);
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    const bottom = Math.max(8, window.innerHeight - r.top + 8);
    setPos({ left, bottom, width });
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, place]);

  const refreshStored = useCallback(() => {
    setRecents(readStoredList(RECENT_KEY));
    setFavorites(readStoredList(FAV_KEY));
  }, []);

  // Open/close: load recents + favorites, focus search, reset query.
  useEffect(() => {
    if (!open) return;
    refreshStored();
    setQuery("");
    setActive(value || null);
    const t = setTimeout(() => searchRef.current?.focus(), 20);
    return () => clearTimeout(t);
  }, [open, value, refreshStored]);

  // Ctrl+F focuses search while the picker is open; Escape closes it.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      } else if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const providerIds = useMemo(() => {
    const ids = Array.from(new Set(models.map((m) => m.provider)));
    return ids.sort((a, b) => {
      const ia = PROVIDER_ORDER.indexOf(a);
      const ib = PROVIDER_ORDER.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
  }, [models]);

  const tabs: Tab[] = useMemo(() => {
    const list: Tab[] = [{ id: "all", label: "All" }];
    if (favorites.some((id) => models.some((m) => m.id === id))) {
      list.push({ id: "favorites", label: "Favorites" });
    }
    if (models.some((m) => m.free && m.free.badge !== "paid")) {
      list.push({ id: "__free", label: "Free" });
    }
    for (const p of providerIds) list.push({ id: p, label: providerName(p) });
    return list;
  }, [favorites, models, providerIds]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return models.filter((m) => {
      if (tab === "favorites" && !favorites.includes(m.id)) return false;
      if (tab === "__free" && (!m.free || m.free.badge === "paid")) return false;
      if (tab !== "all" && tab !== "favorites" && tab !== "__free" && m.provider !== tab) return false;
      if (!q) return true;
      const hay = `${m.name} ${m.id} ${providerName(m.provider)} ${m.description ?? ""}`.toLowerCase();
      return q.split(/\s+/).every((part) => hay.includes(part));
    });
  }, [models, tab, query, favorites]);

  // Rows: Recent (when browsing All with no query), then grouped by provider.
  const rows: Row[] = useMemo(() => {
    const out: Row[] = [];
    if (tab === "all" && !query.trim()) {
      const recentModels = recents
        .map((id) => filtered.find((m) => m.id === id))
        .filter((m): m is PublicModel => Boolean(m));
      if (recentModels.length > 0) {
        out.push({ kind: "header", label: "Recent" });
        for (const m of recentModels) out.push({ kind: "model", model: m });
      }
      for (const p of providerIds) {
        const list = filtered.filter((m) => m.provider === p);
        if (list.length === 0) continue;
        out.push({ kind: "header", label: providerName(p) });
        for (const m of list) out.push({ kind: "model", model: m });
      }
      return out;
    }
    for (const m of filtered) out.push({ kind: "model", model: m });
    return out;
  }, [tab, query, recents, filtered, providerIds]);

  const flatModels = useMemo(
    () => rows.filter((r): r is { kind: "model"; model: PublicModel } => r.kind === "model").map((r) => r.model),
    [rows]
  );

  // Keep an active row even after filtering.
  useEffect(() => {
    if (!open) return;
    if (active && flatModels.some((m) => m.id === active)) return;
    const firstSelectable = flatModels.find((m) => m.available);
    setActive(firstSelectable ? firstSelectable.id : null);
  }, [open, flatModels, active]);

  const pick = useCallback(
    (model: PublicModel) => {
      if (!model.available) return;
      const nextRecents = [model.id, ...readStoredList(RECENT_KEY).filter((id) => id !== model.id)].slice(0, RECENT_MAX);
      writeStoredList(RECENT_KEY, nextRecents);
      setRecents(nextRecents);
      onChange(model.id);
      setOpen(false);
    },
    [onChange]
  );

  const onSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (flatModels.length === 0) return;
      const idx = flatModels.findIndex((m) => m.id === active);
      const dir = e.key === "ArrowDown" ? 1 : -1;
      let next = idx === -1 ? (dir === 1 ? 0 : flatModels.length - 1) : (idx + dir + flatModels.length) % flatModels.length;
      // skip unavailable rows
      for (let i = 0; i < flatModels.length; i++) {
        if (flatModels[next].available) break;
        next = (next + dir + flatModels.length) % flatModels.length;
      }
      setActive(flatModels[next].id);
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      const hit = flatModels.find((m) => m.id === active && m.available);
      if (hit) pick(hit);
    }
  };

  const activeModel = useMemo(
    () => models.find((m) => m.id === active) ?? selected,
    [models, active, selected]
  );

  const toggleFavoriteCurrent = () => {
    if (!selected) return;
    toggleFavoriteModel(selected.id);
    refreshStored();
  };
  const isSelectedFavorite = Boolean(selected && favorites.includes(selected.id));

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={disabled || models.length === 0}
        title={selected ? `${selected.name} — ${modelMetaText(selected)}` : "Choose a model"}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={cn(
          "inline-flex max-w-[210px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition disabled:opacity-50",
          open
            ? "border-violet-500/60 bg-violet-600/15 text-violet-100"
            : "border-ink-600/70 bg-ink-950/60 text-fg hover:border-violet-500/40"
        )}
      >
        <span className="truncate">{selected ? selected.name : models.length === 0 ? "No models" : "Select model"}</span>
        <ChevronDown className={cn("h-3 w-3 shrink-0 text-muted transition-transform", open && "rotate-180")} />
      </button>

      {open &&
        createPortal(
          <>
            <button
              type="button"
              className="fixed inset-0 z-[1190] cursor-default"
              aria-label="Close model picker"
              tabIndex={-1}
              onClick={() => setOpen(false)}
            />
            <div
              role="listbox"
              aria-label="Models"
              style={{
                position: "fixed",
                left: pos?.left ?? Math.max(8, Math.min(window.innerWidth - 568, 16)),
                bottom: pos?.bottom ?? 96,
                width: pos?.width ?? Math.min(window.innerWidth - 16, 560),
                ...originStyle(rootRef.current)
              }}
              className="origin-pop z-[1200] overflow-hidden rounded-2xl border border-ink-700 bg-ink-900/95 shadow-[0_30px_90px_-20px_rgba(0,0,0,0.95)] backdrop-blur-xl"
            >
            {/* Search header */}
            <div className="flex items-center gap-2 border-b border-ink-700/60 px-3 py-2.5">
              <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-ink-700/60 bg-ink-950/70 px-2.5 py-1.5 transition focus-within:border-violet-500/60 focus-within:ring-2 focus-within:ring-violet-500/15">
                <Search className="h-3.5 w-3.5 shrink-0 text-muted" />
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={onSearchKeyDown}
                  placeholder="Search models"
                  className="w-full min-w-0 bg-transparent text-xs text-fg outline-none placeholder:text-muted/60"
                  aria-label="Search models"
                  spellCheck={false}
                  autoComplete="off"
                />
                <kbd className="hidden shrink-0 rounded border border-ink-700 bg-ink-900 px-1.5 py-0.5 text-[9px] font-medium text-muted/70 sm:inline">
                  Ctrl F
                </kbd>
              </div>
              <LiquidHeart
                filled={isSelectedFavorite}
                onToggle={() => {
                  if (selected) toggleFavoriteCurrent();
                }}
                title={isSelectedFavorite ? "Remove current model from favorites" : "Favorite current model"}
                className={cn(!selected && "pointer-events-none opacity-30")}
              />
              <Link
                href="/models"
                onClick={() => setOpen(false)}
                title="Open model settings"
                aria-label="Open model settings"
                className="rounded-lg border border-ink-700/70 bg-ink-950/60 p-1.5 text-muted transition hover:border-violet-500/40 hover:text-fg"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
              </Link>
            </div>

            {/* Category tabs — sliding pill indicator */}
            <div className="overflow-x-auto border-b border-ink-700/60 px-3 py-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <TabPill
                tabs={tabs.map((t) => ({ id: t.id, label: t.label }))}
                value={tab}
                onChange={setTab}
                className="flex items-center gap-1"
                itemClassName="shrink-0 rounded-md px-2.5 py-1 text-[11px] font-medium"
              />
            </div>

            {/* Model list */}
            <div className="max-h-[330px] overflow-y-auto px-2 py-2">
              {rows.length === 0 && (
                <p className="px-3 py-6 text-center text-xs text-muted/70">
                  No models match{query.trim() ? ` “${query.trim()}”` : ""}.
                </p>
              )}
              {rows.map((row, i) => {
                if (row.kind === "header") {
                  return (
                    <p
                      key={`h-${row.label}-${i}`}
                      className="px-2 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-muted/60"
                    >
                      {row.label}
                    </p>
                  );
                }
                const m = row.model;
                const isSelected = m.id === value;
                const isActive = m.id === active;
                const ctx = contextLabel(m);
                const suffix = m.relay ? "Relay" : providerName(m.provider);
                return (
                  <button
                    key={`${m.id}-${i}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    aria-disabled={!m.available}
                    disabled={!m.available}
                    onMouseEnter={() => setActive(m.id)}
                    onClick={() => pick(m)}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left transition",
                      isSelected
                        ? "border-violet-500/45 bg-violet-600/15"
                        : isActive
                          ? "border-transparent bg-ink-800/80"
                          : "border-transparent hover:bg-ink-800/60",
                      !m.available && "cursor-not-allowed opacity-40"
                    )}
                  >
                    <span className="min-w-0 truncate text-[13px] font-medium text-fg">{m.name}</span>
                    {m.free && m.free.badge !== "paid" && (
                      <span className={cn("shrink-0 rounded border px-1.5 py-0.5 text-[9px] font-semibold tracking-wide", freeBadgeClass(m.free.badge))}>
                        {m.free.label}
                      </span>
                    )}
                    <span className="shrink-0 text-[11px] text-muted/70">
                      {m.available ? suffix : "not configured"}
                    </span>
                    <span className="flex-1" />
                    {ctx && (
                      <span className="shrink-0 rounded-md border border-ink-700/70 bg-ink-950/60 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-muted">
                        {ctx}
                      </span>
                    )}
                    {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-violet-300" />}
                  </button>
                );
              })}
            </div>

            {/* Footer: highlighted model info */}
            {activeModel && (
              <div className="flex items-center justify-between gap-3 border-t border-ink-700/60 px-3.5 py-2.5 text-[11px]">
                <p className="min-w-0 truncate text-muted">
                  <span className="font-medium text-fg">{activeModel.name}</span> · {modelMetaText(activeModel)}
                </p>
                <span className="shrink-0 text-[10px] text-muted/60">↑↓ · Enter</span>
              </div>
            )}
            </div>
          </>,
          document.body
        )}
    </div>
  );
}

export function ThinkMenu({
  value,
  onChange,
  model,
  disabled
}: {
  value: ThinkValue;
  onChange: (v: ThinkValue) => void;
  model?: PublicModel | null;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [favorite, setFavorite] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; bottom: number } | null>(null);
  const current = THINK_OPTIONS.find((o) => o.value === value) ?? THINK_OPTIONS[1];

  const place = useCallback(() => {
    const el = rootRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const width = 224;
    const left = Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8));
    const bottom = Math.max(8, window.innerHeight - r.top + 8);
    setPos({ left, bottom });
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    setFavorite(Boolean(model && readStoredList(FAV_KEY).includes(model.id)));
  }, [open, model]);

  const toggleFavorite = () => {
    if (!model) return;
    const next = toggleFavoriteModel(model.id);
    setFavorite(next);
  };

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={disabled}
        className={cn(
          "inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition disabled:opacity-50",
          open
            ? "border-violet-500/60 bg-violet-600/15 text-violet-100"
            : "border-ink-600/70 bg-ink-950/60 text-muted hover:border-violet-500/40 hover:text-fg"
        )}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Reasoning depth"
      >
        <span className="text-muted">Think</span>
        <span className="text-fg">{current.label}</span>
      </button>

      {open &&
        createPortal(
          <>
            <button
              type="button"
              className="fixed inset-0 z-[1190] cursor-default"
              aria-label="Close thinking menu"
              tabIndex={-1}
              onClick={() => setOpen(false)}
            />
            <div
              role="menu"
              style={{
                position: "fixed",
                left: pos?.left ?? Math.max(8, window.innerWidth - 232),
                bottom: pos?.bottom ?? 96,
                width: 224,
                ...originStyle(rootRef.current)
              }}
              className="origin-pop z-[1200] overflow-hidden rounded-xl border border-ink-700 bg-ink-900/95 p-1 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.95)] backdrop-blur-xl"
            >
            {THINK_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                role="menuitemradio"
                aria-checked={value === opt.value}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={cn(
                  "flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition",
                  value === opt.value ? "bg-violet-600/15 text-violet-100" : "text-muted hover:bg-ink-800 hover:text-fg"
                )}
              >
                <span>{opt.label}</span>
                {value === opt.value && <Check className="h-3.5 w-3.5 text-violet-300" />}
              </button>
            ))}
            <div className="my-1 border-t border-ink-700/60" />
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={favorite}
              disabled={!model}
              onClick={toggleFavorite}
              className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs text-muted transition hover:bg-ink-800 hover:text-fg disabled:opacity-40"
            >
              <span className="inline-flex items-center gap-1.5">
                <Star className={cn("h-3.5 w-3.5", favorite ? "fill-amber-300 text-amber-300" : "text-muted")} />
                Favorite
              </span>
              {favorite && <Check className="h-3.5 w-3.5 text-violet-300" />}
            </button>
            {model && (
              <div className="mt-1 border-t border-ink-700/60 px-2.5 pb-1 pt-2 text-[10px] leading-relaxed text-muted/80">
                <p className="font-medium text-muted">{providerName(model.provider)}</p>
                <p>{modelMetaText(model)}</p>
              </div>
            )}
            </div>
          </>,
          document.body
        )}
    </div>
  );
}
