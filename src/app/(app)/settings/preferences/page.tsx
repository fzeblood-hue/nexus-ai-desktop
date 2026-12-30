"use client";

import { useEffect, useMemo, useState } from "react";
import { apiFetch } from "@/lib/client-api";
import type { PreferencesRow, PublicModel } from "@/lib/types";
import { Spinner } from "@/components/ui/spinner";

const PROVIDER_NAMES: Record<string, string> = {
  openai: "OpenAI",
  google: "Google",
  anthropic: "Anthropic",
  xai: "xAI",
  deepseek: "DeepSeek",
  mistral: "Mistral",
  meta: "Meta (Llama)",
  qwen: "Qwen",
  cohere: "Cohere",
  perplexity: "Perplexity",
  groq: "Groq",
  free: "Nexus Free"
};

export default function PreferencesPage() {
  const [models, setModels] = useState<PublicModel[]>([]);
  const [prefs, setPrefs] = useState<PreferencesRow | null>(null);
  const [modelId, setModelId] = useState("");
  const [thinking, setThinking] = useState<"low" | "medium" | "high">("medium");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const [p, m] = await Promise.all([
          apiFetch<{ preferences: PreferencesRow }>("/api/preferences"),
          apiFetch<{ models: PublicModel[] }>("/api/models")
        ]);
        setPrefs(p.preferences);
        setModelId(p.preferences?.default_model_id ?? "");
        const t = p.preferences?.default_thinking;
        setThinking(t === "low" || t === "high" ? t : "medium");
        setModels(m.models);
      } catch (e) {
        setMessage({ kind: "err", text: e instanceof Error ? e.message : "Failed to load preferences" });
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const byProvider = useMemo(() => {
    const map = new Map<string, PublicModel[]>();
    for (const m of models) {
      const arr = map.get(m.provider) ?? [];
      arr.push(m);
      map.set(m.provider, arr);
    }
    return Array.from(map.entries());
  }, [models]);

  const selected = models.find((m) => m.id === modelId);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const res = await apiFetch<{ preferences: PreferencesRow }>("/api/preferences", {
        method: "PATCH",
        body: JSON.stringify({ default_model_id: modelId || null, default_thinking: thinking })
      });
      setPrefs(res.preferences);
      setMessage({ kind: "ok", text: "AI preferences saved." });
    } catch (e) {
      setMessage({ kind: "err", text: e instanceof Error ? e.message : "Failed to save" });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="panel flex items-center justify-center gap-2 p-10 text-sm text-muted">
        <Spinner /> Loading preferences…
      </div>
    );
  }

  const availableCount = models.filter((m) => m.available).length;

  return (
    <form onSubmit={save} className="panel p-6">
      <h2 className="text-base font-semibold">AI preferences</h2>
      <p className="mt-1 text-sm text-muted">
        Choose which model new conversations start with. You can always switch inside a chat.
      </p>

      {message && (
        <div
          className={
            message.kind === "ok"
              ? "mt-5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-sm text-emerald-200"
              : "mt-5 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-200"
          }
        >
          {message.text}
        </div>
      )}

      <div className="mt-5 space-y-4 sm:max-w-md">
        <div>
          <label htmlFor="provider" className="label">Default provider</label>
          <input
            id="provider"
            type="text"
            className="field opacity-70"
            readOnly
            value={
              selected
                ? PROVIDER_NAMES[selected.provider] ?? selected.provider
                : prefs?.default_provider
                  ? PROVIDER_NAMES[prefs.default_provider] ?? prefs.default_provider
                  : "None"
            }
          />
          <p className="hint">Derived from the default model you select.</p>
        </div>
        <div>
          <label htmlFor="model" className="label">Default model</label>
          <select id="model" className="field" value={modelId} onChange={(e) => setModelId(e.target.value)}>
            <option value="">No default</option>
            {byProvider.map(([provider, list]) => (
              <optgroup key={provider} label={PROVIDER_NAMES[provider] ?? provider}>
                {list.map((m) => (
                  <option key={m.id} value={m.id} disabled={!m.available}>
                    {m.name}
                    {m.available ? "" : " (not configured)"}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <p className="hint">{availableCount} of {models.length} models are live on this server.</p>
        </div>
        <div>
          <label htmlFor="thinking" className="label">Default thinking level</label>
          <select
            id="thinking"
            className="field"
            value={thinking}
            onChange={(e) => setThinking(e.target.value as "low" | "medium" | "high")}
          >
            <option value="low">Low — fastest replies</option>
            <option value="medium">Medium — balanced</option>
            <option value="high">High — deepest reasoning</option>
          </select>
          <p className="hint">Used for the thinking slider when a new chat opens. You can still change it per chat.</p>
        </div>
      </div>

      <div className="mt-6 flex justify-end">
        <button type="submit" disabled={saving} className="btn-primary">
          {saving && <Spinner />}
          Save preferences
        </button>
      </div>
    </form>
  );
}
