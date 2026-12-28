"use client";

import { useEffect, useState } from "react";
import { LockKeyhole, X } from "lucide-react";
import { cn } from "@/lib/utils";

const MAX_CHARS = 75000;

export type AutoJbPreset = { name: string; text: string };

export function AutoJbModal({
  open,
  onClose,
  enabled,
  onToggleEnabled,
  instructions,
  presets,
  onSave
}: {
  open: boolean;
  onClose: () => void;
  enabled: boolean;
  onToggleEnabled: (next: boolean) => void;
  instructions: string;
  presets: AutoJbPreset[];
  onSave: (text: string, presets: AutoJbPreset[]) => void;
}) {
  const [draft, setDraft] = useState(instructions);
  const [localPresets, setLocalPresets] = useState<AutoJbPreset[]>(presets);
  const [activePreset, setActivePreset] = useState("Default");

  useEffect(() => {
    if (!open) return;
    setDraft(instructions);
    setLocalPresets(presets);
    setActivePreset("Default");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const savePreset = () => {
    const name = window.prompt("Preset name", `Preset ${localPresets.length + 1}`)?.trim();
    if (!name) return;
    const next = [...localPresets.filter((p) => p.name !== name), { name, text: draft }];
    setLocalPresets(next);
    setActivePreset(name);
  };

  const resetDefault = () => {
    setDraft("");
    setActivePreset("Default");
  };

  const save = () => {
    onSave(draft.slice(0, MAX_CHARS), localPresets);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Auto JB Instructions"
      className="fixed inset-0 z-[95] flex items-center justify-center bg-black/70 p-3 backdrop-blur-md animate-fade-in sm:p-6"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl overflow-hidden rounded-2xl border border-ink-700 bg-ink-900 shadow-[0_30px_90px_-20px_rgba(0,0,0,0.95)]">
        {/* Header */}
        <div className="flex items-start gap-3 px-5 py-4 sm:px-6">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
            <LockKeyhole className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-base font-semibold tracking-tight">Auto JB Instructions</h2>
            <p className="mt-0.5 text-xs text-muted">
              Live workspace instructions sent with every request. When enabled, these are added after the built-in workspace layer.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              onClick={() => onToggleEnabled(!enabled)}
              className={cn(
                "inline-flex items-center gap-2 rounded-lg border px-2 py-1 text-[11px] font-semibold transition",
                enabled
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                  : "border-ink-700 bg-ink-950/60 text-muted"
              )}
              title="Toggle Auto JB"
            >
              <span>{enabled ? "ON" : "OFF"}</span>
              <span
                className={cn(
                  "relative inline-flex h-4 w-7 items-center rounded-full transition",
                  enabled ? "bg-emerald-500" : "bg-ink-600"
                )}
              >
                <span
                  className={cn(
                    "t-squash absolute h-3 w-3 rounded-full bg-white shadow transition-transform",
                    enabled ? "translate-x-3.5" : "translate-x-0.5"
                  )}
                />
              </span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Auto JB Instructions"
              className="rounded-lg p-1.5 text-muted transition hover:bg-ink-800 hover:text-fg"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Presets + editor */}
        <div className="mx-5 mb-4 rounded-xl border border-ink-700/80 bg-ink-950/40 p-4 sm:mx-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted/70">Presets</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={savePreset}
                className="rounded-lg border border-ink-700 bg-ink-900/70 px-2.5 py-1 text-[11px] font-medium text-fg transition hover:border-emerald-500/40"
              >
                + Save as preset
              </button>
            </div>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {[{ name: "Default", text: "" }, ...localPresets].map((p) => (
              <button
                key={p.name}
                type="button"
                onClick={() => {
                  setDraft(p.text);
                  setActivePreset(p.name);
                }}
                className={cn(
                  "rounded-lg border px-2.5 py-1 text-[11px] font-medium transition",
                  activePreset === p.name
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                    : "border-ink-700 bg-ink-900/60 text-muted hover:text-fg"
                )}
              >
                {p.name}
              </button>
            ))}
          </div>

          <div className="mt-3 overflow-hidden rounded-xl border border-emerald-500/40 bg-ink-950/70 focus-within:border-emerald-400/70 focus-within:ring-2 focus-within:ring-emerald-500/15">
            <div className="flex">
              <div className="select-none border-r border-ink-800 px-2.5 py-3 text-right font-mono text-xs leading-6 text-muted/50">
                1
              </div>
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value.slice(0, MAX_CHARS))}
                spellCheck={false}
                placeholder="Enter your custom Auto JB system instructions…"
                className="max-h-[46vh] min-h-[220px] w-full resize-y bg-transparent px-3 py-3 font-mono text-[13px] leading-6 text-fg outline-none placeholder:text-muted/50"
              />
            </div>
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] text-muted">
            <span>Custom instructions active</span>
            <span className="font-mono">
              {draft.length.toLocaleString()} / {MAX_CHARS.toLocaleString()} chars
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink-700/60 px-5 py-3.5 sm:px-6">
          <button
            type="button"
            onClick={resetDefault}
            className="rounded-lg border border-ink-700 bg-ink-900/60 px-3 py-1.5 text-xs font-medium text-fg transition hover:border-ink-600"
          >
            Reset to Default
          </button>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="px-2 py-1.5 text-xs font-medium text-muted transition hover:text-fg">
              Close
            </button>
            <button
              type="button"
              onClick={save}
              className="rounded-lg bg-white px-4 py-2 text-xs font-semibold text-ink-950 transition hover:bg-white/90 active:scale-[0.98]"
            >
              Save Instructions
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
