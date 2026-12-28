"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Play, Scale, Square } from "lucide-react";
import { apiFetch } from "@/lib/client-api";
import type { PublicModel } from "@/lib/types";
import { Markdown } from "@/components/ui/markdown";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

interface CompareResult {
  model: string;
  name?: string;
  provider?: string;
  text: string;
  error: string | null;
}

export default function ComparePage() {
  const [models, setModels] = useState<PublicModel[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [prompt, setPrompt] = useState("");
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<CompareResult[] | null>(null);
  const [copiedModel, setCopiedModel] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await apiFetch<{ models: PublicModel[] }>("/api/models");
        setModels(res.models);
        const available = res.models.filter((m) => m.available).slice(0, 2);
        setSelected(available.map((m) => m.id));
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to load models");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const availableByProvider = useMemo(() => {
    const map = new Map<string, PublicModel[]>();
    for (const m of models) {
      if (!m.available) continue;
      const arr = map.get(m.provider) ?? [];
      arr.push(m);
      map.set(m.provider, arr);
    }
    return Array.from(map.entries());
  }, [models]);

  const toggle = (id: string) => {
    setSelected((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 4) return prev;
      return [...prev, id];
    });
  };

  const run = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (selected.length < 2) {
      setError("Pick at least two models to compare.");
      return;
    }
    if (!prompt.trim()) {
      setError("Write a prompt first.");
      return;
    }
    setRunning(true);
    setResults(null);
    try {
      const res = await apiFetch<{ results: CompareResult[] }>("/api/compare", {
        method: "POST",
        body: JSON.stringify({
          models: selected,
          messages: [{ role: "user", content: prompt.trim() }]
        })
      });
      setResults(res.results);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Comparison failed");
    } finally {
      setRunning(false);
    }
  };

  const copy = async (r: CompareResult) => {
    try {
      await navigator.clipboard.writeText(r.text);
      setCopiedModel(r.model);
      setTimeout(() => setCopiedModel(null), 1500);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight sm:text-3xl">
          <Scale className="h-6 w-6 text-violet-400" />
          Compare models
        </h1>
        <p className="mt-1.5 text-sm text-muted">
          Send one prompt to up to four models and read their answers side by side.
        </p>
      </div>

      <form onSubmit={run} className="panel mt-6 p-5 sm:p-6">
        <div>
          <label className="label">Choose models ({selected.length}/4)</label>
          {loading ? (
            <div className="flex items-center gap-2 text-sm text-muted">
              <Spinner /> Loading…
            </div>
          ) : availableByProvider.length === 0 ? (
            <p className="rounded-xl border border-dashed border-ink-700 px-4 py-4 text-sm text-muted">
              No provider keys are configured on the server yet.
            </p>
          ) : (
            <div className="space-y-3">
              {availableByProvider.map(([provider, list]) => (
                <div key={provider}>
                  <p className="mb-1.5 text-[11px] uppercase tracking-wide text-muted/70">{provider}</p>
                  <div className="flex flex-wrap gap-2">
                    {list.map((m) => {
                      const active = selected.includes(m.id);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => toggle(m.id)}
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition",
                            active
                              ? "border-violet-500/60 bg-violet-500/15 text-violet-200"
                              : "border-ink-700 bg-ink-900/60 text-muted hover:text-fg"
                          )}
                        >
                          {active && <Check className="h-3 w-3" />}
                          {m.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="mt-5">
          <label htmlFor="prompt" className="label">Prompt</label>
          <textarea
            id="prompt"
            rows={4}
            className="field resize-y"
            placeholder="Ask something you want answered by several models…"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
          />
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-200">
            {error}
          </div>
        )}

        <div className="mt-4 flex items-center justify-end">
          <button type="submit" disabled={running} className="btn-primary">
            {running ? <Spinner /> : <Play className="h-4 w-4" />}
            {running ? "Running…" : "Compare"}
          </button>
        </div>
      </form>

      {running && (
        <div className="mt-8 flex items-center justify-center gap-2 text-sm text-muted">
          <Spinner /> Waiting for {selected.length} models…
        </div>
      )}

      {results && results.length > 0 && (
        <div
          className={cn(
            "mt-7 grid gap-4",
            results.length === 1 ? "grid-cols-1" : results.length === 2 ? "md:grid-cols-2" : "md:grid-cols-2"
          )}
        >
          {results.map((r) => (
            <article key={r.model} className="panel flex flex-col p-5">
              <div className="mb-3 flex items-center justify-between gap-2 border-b border-ink-700/70 pb-3">
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-semibold">{r.name ?? r.model}</h2>
                  <p className="text-[11px] uppercase tracking-wide text-muted/70">{r.provider}</p>
                </div>
                {r.text && (
                  <button
                    type="button"
                    onClick={() => void copy(r)}
                    className="btn-ghost p-1.5 text-xs"
                    aria-label={`Copy response from ${r.name ?? r.model}`}
                  >
                    {copiedModel === r.model ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                )}
              </div>
              {r.error ? (
                <p className="text-sm text-red-300">{r.error}</p>
              ) : (
                <Markdown content={r.text || "_Empty response_"} />
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
