"use client";

import { useEffect, useState } from "react";
import { Check, Monitor, Moon, RotateCcw, Sun } from "lucide-react";
import { apiFetch, applyTheme, markThemeTouched } from "@/lib/client-api";
import type { PreferencesRow } from "@/lib/types";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import {
  ACCENTS,
  BUTTON_FINISHES,
  CUSTOM_THEME_PRESETS,
  DEFAULT_UI_PREFS,
  FONTS,
  getUiPrefs,
  markUiPrefsTouched,
  saveUiPrefs,
  type AccentId,
  type ButtonFinish,
  type DockPlacement,
  type FontId,
  type UiPrefs
} from "@/lib/ui-prefs";

const THEMES = [
  { value: "dark", label: "Dark", description: "Near-black with accent glow.", icon: Moon },
  { value: "light", label: "Light", description: "Soft light surfaces with accent.", icon: Sun },
  { value: "system", label: "System", description: "Follow your device's setting.", icon: Monitor }
] as const;

type Theme = (typeof THEMES)[number]["value"];

export default function AppearancePage() {
  const [theme, setTheme] = useState<Theme>("dark");
  const [ui, setUi] = useState<UiPrefs>(() => getUiPrefs());
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // Load saved appearance in the background — never block the controls on the network.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const prefRes = await apiFetch<{ preferences: PreferencesRow }>("/api/preferences").catch(() => null);
        if (!cancelled && prefRes?.preferences?.theme) {
          const t = prefRes.preferences.theme as Theme;
          if (t === "dark" || t === "light" || t === "system") {
            setTheme(t);
            applyTheme(t);
          }
        }
      } catch {
        // keep local theme
      }
      try {
        const obRes = await apiFetch<{
          settings: {
            button_finish: ButtonFinish;
            dock_placement: DockPlacement;
            accent: AccentId;
            font: FontId;
            sounds_enabled: boolean;
            sound_volume: number;
            custom_theme?: boolean;
            custom_accent?: string;
            custom_bg?: string;
            custom_surface?: string;
            custom_text?: string;
          };
        }>("/api/obliterated").catch(() => null);
        const s = obRes?.settings;
        if (!cancelled && s) {
          const next: UiPrefs = {
            buttonFinish: s.button_finish,
            dockPlacement: s.dock_placement,
            accent: s.accent,
            font: s.font,
            soundsEnabled: s.sounds_enabled,
            soundVolume: s.sound_volume,
            customTheme: Boolean(s.custom_theme),
            customAccent: s.custom_accent || "#8b5cf6",
            customBg: s.custom_bg || "#07060b",
            customSurface: s.custom_surface || "#0f0e17",
            customText: s.custom_text || "#eceae5"
          };
          setUi(next);
          saveUiPrefs(next);
        }
      } catch {
        // keep local prefs
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const chooseTheme = async (next: Theme) => {
    markThemeTouched();
    setTheme(next);
    applyTheme(next); // instant, even before the server answers
    setMessage(null);
    try {
      await apiFetch("/api/preferences", {
        method: "PATCH",
        body: JSON.stringify({ theme: next })
      });
      setMessage({ kind: "ok", text: "Saved." });
    } catch (e) {
      setMessage({
        kind: "err",
        text: `Applied locally, but saving failed: ${e instanceof Error ? e.message : "unknown error"}`
      });
    }
  };

  const updateUi = async (patch: Partial<UiPrefs>) => {
    const next = { ...ui, ...patch };
    markUiPrefsTouched();
    setUi(next);
    saveUiPrefs(next); // instant feedback across the whole app
    setMessage(null);
    try {
      await apiFetch("/api/obliterated", {
        method: "PATCH",
        body: JSON.stringify({
          button_finish: next.buttonFinish,
          dock_placement: next.dockPlacement,
          accent: next.accent,
          font: next.font,
          sounds_enabled: next.soundsEnabled,
          custom_theme: next.customTheme,
          custom_accent: next.customAccent,
          custom_bg: next.customBg,
          custom_surface: next.customSurface,
          custom_text: next.customText
        })
      });
      setMessage({ kind: "ok", text: "Saved." });
    } catch (e) {
      setMessage({
        kind: "err",
        text: `Applied locally, but saving failed: ${e instanceof Error ? e.message : "unknown error"}`
      });
    }
  };

  const resetAll = async () => {
    markThemeTouched();
    markUiPrefsTouched();
    setTheme("dark");
    applyTheme("dark");
    const next = { ...DEFAULT_UI_PREFS };
    setUi(next);
    saveUiPrefs(next);
    setMessage(null);
    try {
      await Promise.all([
        apiFetch("/api/preferences", { method: "PATCH", body: JSON.stringify({ theme: "dark" }) }),
        apiFetch("/api/obliterated", {
          method: "PATCH",
          body: JSON.stringify({
            button_finish: next.buttonFinish,
            dock_placement: next.dockPlacement,
            accent: next.accent,
            font: next.font,
            sounds_enabled: next.soundsEnabled,
            custom_theme: next.customTheme,
            custom_accent: next.customAccent,
            custom_bg: next.customBg,
            custom_surface: next.customSurface,
            custom_text: next.customText
          })
        })
      ]);
      setMessage({ kind: "ok", text: "Reset to defaults." });
    } catch (e) {
      setMessage({
        kind: "err",
        text: `Reset locally, but saving failed: ${e instanceof Error ? e.message : "unknown error"}`
      });
    }
  };

  return (
    <div className="space-y-5">
      <div className="panel flex flex-wrap items-center justify-between gap-3 p-5">
        <div>
          <h2 className="text-base font-semibold">Appearance</h2>
          <p className="mt-1 text-sm text-muted">
            Changes apply instantly as you click — sign-in needed only to sync across devices.
          </p>
          {message && (
            <p
              className={cn(
                "mt-3 text-xs font-medium",
                message.kind === "ok" ? "text-emerald-300" : "text-amber-300"
              )}
            >
              {message.text}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          {loading && <Spinner />}
          <button type="button" onClick={() => void resetAll()} className="btn-secondary px-3 py-2 text-xs">
            <RotateCcw className="h-3.5 w-3.5" /> Reset defaults
          </button>
        </div>
      </div>

      <div className="panel p-6">
        <h2 className="text-base font-semibold">Theme</h2>
        <p className="mt-1 text-sm text-muted">Dark, light, or match your system.</p>

        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          {THEMES.map((t) => (
            <button
              key={t.value}
              type="button"
              onClick={() => void chooseTheme(t.value)}
              aria-pressed={theme === t.value}
              className={cn(
                "panel panel-hover flex flex-col items-start gap-2 p-4 text-left",
                theme === t.value && "border-violet-500/60 bg-violet-500/10"
              )}
            >
              <span className="flex w-full items-center justify-between">
                <t.icon className={cn("h-5 w-5", theme === t.value ? "text-violet-300" : "text-muted")} />
                {theme === t.value && <Check className="h-4 w-4 text-violet-300" />}
              </span>
              <span className="text-sm font-medium">{t.label}</span>
              <span className="text-xs text-muted">{t.description}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="panel p-6">
        <h2 className="text-base font-semibold">Accent &amp; font</h2>
        <p className="mt-1 text-sm text-muted">Recolour the interface and pick the typeface — applied instantly across the app.</p>

        <p className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wider text-muted">Accent colour</p>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {ACCENTS.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => void updateUi({ accent: a.id })}
              aria-pressed={ui.accent === a.id}
              className={cn(
                "flex flex-col items-center gap-1.5 rounded-xl border p-2.5 text-[11px] font-medium transition",
                ui.accent === a.id
                  ? "border-violet-500/70 bg-violet-500/10 text-fg"
                  : "border-ink-700 bg-ink-850 text-muted hover:text-fg"
              )}
            >
              <span className="h-6 w-6 rounded-full border border-white/20" style={{ backgroundColor: a.swatch }} />
              {a.label}
            </button>
          ))}
        </div>

        <p className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wider text-muted">Font</p>
        <div className="grid gap-2 sm:grid-cols-3">
          {FONTS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => void updateUi({ font: f.id })}
              aria-pressed={ui.font === f.id}
              className={cn(
                "rounded-xl border p-3 text-left transition",
                ui.font === f.id
                  ? "border-violet-500/70 bg-violet-500/10"
                  : "border-ink-700 bg-ink-850 hover:border-violet-500/30"
              )}
            >
              <span
                className={cn(
                  "flex items-center justify-between text-sm font-semibold",
                  f.id === "grotesk" && "font-display",
                  f.id === "mono" && "font-mono"
                )}
              >
                {f.label}
                {ui.font === f.id && <Check className="h-3.5 w-3.5 text-violet-300" />}
              </span>
              <span className="mt-0.5 block text-[11px] text-muted">{f.sample}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="panel p-6">
        <h2 className="text-base font-semibold">Full theme editor</h2>
        <p className="mt-1 text-sm text-muted">
          Change the whole look — accent, page background, panels/surfaces and text colour. Every button,
          card, border, input, sidebar and bubble is generated from those four colours, in dark or light.
        </p>

        <div className="mt-5 flex items-center justify-between rounded-xl border border-ink-700 bg-ink-950/50 px-3.5 py-3">
          <div>
            <p className="text-sm font-medium">Use custom colours</p>
            <p className="text-xs text-muted">
              Off = the preset accent palettes above. On = your own accent + background.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={ui.customTheme}
            aria-label="Use custom theme colours"
            onClick={() => void updateUi({ customTheme: !ui.customTheme })}
            className={cn(
              "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition",
              ui.customTheme ? "bg-emerald-500" : "bg-ink-600"
            )}
          >
            <span
              className={cn(
                "t-squash absolute h-[18px] w-[18px] rounded-full bg-white shadow transition-transform",
                ui.customTheme ? "translate-x-5" : "translate-x-1"
              )}
            />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">Ready-made full themes</p>
            <div className="flex flex-wrap gap-2">
              {CUSTOM_THEME_PRESETS.map((t) => {
                const active =
                  ui.customTheme &&
                  ui.customAccent === t.accent &&
                  ui.customBg === t.bg &&
                  ui.customSurface === t.surface &&
                  ui.customText === t.text;
                return (
                  <button
                    key={t.label}
                    type="button"
                    onClick={() => {
                      void updateUi({
                        customTheme: true,
                        customAccent: t.accent,
                        customBg: t.bg,
                        customSurface: t.surface,
                        customText: t.text
                      });
                      if (t.light) void chooseTheme("light");
                      else if (theme === "light") void chooseTheme("dark");
                    }}
                    className={cn(
                      "flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition",
                      active
                        ? "border-violet-500/70 bg-violet-500/10 text-fg"
                        : "border-ink-700 bg-ink-850 text-muted hover:text-fg"
                    )}
                  >
                    <span
                      className="flex h-6 w-6 items-center justify-center rounded-full border border-white/15"
                      style={{ backgroundColor: t.bg }}
                    >
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: t.accent }} />
                    </span>
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className={cn("grid gap-3 sm:grid-cols-2", !ui.customTheme && "pointer-events-none opacity-50")}>
            <label className="flex items-center justify-between gap-3 rounded-xl border border-ink-700 bg-ink-850 px-3.5 py-3">
              <span>
                <span className="block text-sm font-medium">Accent colour</span>
                <span className="block text-xs text-muted">Buttons, links, highlights</span>
              </span>
              <span className="flex items-center gap-2">
                <input
                  type="color"
                  value={ui.customAccent}
                  onChange={(e) => void updateUi({ customAccent: e.target.value })}
                  className="h-9 w-12 cursor-pointer rounded-lg border border-ink-600 bg-transparent p-0.5"
                  aria-label="Accent colour"
                />
                <span className="w-[68px] font-mono text-[11px] text-muted">{ui.customAccent}</span>
              </span>
            </label>
            <label className="flex items-center justify-between gap-3 rounded-xl border border-ink-700 bg-ink-850 px-3.5 py-3">
              <span>
                <span className="block text-sm font-medium">Page background</span>
                <span className="block text-xs text-muted">The base colour behind everything</span>
              </span>
              <span className="flex items-center gap-2">
                <input
                  type="color"
                  value={ui.customBg}
                  onChange={(e) => void updateUi({ customBg: e.target.value })}
                  className="h-9 w-12 cursor-pointer rounded-lg border border-ink-600 bg-transparent p-0.5"
                  aria-label="Background colour"
                />
                <span className="w-[68px] font-mono text-[11px] text-muted">{ui.customBg}</span>
              </span>
            </label>
            <label className="flex items-center justify-between gap-3 rounded-xl border border-ink-700 bg-ink-850 px-3.5 py-3">
              <span>
                <span className="block text-sm font-medium">Panels &amp; surfaces</span>
                <span className="block text-xs text-muted">Cards, sidebar, inputs, chat bubbles</span>
              </span>
              <span className="flex items-center gap-2">
                <input
                  type="color"
                  value={ui.customSurface}
                  onChange={(e) => void updateUi({ customSurface: e.target.value })}
                  className="h-9 w-12 cursor-pointer rounded-lg border border-ink-600 bg-transparent p-0.5"
                  aria-label="Surface colour"
                />
                <span className="w-[68px] font-mono text-[11px] text-muted">{ui.customSurface}</span>
              </span>
            </label>
            <label className="flex items-center justify-between gap-3 rounded-xl border border-ink-700 bg-ink-850 px-3.5 py-3">
              <span>
                <span className="block text-sm font-medium">Text colour</span>
                <span className="block text-xs text-muted">Headings, body, code and borders derive from it</span>
              </span>
              <span className="flex items-center gap-2">
                <input
                  type="color"
                  value={ui.customText}
                  onChange={(e) => void updateUi({ customText: e.target.value })}
                  className="h-9 w-12 cursor-pointer rounded-lg border border-ink-600 bg-transparent p-0.5"
                  aria-label="Text colour"
                />
                <span className="w-[68px] font-mono text-[11px] text-muted">{ui.customText}</span>
              </span>
            </label>
          </div>
        </div>
      </div>

      <div className="panel p-6">
        <h2 className="text-base font-semibold">Layout &amp; controls</h2>
        <p className="mt-1 text-sm text-muted">Button finish and composer dock placement.</p>

        <p className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wider text-muted">Button finish</p>
        <div className="flex flex-wrap gap-2">
          {BUTTON_FINISHES.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => void updateUi({ buttonFinish: b.id })}
              aria-pressed={ui.buttonFinish === b.id}
              className={cn(
                "rounded-xl border px-3 py-2 text-xs font-medium transition",
                ui.buttonFinish === b.id
                  ? "border-violet-500/70 bg-violet-500/10 text-fg"
                  : "border-ink-700 bg-ink-850 text-muted hover:text-fg"
              )}
            >
              {b.label}
            </button>
          ))}
        </div>

        <p className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wider text-muted">Composer dock</p>
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: "split", label: "Split Dock" },
              { id: "tray", label: "Bottom Tray" }
            ] as const
          ).map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => void updateUi({ dockPlacement: d.id })}
              aria-pressed={ui.dockPlacement === d.id}
              className={cn(
                "rounded-xl border px-3 py-2 text-xs font-medium transition",
                ui.dockPlacement === d.id
                  ? "border-violet-500/70 bg-violet-500/10 text-fg"
                  : "border-ink-700 bg-ink-850 text-muted hover:text-fg"
              )}
            >
              {d.label}
            </button>
          ))}
        </div>

        <div className="mt-5 flex items-center justify-between rounded-xl border border-ink-700 bg-ink-950/50 px-3.5 py-3">
          <div>
            <p className="text-sm font-medium">UI sounds</p>
            <p className="text-xs text-muted">Soft blips on send, done and errors.</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={ui.soundsEnabled}
            aria-label="UI sounds"
            onClick={() => void updateUi({ soundsEnabled: !ui.soundsEnabled })}
            className={cn(
              "relative inline-flex h-6 w-11 items-center rounded-full transition",
              ui.soundsEnabled ? "bg-emerald-500" : "bg-ink-600"
            )}
          >
            <span
              className={cn(
                "t-squash absolute h-[18px] w-[18px] rounded-full bg-white shadow transition-transform",
                ui.soundsEnabled ? "translate-x-5" : "translate-x-1"
              )}
            />
          </button>
        </div>
      </div>

      {/* Live preview of current appearance */}
      <div className="panel p-6">
        <h2 className="text-base font-semibold">Preview</h2>
        <p className="mt-1 text-sm text-muted">A quick sample using your current accent, finish and font.</p>
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-ink-700 bg-ink-900/60 p-4">
          <span className="badge-dot flex h-9 w-9 items-center justify-center rounded-xl bg-violet-600 text-sm font-bold text-white">
            N
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold">Nexus AI</p>
            <p className="text-xs text-muted">Sample text in your chosen typeface.</p>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <button type="button" className="btn-primary px-3 py-1.5 text-xs">
              Primary
            </button>
            <button type="button" className="btn-secondary px-3 py-1.5 text-xs">
              Secondary
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
