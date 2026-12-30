"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Check, Gift, Lock, RefreshCw, ShieldCheck, Sparkles } from "lucide-react";
import { apiFetch } from "@/lib/client-api";
import type { PreferencesRow, PublicModel } from "@/lib/types";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { freeBadgeClass } from "@/components/chat/model-picker";
import type { OllamaStatusInfo } from "@/lib/ollama";

const BADGE_LEGEND: { badge: string; label: string; meaning: string }[] = [
  { badge: "free", label: "FREE", meaning: "No provider payment required for the currently configured access method (Nexus Free keyless relay)." },
  { badge: "free-local", label: "FREE LOCAL", meaning: "Runs on your own computer through Ollama — no external inference charges." },
  { badge: "free-limited", label: "FREE LIMITED", meaning: "Has a free usage allowance or rate limits (free API tier, free endpoints, monthly credits)." },
  { badge: "free-trial", label: "FREE TRIAL", meaning: "Uses temporary promotional credits that will run out. FREE MODE blocks these." },
  { badge: "paid", label: "PAID", meaning: "Requires paid access. FREE MODE blocks these so no credits are spent." }
];

export default function FreeModeSettingsPage() {
  const [prefs, setPrefs] = useState<PreferencesRow | null>(null);
  const [models, setModels] = useState<PublicModel[]>([]);
  const [ollama, setOllama] = useState<OllamaStatusInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const [p, m] = await Promise.all([
        apiFetch<{ preferences: PreferencesRow }>("/api/preferences"),
        apiFetch<{ models: PublicModel[] }>("/api/models")
      ]);
      setPrefs(p.preferences);
      setModels(m.models);
      try {
        if (typeof window !== "undefined" && window.nexusDesktop?.ollama) {
          const st = await window.nexusDesktop.ollama.status();
          setOllama({ reachable: Boolean(st.reachable), version: st.version, baseUrl: st.baseUrl, error: st.error, models: st.models ?? [], hardware: st.hardware as OllamaStatusInfo["hardware"], source: "desktop" });
        } else {
          const r = await apiFetch<{ status: OllamaStatusInfo }>("/api/ollama");
          setOllama(r.status);
        }
      } catch {
        setOllama({ reachable: false, models: [], error: "Could not check Ollama status." });
      }
    } catch (err) {
      setMessage({ kind: "err", text: err instanceof Error ? err.message : "Could not load settings." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const patch = async (key: string, body: Record<string, unknown>) => {
    setSaving(key);
    setMessage(null);
    try {
      const res = await apiFetch<{ preferences: PreferencesRow }>("/api/preferences", {
        method: "PATCH",
        body: JSON.stringify(body)
      });
      setPrefs(res.preferences);
      setMessage({ kind: "ok", text: "Saved." });
    } catch (err) {
      setMessage({ kind: "err", text: err instanceof Error ? err.message : "Save failed." });
    } finally {
      setSaving(null);
    }
  };

  const freeModels = useMemo(() => models.filter((m) => m.free && m.free.badge !== "paid"), [models]);
  const paidModels = useMemo(() => models.filter((m) => m.free?.badge === "paid"), [models]);
  const freeMode = prefs?.free_mode === true;
  const autoSelect = prefs?.auto_free_select === true;
  const localTags = useMemo(() => (ollama?.models ?? []).map((m) => m.name), [ollama]);

  if (loading) {
    return (
      <div className="flex min-h-[300px] items-center justify-center">
        <Spinner />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* FREE MODE hero */}
      <section
        className={cn(
          "rounded-2xl border p-5 transition",
          freeMode ? "border-emerald-500/45 bg-emerald-500/[0.07]" : "border-ink-700 bg-ink-850"
        )}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3">
            <span
              className={cn(
                "mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border",
                freeMode ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300" : "border-ink-700 bg-ink-900 text-muted"
              )}
            >
              {freeMode ? <ShieldCheck className="h-5 w-5" /> : <Gift className="h-5 w-5" />}
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-semibold tracking-tight">FREE MODE</h2>
              <p className="mt-1 max-w-2xl text-sm text-muted">
                When FREE MODE is on, Nexus blocks every request that could spend money — paid provider API keys and
                promotional trial credits — and never silently routes a free request to a paid endpoint. Free, free
                local and limited-free models keep working normally.
              </p>
              <p className="mt-2 flex items-center gap-1.5 text-xs font-medium">
                {freeMode ? (
                  <span className="inline-flex items-center gap-1.5 text-emerald-300">
                    <Lock className="h-3.5 w-3.5" /> ON — paid inference is blocked in chat
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-amber-300">
                    <AlertTriangle className="h-3.5 w-3.5" /> OFF — paid models you select use paid API credits
                  </span>
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={freeMode}
            disabled={saving === "free_mode"}
            onClick={() => void patch("free_mode", { free_mode: !freeMode })}
            className={cn(
              "relative h-8 w-14 shrink-0 rounded-full border transition",
              freeMode ? "border-emerald-400/60 bg-emerald-500/70" : "border-ink-600 bg-ink-800"
            )}
          >
            <span
              className={cn(
                "absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all",
                freeMode ? "left-[26px]" : "left-0.5"
              )}
            />
          </button>
        </div>
      </section>

      {message && (
        <p
          className={cn(
            "rounded-xl border px-3.5 py-2 text-sm",
            message.kind === "ok"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
              : "border-red-500/40 bg-red-500/10 text-red-200"
          )}
        >
          {message.text}
        </p>
      )}

      {/* Automatic free model selection */}
      <section className="rounded-2xl border border-ink-700 bg-ink-850 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3">
            <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-violet-500/40 bg-violet-500/15 text-violet-200">
              <Sparkles className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-semibold tracking-tight">AUTO SELECT FREE MODEL</h2>
              <p className="mt-1 max-w-2xl text-sm text-muted">
                Understands each request, checks the capabilities it needs (tool calling for computer control, file
                analysis, vision), and picks the best compatible free model instead of the fastest one. If the selected
                model is paid/trial while FREE MODE is on, or unavailable, Nexus switches to a capable free model and
                tells you which one it used.
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoSelect}
            disabled={saving === "auto_free_select"}
            onClick={() => void patch("auto_free_select", { auto_free_select: !autoSelect })}
            className={cn(
              "relative h-8 w-14 shrink-0 rounded-full border transition",
              autoSelect ? "border-violet-400/60 bg-violet-500/70" : "border-ink-600 bg-ink-800"
            )}
          >
            <span
              className={cn(
                "absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all",
                autoSelect ? "left-[26px]" : "left-0.5"
              )}
            />
          </button>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="text-xs font-medium uppercase tracking-wide text-muted">Free model preference</span>
            <select
              value={prefs?.free_model_preference ?? ""}
              disabled={saving === "free_model_preference"}
              onChange={(e) => void patch("free_model_preference", { free_model_preference: e.target.value || null })}
              className="mt-1.5 w-full rounded-xl border border-ink-700 bg-ink-900 px-3 py-2 text-sm text-fg outline-none focus:border-violet-500/60"
            >
              <option value="">Best compatible free model automatically</option>
              {freeModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} — {m.free?.label}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-[11px] text-muted/80">
              Preferred when it is available and has the capabilities the request needs.
            </span>
          </label>

          <label className="block">
            <span className="text-xs font-medium uppercase tracking-wide text-muted">Local model preference</span>
            <select
              value={prefs?.local_model_preference ?? ""}
              disabled={saving === "local_model_preference"}
              onChange={(e) => void patch("local_model_preference", { local_model_preference: e.target.value || null })}
              className="mt-1.5 w-full rounded-xl border border-ink-700 bg-ink-900 px-3 py-2 text-sm text-fg outline-none focus:border-violet-500/60"
            >
              <option value="">No local preference</option>
              {localTags.map((tag) => (
                <option key={tag} value={tag}>
                  {tag}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-[11px] text-muted/80">
              {localTags.length > 0
                ? "Preferred Ollama model when a local model should be tried first."
                : "No local Ollama models found yet — download one from the Models page."}
            </span>
          </label>
        </div>
      </section>

      {/* Badge legend + usage info */}
      <section className="rounded-2xl border border-ink-700 bg-ink-850 p-5">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Free usage information</h2>
        <div className="mt-3 space-y-2.5">
          {BADGE_LEGEND.map((b) => (
            <div key={b.badge} className="flex flex-wrap items-start gap-2.5 text-sm">
              <span className={cn("mt-0.5 shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold tracking-wide", freeBadgeClass(b.badge))}>
                {b.label}
              </span>
              <span className="min-w-0 flex-1 text-muted">{b.meaning}</span>
              <span className="shrink-0 text-xs tabular-nums text-muted/70">
                {models.filter((m) => m.free?.badge === b.badge).length} model{models.filter((m) => m.free?.badge === b.badge).length === 1 ? "" : "s"}
              </span>
            </div>
          ))}
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-ink-700 bg-ink-900 p-3.5 text-xs text-muted">
            <p className="font-semibold text-fg">Provider information</p>
            <p className="mt-1">
              Free models come from the keyless Nexus Free relay, Google Gemini free-tier API keys, NVIDIA NIM free
              prototyping endpoints, Hugging Face monthly free inference credits, and your own local Ollama runtime.
              Each model card on the Models page explains exactly why it is free and its limits.
            </p>
          </div>
          <div className="rounded-xl border border-ink-700 bg-ink-900 p-3.5 text-xs text-muted">
            <p className="font-semibold text-fg">Model capability information</p>
            <p className="mt-1">
              Free models get the same UI, storage, tools and capability tests as paid models. A model is only marked
              COMPUTER CONTROL READY after it passes a live tool-call probe and a real desktop execution test.
            </p>
            <Link href="/models" className="mt-2 inline-flex items-center gap-1 font-medium text-violet-300 hover:text-violet-200">
              Open Models &amp; capability tests →
            </Link>
          </div>
        </div>
      </section>

      {/* Current status snapshot */}
      <section className="rounded-2xl border border-ink-700 bg-ink-850 p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Configured models right now</h2>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-ink-700 bg-ink-900 px-2.5 py-1.5 text-xs text-muted hover:text-fg"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <div>
            <p className="text-xs font-medium text-emerald-300">Free &amp; limited-free ({freeModels.length})</p>
            <ul className="mt-2 space-y-1.5 text-xs">
              {freeModels.slice(0, 12).map((m) => (
                <li key={m.id} className="flex items-center gap-2">
                  <span className={cn("shrink-0 rounded border px-1.5 py-0.5 text-[9px] font-semibold", freeBadgeClass(m.free?.badge))}>
                    {m.free?.label}
                  </span>
                  <span className="truncate text-fg">{m.name}</span>
                </li>
              ))}
              {freeModels.length === 0 && <li className="text-muted">No free models detected.</li>}
            </ul>
          </div>
          <div>
            <p className="text-xs font-medium text-muted">Paid — optional, {freeMode ? "blocked by FREE MODE" : "allowed"} ({paidModels.length})</p>
            <ul className="mt-2 space-y-1.5 text-xs">
              {paidModels.slice(0, 8).map((m) => (
                <li key={m.id} className="flex items-center gap-2">
                  <span className="shrink-0 rounded border border-ink-600 bg-ink-800 px-1.5 py-0.5 text-[9px] font-semibold text-muted">PAID</span>
                  <span className="truncate text-muted">{m.name}</span>
                </li>
              ))}
              {paidModels.length === 0 && (
                <li className="flex items-center gap-1.5 text-muted">
                  <Check className="h-3.5 w-3.5 text-emerald-400" /> No paid provider keys configured on this server.
                </li>
              )}
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
}
