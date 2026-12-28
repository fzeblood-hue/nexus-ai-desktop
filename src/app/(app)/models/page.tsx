"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Check,
  Cpu,
  Eye,
  MessageSquare,
  Search,
  Star,
  Wrench,
  Zap,
  Sparkles
} from "lucide-react";
import { apiFetch } from "@/lib/client-api";
import type { FavoriteRow, PreferencesRow, ProviderInfo, PublicModel } from "@/lib/types";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

const CAP_ICONS: Record<string, typeof MessageSquare> = {
  chat: MessageSquare,
  vision: Eye,
  tools: Wrench,
  streaming: Zap,
  "long-context": Sparkles
};

function formatContext(n: number | null): string {
  if (!n) return "—";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M tokens`;
  return `${Math.round(n / 1000)}K tokens`;
}

export default function ModelsPage() {
  const [models, setModels] = useState<PublicModel[]>([]);
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [defaultModel, setDefaultModel] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [providerFilter, setProviderFilter] = useState<string>("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [modelsRes, favRes, prefRes] = await Promise.all([
          apiFetch<{ models: PublicModel[]; providers: ProviderInfo[] }>("/api/models"),
          apiFetch<{ favorites: FavoriteRow[] }>("/api/favorites"),
          apiFetch<{ preferences: PreferencesRow }>("/api/preferences")
        ]);
        if (cancelled) return;
        setModels(modelsRes.models);
        setProviders(modelsRes.providers);
        setFavorites(new Set(favRes.favorites.map((f) => f.model_id)));
        setDefaultModel(prefRes.preferences?.default_model_id ?? null);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Failed to load models");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return models.filter((m) => {
      if (providerFilter !== "all" && m.provider !== providerFilter) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q) ||
        m.provider.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q)
      );
    });
  }, [models, search, providerFilter]);

  const toggleFavorite = async (modelId: string) => {
    const isFav = favorites.has(modelId);
    setFavorites((prev) => {
      const next = new Set(prev);
      if (isFav) next.delete(modelId);
      else next.add(modelId);
      return next;
    });
    try {
      if (isFav) {
        await apiFetch(`/api/favorites?model_id=${encodeURIComponent(modelId)}`, { method: "DELETE" });
      } else {
        await apiFetch("/api/favorites", { method: "POST", body: JSON.stringify({ model_id: modelId }) });
      }
    } catch {
      setFavorites((prev) => {
        const next = new Set(prev);
        if (isFav) next.add(modelId);
        else next.delete(modelId);
        return next;
      });
    }
  };

  const favoriteAll = async () => {
    setBusyId("__all__");
    try {
      const res = await apiFetch<{ favorites: FavoriteRow[] }>("/api/favorites", {
        method: "POST",
        body: JSON.stringify({ all: true })
      });
      setFavorites(new Set(res.favorites.map((f) => f.model_id)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to favorite all models");
    } finally {
      setBusyId(null);
    }
  };

  const allFavorited = models.length > 0 && models.every((m) => favorites.has(m.id));

  const setAsDefault = async (modelId: string) => {
    setBusyId(modelId);
    try {
      await apiFetch("/api/preferences", {
        method: "PATCH",
        body: JSON.stringify({ default_model_id: modelId })
      });
      setDefaultModel(modelId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to set default model");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Model directory</h1>
          <p className="mt-1.5 text-sm text-muted">
            {models.length} models across {providers.length} providers. Availability reflects the keys
            configured on the server.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void favoriteAll()}
            disabled={busyId === "__all__" || allFavorited}
            className={cn("btn-secondary", allFavorited && "cursor-default opacity-60")}
            title={allFavorited ? "All models are favorited" : "Favorite every model"}
          >
            <Star className={cn("h-4 w-4", allFavorited && "fill-current text-amber-300")} />
            {allFavorited ? "All favorited" : "Favorite all"}
          </button>
          <Link href="/compare" className="btn-secondary">
            Compare models
          </Link>
        </div>
      </div>

      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            type="search"
            placeholder="Search models…"
            className="field pl-10"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setProviderFilter("all")}
            className={cn(
              "whitespace-nowrap rounded-xl border px-3 py-2 text-xs font-medium transition",
              providerFilter === "all"
                ? "border-violet-500/50 bg-violet-500/15 text-violet-200"
                : "border-ink-700 bg-ink-850 text-muted hover:text-fg"
            )}
          >
            All providers
          </button>
          {providers.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setProviderFilter(p.id)}
              className={cn(
                "flex items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 py-2 text-xs font-medium transition",
                providerFilter === p.id
                  ? "border-violet-500/50 bg-violet-500/15 text-violet-200"
                  : "border-ink-700 bg-ink-850 text-muted hover:text-fg"
              )}
            >
              {p.name}
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  p.available ? "bg-emerald-400" : "bg-ink-500"
                )}
                title={p.available ? "Configured" : "Not configured"}
              />
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="mt-5 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="mt-10 flex items-center justify-center gap-2 text-sm text-muted">
          <Spinner /> Loading models…
        </div>
      ) : filtered.length === 0 ? (
        <div className="panel mt-8 px-4 py-12 text-center text-sm text-muted">
          No models match your search.
        </div>
      ) : (
        <div className="mt-7 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((m) => {
            const isDefault = defaultModel === m.id;
            const isFav = favorites.has(m.id);
            return (
              <article key={m.id} className="panel panel-hover flex flex-col p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Cpu className="h-3.5 w-3.5 shrink-0 text-violet-400" />
                      <h2 className="truncate text-[15px] font-semibold">{m.name}</h2>
                    </div>
                    <p className="mt-0.5 text-[11px] uppercase tracking-wide text-muted/70">
                      {m.provider}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void toggleFavorite(m.id)}
                    aria-label={isFav ? "Remove favorite" : "Add favorite"}
                    className={cn(
                      "rounded-lg p-1.5 transition",
                      isFav
                        ? "text-amber-300 hover:bg-amber-500/10"
                        : "text-muted hover:bg-ink-800 hover:text-fg"
                    )}
                  >
                    <Star className={cn("h-4 w-4", isFav && "fill-current")} />
                  </button>
                </div>

                <p className="mt-3 flex-1 text-sm leading-relaxed text-muted">{m.description}</p>

                <div className="mt-4 flex flex-wrap gap-1.5">
                  {m.relay && (
                    <span className="chip gap-1" title="Running via the free relay until the provider API key is configured">
                      <Zap className="h-3 w-3" />
                      free relay
                    </span>
                  )}
                  {m.capabilities.map((c) => {
                    const Icon = CAP_ICONS[c] ?? MessageSquare;
                    return (
                      <span key={c} className="chip gap-1 capitalize">
                        <Icon className="h-3 w-3" />
                        {c.replace("-", " ")}
                      </span>
                    );
                  })}
                </div>

                <dl className="mt-4 grid grid-cols-2 gap-2 border-t border-ink-700/70 pt-3 text-xs">
                  <div>
                    <dt className="text-muted/70">Context</dt>
                    <dd className="mt-0.5 font-medium">{formatContext(m.contextWindow)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted/70">Pricing / 1M</dt>
                    <dd className="mt-0.5 font-medium">
                      {m.pricing
                        ? `$${m.pricing.inputPer1M ?? "?"} in · $${m.pricing.outputPer1M ?? "?"} out`
                        : "—"}
                    </dd>
                  </div>
                </dl>

                <div className="mt-4 flex items-center gap-2">
                  {m.available ? (
                    <Link
                      href={`/chat?model=${encodeURIComponent(m.id)}`}
                      className="btn-primary flex-1 py-2 text-xs"
                    >
                      Use in chat
                    </Link>
                  ) : (
                    <span
                      className="btn-secondary flex-1 cursor-not-allowed py-2 text-xs opacity-60"
                      title="Set the provider API key on the server to enable"
                    >
                      Not configured
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={!m.available || busyId === m.id}
                    onClick={() => void setAsDefault(m.id)}
                    className={cn(
                      "btn-secondary px-3 py-2 text-xs",
                      isDefault && "border-violet-500/60 text-violet-200"
                    )}
                    title="Set as default model"
                  >
                    {busyId === m.id ? (
                      <Spinner />
                    ) : isDefault ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Star className="h-3.5 w-3.5" />
                    )}
                    {isDefault ? "Default" : "Set default"}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
