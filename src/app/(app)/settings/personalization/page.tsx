"use client";

import { useEffect, useMemo, useState } from "react";
import { apiFetch } from "@/lib/client-api";
import type { InstructionsRow, PreferencesRow, PublicModel } from "@/lib/types";
import { Spinner } from "@/components/ui/spinner";

const TONES = [
  { value: "balanced", label: "Balanced" },
  { value: "professional", label: "Professional" },
  { value: "friendly", label: "Friendly" },
  { value: "casual", label: "Casual" },
  { value: "direct", label: "Direct" }
];

const LENGTHS = [
  { value: "concise", label: "Concise" },
  { value: "medium", label: "Medium" },
  { value: "detailed", label: "Detailed" }
];

export default function PersonalizationPage() {
  const [models, setModels] = useState<PublicModel[]>([]);
  const [aboutYou, setAboutYou] = useState("");
  const [responseStyle, setResponseStyle] = useState("");
  const [length, setLength] = useState("medium");
  const [tone, setTone] = useState("balanced");
  const [language, setLanguage] = useState("auto");
  const [defaultModel, setDefaultModel] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const [inst, prefs, modelsRes] = await Promise.all([
          apiFetch<{ instructions: InstructionsRow }>("/api/instructions"),
          apiFetch<{ preferences: PreferencesRow }>("/api/preferences"),
          apiFetch<{ models: PublicModel[] }>("/api/models")
        ]);
        const i = inst.instructions;
        if (i) {
          setAboutYou(i.about_you ?? "");
          setResponseStyle(i.response_style ?? "");
          setLength(i.response_length ?? "medium");
          setTone(i.tone ?? "balanced");
          setLanguage(i.language ?? "auto");
        }
        setDefaultModel(prefs.preferences?.default_model_id ?? "");
        setModels(modelsRes.models);
      } catch (e) {
        setMessage({ kind: "err", text: e instanceof Error ? e.message : "Failed to load settings" });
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

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      await Promise.all([
        apiFetch("/api/instructions", {
          method: "PUT",
          body: JSON.stringify({
            about_you: aboutYou,
            response_style: responseStyle,
            response_length: length,
            tone,
            language
          })
        }),
        apiFetch("/api/preferences", {
          method: "PATCH",
          body: JSON.stringify({ default_model_id: defaultModel || null })
        })
      ]);
      setMessage({ kind: "ok", text: "Custom instructions saved. They apply to your future conversations." });
    } catch (e) {
      setMessage({ kind: "err", text: e instanceof Error ? e.message : "Failed to save" });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="panel flex items-center justify-center gap-2 p-10 text-sm text-muted">
        <Spinner /> Loading personalization…
      </div>
    );
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <div className="panel p-6">
        <h2 className="text-base font-semibold">Custom instructions</h2>
        <p className="mt-1 text-sm text-muted">
          Applied automatically to your chats through the system prompt. Keep private info out — only
          what you want models to know.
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

        <div className="mt-5 space-y-5">
          <div>
            <label htmlFor="about" className="label">What should the AI know about you?</label>
            <textarea
              id="about"
              rows={6}
              maxLength={8000}
              className="field min-h-[140px] resize-y leading-relaxed"
              placeholder="I'm a backend engineer working mostly in TypeScript and Go. I prefer examples over theory…"
              value={aboutYou}
              onChange={(e) => setAboutYou(e.target.value)}
            />
            <p className="hint">{aboutYou.length}/8000 characters</p>
          </div>
          <div>
            <label htmlFor="style" className="label">How would you like the AI to respond?</label>
            <textarea
              id="style"
              rows={5}
              maxLength={8000}
              className="field min-h-[120px] resize-y leading-relaxed"
              placeholder="Be direct, show code first, explain trade-offs briefly afterward…"
              value={responseStyle}
              onChange={(e) => setResponseStyle(e.target.value)}
            />
            <p className="hint">{responseStyle.length}/8000 characters</p>
          </div>
        </div>
      </div>

      <div className="panel p-6">
        <h2 className="text-base font-semibold">Preferences</h2>
        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="length" className="label">Response length</label>
            <select id="length" className="field" value={length} onChange={(e) => setLength(e.target.value)}>
              {LENGTHS.map((l) => (
                <option key={l.value} value={l.value}>{l.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="tone" className="label">Tone</label>
            <select id="tone" className="field" value={tone} onChange={(e) => setTone(e.target.value)}>
              {TONES.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="language" className="label">Language</label>
            <input
              id="language"
              type="text"
              className="field"
              placeholder="auto or e.g. Spanish"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
            />
          </div>
        </div>
        <div className="mt-4">
          <label htmlFor="defaultModel" className="label">Default model</label>
          <select
            id="defaultModel"
            className="field sm:max-w-sm"
            value={defaultModel}
            onChange={(e) => setDefaultModel(e.target.value)}
          >
            <option value="">No default</option>
            {byProvider.map(([provider, list]) => (
              <optgroup key={provider} label={provider.charAt(0).toUpperCase() + provider.slice(1)}>
                {list.map((m) => (
                  <option key={m.id} value={m.id} disabled={!m.available}>
                    {m.name}
                    {m.available ? "" : " (not configured)"}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <p className="hint">Used for new chats. You can still switch models per conversation.</p>
        </div>
      </div>

      <div className="flex justify-end">
        <button type="submit" disabled={saving} className="btn-primary">
          {saving && <Spinner />}
          Save personalization
        </button>
      </div>
    </form>
  );
}
