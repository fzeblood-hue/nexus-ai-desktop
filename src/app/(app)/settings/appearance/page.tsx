"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Check,
  Copy,
  Droplets,
  Monitor,
  Moon,
  Palette,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Sun,
  Trash2
} from "lucide-react";
import { apiFetch, applyTheme, markThemeTouched } from "@/lib/client-api";
import type { PreferencesRow } from "@/lib/types";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import {
  ACCENTS,
  BUILTIN_THEMES,
  BUTTON_FINISHES,
  DENSITIES,
  DEFAULT_UI_PREFS,
  FONTS,
  NEXUS_DARK_TOKENS,
  NEXUS_LIGHT_TOKENS,
  THEME_TOKEN_FIELDS,
  findTheme,
  getUiPrefs,
  markUiPrefsTouched,
  sanitizeThemeTokens,
  saveUiPrefs,
  withThemePreset,
  type AccentId,
  type ButtonFinish,
  type Density,
  type FontId,
  type ThemePreset,
  type ThemeTokens,
  type UiPrefs
} from "@/lib/ui-prefs";

const THEMES = [
  { value: "dark", label: "Dark", description: "Near-black with accent glow.", icon: Moon },
  { value: "light", label: "Light", description: "Soft light surfaces with accent.", icon: Sun },
  { value: "system", label: "System", description: "Follow your device's setting.", icon: Monitor }
] as const;

type Theme = (typeof THEMES)[number]["value"];

type SaveState = "idle" | "saving" | "saved" | "error";

function Swatches({ tokens }: { tokens: ThemeTokens }) {
  return (
    <span className="flex items-center gap-0.5" aria-hidden>
      {[tokens.background, tokens.sidebar, tokens.panel, tokens.primary, tokens.secondary, tokens.text].map((c, i) => (
        <span
          key={i}
          className="h-3.5 w-3.5 rounded-full border border-white/10"
          style={{ backgroundColor: c }}
        />
      ))}
    </span>
  );
}

function ColorField({
  label,
  hint,
  value,
  onChange
}: {
  label: string;
  hint: string;
  value: string;
  onChange: (hex: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <label className="flex items-center justify-between gap-3 rounded-xl border border-ink-700/70 bg-ink-950/40 px-3 py-2.5">
      <span className="min-w-0">
        <span className="block text-[13px] font-medium text-fg">{label}</span>
        <span className="block text-[11px] text-muted">{hint}</span>
      </span>
      <span className="flex shrink-0 items-center gap-2">
        <input
          type="text"
          value={draft}
          onChange={(e) => {
            const next = e.target.value.startsWith("#") ? e.target.value : `#${e.target.value}`;
            setDraft(next);
            if (/^#[0-9a-fA-F]{6}$/.test(next)) onChange(next.toLowerCase());
          }}
          onBlur={() => setDraft(value)}
          aria-label={`${label} hex value`}
          className="w-[84px] rounded-lg border border-ink-700 bg-ink-900 px-2 py-1 font-mono text-[11px] text-fg outline-none focus:border-violet-500/60"
        />
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value.toLowerCase())}
          aria-label={`${label} colour picker`}
          className="h-8 w-9 cursor-pointer rounded-lg border border-ink-700 bg-transparent p-0.5"
        />
      </span>
    </label>
  );
}

function Slider({
  label,
  hint,
  value,
  min,
  max,
  step = 1,
  suffix,
  onChange
}: {
  label: string;
  hint: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix: string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="block rounded-xl border border-ink-700/70 bg-ink-950/40 px-3 py-2.5">
      <span className="flex items-center justify-between gap-3">
        <span>
          <span className="block text-[13px] font-medium text-fg">{label}</span>
          <span className="block text-[11px] text-muted">{hint}</span>
        </span>
        <span className="rounded-md bg-ink-800 px-2 py-0.5 font-mono text-[11px] text-fg">
          {step < 1 ? value.toFixed(2) : Math.round(value)}
          {suffix}
        </span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-2.5 w-full accent-violet-500"
        aria-label={label}
      />
    </label>
  );
}

export default function AppearancePage() {
  const [theme, setTheme] = useState<Theme>("dark");
  const [ui, setUi] = useState<UiPrefs>(DEFAULT_UI_PREFS);
  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [themeName, setThemeName] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [mode, setMode] = useState<"dark" | "light">("dark");
  const saveTimer = useRef<number | null>(null);
  const latestUi = useRef<UiPrefs>(DEFAULT_UI_PREFS);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let loaded: UiPrefs = getUiPrefs();
      try {
        const prefRes = await apiFetch<{ preferences: PreferencesRow }>("/api/preferences").catch(() => null);
        if (!cancelled && prefRes?.preferences?.theme) {
          const t = prefRes.preferences.theme as Theme;
          setTheme(t);
          applyTheme(t);
        }
      } catch {
        // keep local theme
      }
      try {
        const obRes = await apiFetch<{ settings: Record<string, unknown> }>("/api/obliterated").catch(() => null);
        const s = obRes?.settings;
        if (s && !cancelled) {
          const rawTokens = s.theme_tokens;
          const savedThemes = Array.isArray(s.saved_themes) ? (s.saved_themes as ThemePreset[]) : [];
          loaded = {
            ...loaded,
            buttonFinish: (s.button_finish as ButtonFinish) ?? loaded.buttonFinish,
            dockPlacement: s.dock_placement === "tray" ? "tray" : "split",
            accent: (s.accent as AccentId) ?? loaded.accent,
            font: (s.font as FontId) ?? loaded.font,
            soundsEnabled: typeof s.sounds_enabled === "boolean" ? s.sounds_enabled : loaded.soundsEnabled,
            soundVolume: typeof s.sound_volume === "number" ? s.sound_volume : loaded.soundVolume,
            customTheme: Boolean(s.custom_theme),
            themeTokens: sanitizeThemeTokens(
              rawTokens && typeof rawTokens === "object" ? rawTokens : loaded.themeTokens
            ),
            savedThemes,
            activeThemeId: null
          };
          if (loaded.customTheme && !rawTokens) {
            const fromLegacy = { ...loaded.themeTokens, primary: String(s.custom_accent || loaded.themeTokens.primary), background: String(s.custom_bg || loaded.themeTokens.background), panel: String(s.custom_surface || loaded.themeTokens.panel), text: String(s.custom_text || loaded.themeTokens.text) };
            loaded = { ...loaded, themeTokens: sanitizeThemeTokens(fromLegacy), customAccent: fromLegacy.primary, customBg: fromLegacy.background, customSurface: fromLegacy.panel, customText: fromLegacy.text };
          }
        }
      } catch {
        // local prefs are enough
      }
      if (!cancelled) {
        latestUi.current = loaded;
        saveUiPrefs(loaded);
        setUi(loaded);
        setMode(loaded.customTheme && isLight(loaded.themeTokens.background) ? "light" : "dark");
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    };
  }, []);

  const pushServer = useCallback(async (next: UiPrefs) => {
    setSaveState("saving");
    try {
      const res = await apiFetch<{ settings: Record<string, unknown> }>("/api/obliterated", {
        method: "PATCH",
        body: JSON.stringify({
          button_finish: next.buttonFinish,
          dock_placement: next.dockPlacement,
          accent: next.accent,
          font: next.font,
          sounds_enabled: next.soundsEnabled,
          sound_volume: next.soundVolume,
          custom_theme: next.customTheme,
          custom_accent: next.themeTokens.primary,
          custom_bg: next.themeTokens.background,
          custom_surface: next.themeTokens.panel,
          custom_text: next.themeTokens.text,
          theme_tokens: next.themeTokens,
          saved_themes: next.savedThemes
        })
      });
      if (!res) throw new Error("save failed");
      setSaveState("saved");
    } catch {
      setSaveState("error");
    }
  }, []);

  const updateUi = useCallback(
    (patch: Partial<UiPrefs>, opts?: { immediate?: boolean }) => {
      markUiPrefsTouched();
      const prev = latestUi.current;
      const next: UiPrefs = { ...prev, ...patch };
      next.customAccent = next.themeTokens.primary;
      next.customBg = next.themeTokens.background;
      next.customSurface = next.themeTokens.panel;
      next.customText = next.themeTokens.text;
      latestUi.current = next;
      saveUiPrefs(next);
      setUi(next);
      if (opts?.immediate) {
        if (saveTimer.current) window.clearTimeout(saveTimer.current);
        void pushServer(next);
        return;
      }
      setSaveState("saving");
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => {
        saveTimer.current = null;
        void pushServer(latestUi.current);
      }, 450);
    },
    [pushServer]
  );

  const patchTokens = useCallback(
    (patch: Partial<ThemeTokens>, opts?: { immediate?: boolean }) => {
      const prev = latestUi.current;
      const tokens: ThemeTokens = { ...prev.themeTokens, ...patch };
      updateUi({ themeTokens: tokens, customTheme: true, activeThemeId: null }, opts);
      if (patch.background) setMode(isLight(patch.background) ? "light" : "dark");
    },
    [updateUi]
  );

  const chooseTheme = async (next: Theme) => {
    markThemeTouched();
    markUiPrefsTouched();
    setTheme(next);
    applyTheme(next);
    // Picking Dark / Light / System leaves any custom palette and restores the
    // standard Nexus palette for that mode so the choice is actually visible.
    const base = next === "light" ? NEXUS_LIGHT_TOKENS : next === "dark" ? NEXUS_DARK_TOKENS : null;
    if (base) {
      const prev = latestUi.current;
      const updated: UiPrefs = { ...prev, customTheme: false, themeTokens: { ...base }, activeThemeId: null };
      latestUi.current = updated;
      saveUiPrefs(updated);
      setUi(updated);
      setMode(next === "light" ? "light" : "dark");
      void pushServer(updated);
    } else {
      const prev = latestUi.current;
      const updated: UiPrefs = { ...prev, customTheme: false, activeThemeId: null };
      latestUi.current = updated;
      saveUiPrefs(updated);
      setUi(updated);
      void pushServer(updated);
    }
    try {
      await apiFetch("/api/preferences", {
        method: "PATCH",
        body: JSON.stringify({ theme: next })
      });
    } catch {
      // local theme still applied
    }
  };

  const applyPreset = (preset: ThemePreset) => {
    markThemeTouched();
    const next = withThemePreset(latestUi.current, preset);
    latestUi.current = next;
    saveUiPrefs(next);
    setUi(next);
    setMode(preset.mode);
    setSaveState("saving");
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      saveTimer.current = null;
      void pushServer(latestUi.current);
    }, 300);
  };

  const resetAll = () => {
    markThemeTouched();
    const next: UiPrefs = {
      ...latestUi.current,
      customTheme: false,
      themeTokens: { ...NEXUS_DARK_TOKENS },
      activeThemeId: "nexus-purple"
    };
    latestUi.current = next;
    saveUiPrefs(next);
    setUi(next);
    setMode("dark");
    setTheme("dark");
    applyTheme("dark");
    void pushServer(next);
    void apiFetch("/api/preferences", { method: "PATCH", body: JSON.stringify({ theme: "dark" }) }).catch(() => {});
  };

  const saveAsTheme = () => {
    const name = themeName.trim().slice(0, 48) || `Custom theme ${ui.savedThemes.length + 1}`;
    const id = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const preset: ThemePreset = {
      id,
      name,
      mode: isLight(ui.themeTokens.background) ? "light" : "dark",
      tokens: { ...ui.themeTokens }
    };
    updateUi({ savedThemes: [...ui.savedThemes, preset], activeThemeId: id }, { immediate: true });
    setThemeName("");
  };

  const duplicateTheme = (preset: ThemePreset) => {
    const id = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const copy: ThemePreset = {
      id,
      name: `${preset.name} copy`.slice(0, 48),
      mode: preset.mode,
      tokens: { ...preset.tokens }
    };
    updateUi({ savedThemes: [...ui.savedThemes, copy] }, { immediate: true });
  };

  const renameTheme = (preset: ThemePreset) => {
    const name = renameDraft.trim().slice(0, 48);
    if (!name) return;
    updateUi(
      { savedThemes: ui.savedThemes.map((t) => (t.id === preset.id ? { ...t, name } : t)) },
      { immediate: true }
    );
    setRenamingId(null);
  };

  const deleteTheme = (preset: ThemePreset) => {
    const nextSaved = ui.savedThemes.filter((t) => t.id !== preset.id);
    const wasActive = ui.activeThemeId === preset.id;
    updateUi(
      {
        savedThemes: nextSaved,
        ...(wasActive
          ? withThemePreset({ ...ui, savedThemes: nextSaved }, BUILTIN_THEMES[0])
          : {})
      },
      { immediate: true }
    );
  };

  const updateFromCurrent = (patch: Partial<UiPrefs>) => updateUi(patch, { immediate: true });
  const activeTheme = useMemo(() => findTheme(ui, ui.activeThemeId), [ui]);
  const grouped = useMemo(() => {
    const groups: Record<string, typeof THEME_TOKEN_FIELDS> = { Accent: [], Surfaces: [], Text: [], States: [] };
    for (const f of THEME_TOKEN_FIELDS) groups[f.group].push(f);
    return groups;
  }, []);

  if (loading) {
    return (
      <div className="flex h-40 items-center justify-center">
        <Spinner className="h-5 w-5 text-muted" />
      </div>
    );
  }

  const savedAndBuiltins = [...BUILTIN_THEMES, ...ui.savedThemes];
  const isDirtyCustom = ui.activeThemeId === null;

  return (
    <div className="space-y-5">
      {/* Theme mode */}
      <section className="rounded-2xl border border-ink-700/70 bg-ink-900/50 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">Theme</h2>
            <p className="mt-0.5 text-xs text-muted">
              Dark, light or follow your device. Changes apply instantly across every page and conversation.
            </p>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-muted">
            {saveState === "saving" && <><Spinner className="h-3 w-3" /> Saving…</>}
            {saveState === "saved" && <><Check className="h-3 w-3 text-emerald-400" /> Saved</>}
            {saveState === "error" && <span className="text-red-300">Save failed — changes kept locally</span>}
          </div>
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          {THEMES.map((t) => (
            <button
              key={t.value}
              type="button"
              onClick={() => void chooseTheme(t.value)}
              aria-pressed={theme === t.value}
              className={cn(
                "flex items-start gap-3 rounded-xl border p-3 text-left transition",
                theme === t.value
                  ? "border-violet-500/60 bg-violet-500/10"
                  : "border-ink-700 bg-ink-850/60 hover:border-ink-600 hover:bg-ink-800/60"
              )}
            >
              <t.icon className={cn("mt-0.5 h-4 w-4", theme === t.value ? "text-violet-300" : "text-muted")} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between text-sm font-medium text-fg">
                  {t.label}
                  {theme === t.value && <Check className="h-3.5 w-3.5 text-violet-300" />}
                </span>
                <span className="mt-0.5 block text-[11px] leading-relaxed text-muted">{t.description}</span>
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Theme gallery */}
      <section className="rounded-2xl border border-ink-700/70 bg-ink-900/50 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">Theme gallery</h2>
            <p className="mt-0.5 text-xs text-muted">
              Pick a complete theme or save your own. {activeTheme ? `Active: ${activeTheme.name}.` : isDirtyCustom && ui.customTheme ? "Editing an unsaved theme." : "Standard palette."}
            </p>
          </div>
          <button type="button" onClick={resetAll} className="btn-secondary px-3 py-1.5 text-xs">
            <RotateCcw className="h-3.5 w-3.5" /> Reset to default
          </button>
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {savedAndBuiltins.map((p) => {
            const active = ui.activeThemeId === p.id && ui.customTheme;
            const isSaved = !p.builtin;
            return (
              <div
                key={p.id}
                className={cn(
                  "group rounded-xl border p-3 transition",
                  active ? "border-violet-500/70 bg-violet-500/10" : "border-ink-700 bg-ink-850/50 hover:border-ink-600"
                )}
              >
                <button type="button" onClick={() => applyPreset(p)} className="flex w-full items-center gap-2.5 text-left" aria-pressed={active}>
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10" style={{ background: `linear-gradient(135deg, ${p.tokens.primary}, ${p.tokens.secondary})` }}>
                    <Palette className="h-4 w-4 text-white/90" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-fg">{p.name}</span>
                    <span className="mt-0.5 flex items-center gap-2 text-[10.5px] uppercase tracking-wider text-muted">
                      {p.mode}
                      <Swatches tokens={p.tokens} />
                    </span>
                  </span>
                  {active && <Check className="h-4 w-4 shrink-0 text-violet-300" />}
                </button>
                {isSaved && (
                  <div className="mt-2 flex items-center gap-1 border-t border-ink-700/60 pt-2">
                    {renamingId === p.id ? (
                      <>
                        <input
                          autoFocus
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") renameTheme(p);
                            if (e.key === "Escape") setRenamingId(null);
                          }}
                          className="min-w-0 flex-1 rounded-md border border-ink-600 bg-ink-950 px-2 py-1 text-[11px] text-fg outline-none"
                          aria-label="Theme name"
                        />
                        <button type="button" onClick={() => renameTheme(p)} className="rounded-md p-1.5 text-emerald-300 hover:bg-ink-800" aria-label="Save name">
                          <Check className="h-3.5 w-3.5" />
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingId(p.id);
                            setRenameDraft(p.name);
                          }}
                          className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-muted transition hover:bg-ink-800 hover:text-fg"
                        >
                          <Pencil className="h-3 w-3" /> Rename
                        </button>
                        <button
                          type="button"
                          onClick={() => duplicateTheme(p)}
                          className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-muted transition hover:bg-ink-800 hover:text-fg"
                        >
                          <Copy className="h-3 w-3" /> Duplicate
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteTheme(p)}
                          className="ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-muted transition hover:bg-red-500/10 hover:text-red-300"
                        >
                          <Trash2 className="h-3 w-3" /> Delete
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="mt-4 flex flex-col gap-2 rounded-xl border border-dashed border-ink-700 p-3 sm:flex-row sm:items-center">
          <input
            value={themeName}
            onChange={(e) => setThemeName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") saveAsTheme();
            }}
            placeholder="Name your current colours, e.g. Midnight Orchid"
            className="field min-w-0 flex-1"
            aria-label="New theme name"
          />
          <button type="button" onClick={saveAsTheme} className="btn-primary px-3.5 py-2 text-xs">
            <Save className="h-3.5 w-3.5" /> Save current as theme
          </button>
        </div>
      </section>

      {/* Live color editor */}
      <section className="rounded-2xl border border-ink-700/70 bg-ink-900/50 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Droplets className="h-4 w-4 text-violet-300" /> Live theme editor
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              Every colour is a live token — changes update the whole interface instantly and save automatically.
            </p>
          </div>
          <span className={cn("rounded-full border px-2.5 py-1 text-[11px]", ui.customTheme ? "border-violet-500/50 bg-violet-500/10 text-violet-200" : "border-ink-700 text-muted")}>
            {ui.customTheme ? "Custom colours active" : "Using standard palette"}
          </span>
        </div>

        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          {(["Accent", "Surfaces", "Text", "States"] as const).map((group) => (
            <div key={group} className="space-y-2 rounded-2xl border border-ink-700/60 bg-ink-900/40 p-3">
              <p className="px-1 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted/80">{group}</p>
              {grouped[group].map((f) => (
                <ColorField
                  key={f.key}
                  label={f.label}
                  hint={f.hint}
                  value={ui.themeTokens[f.key] as string}
                  onChange={(hex) => patchTokens({ [f.key]: hex } as Partial<ThemeTokens>)}
                />
              ))}
            </div>
          ))}
        </div>

        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          <Slider
            label="Surface transparency"
            hint="Lower values let the background show through panels"
            value={ui.themeTokens.transparency}
            min={0.2}
            max={1}
            step={0.05}
            suffix=""
            onChange={(v) => patchTokens({ transparency: v })}
          />
          <Slider
            label="Glass blur"
            hint="Backdrop blur for glass surfaces, panels and chrome"
            value={ui.themeTokens.blur}
            min={0}
            max={40}
            suffix="px"
            onChange={(v) => patchTokens({ blur: v, glass: v > 0 ? true : ui.themeTokens.glass })}
          />
          <Slider
            label="Corner radius"
            hint="Roundedness of cards, inputs and buttons"
            value={ui.themeTokens.radius}
            min={0}
            max={24}
            suffix="px"
            onChange={(v) => patchTokens({ radius: v })}
          />
          <div className="rounded-xl border border-ink-700/70 bg-ink-950/40 px-3 py-2.5">
            <p className="text-[13px] font-medium text-fg">Interface density</p>
            <p className="mb-2 text-[11px] text-muted">Scales spacing and type across the whole app</p>
            <div className="flex flex-wrap gap-1.5">
              {DENSITIES.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => patchTokens({ density: d.id as Density }, { immediate: true })}
                  title={d.hint}
                  aria-pressed={ui.themeTokens.density === d.id}
                  className={cn(
                    "rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition",
                    ui.themeTokens.density === d.id
                      ? "border-violet-500/60 bg-violet-500/15 text-violet-100"
                      : "border-ink-700 bg-ink-900 text-muted hover:text-fg"
                  )}
                >
                  {d.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => patchTokens({ glass: !ui.themeTokens.glass }, { immediate: true })}
              aria-pressed={ui.themeTokens.glass}
              className={cn(
                "mt-3 flex w-full items-center justify-between rounded-lg border px-2.5 py-2 text-[12px] transition",
                ui.themeTokens.glass
                  ? "border-violet-500/50 bg-violet-500/10 text-violet-100"
                  : "border-ink-700 bg-ink-900 text-muted hover:text-fg"
              )}
            >
              <span className="flex items-center gap-2"><Sparkles className="h-3.5 w-3.5" /> Glass effects</span>
              <span className="text-[11px]">{ui.themeTokens.glass ? "On" : "Off"}</span>
            </button>
          </div>
        </div>

        {/* Live preview strip */}
        <div className="mt-4 overflow-hidden rounded-2xl border" style={{ borderColor: "var(--line)", background: "var(--chat-bg)" }}>
          <div className="flex items-stretch">
            <div className="w-32 shrink-0 p-3" style={{ background: "var(--sidebar-bg)" }}>
              <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-muted">Sidebar</p>
              <div className="mb-1 rounded-lg px-2 py-1 text-[11px]" style={{ background: "var(--selected-surface)" }}>Selected</div>
              <div className="rounded-lg px-2 py-1 text-[11px] text-muted" style={{ background: "var(--hover-surface)" }}>Hover</div>
            </div>
            <div className="min-w-0 flex-1 p-3">
              <div className="rounded-xl border p-3" style={{ background: "var(--panel-bg)", borderColor: "var(--line)" }}>
                <p className="text-[13px] font-medium">Preview panel</p>
                <p className="mt-0.5 text-[11px] text-muted">Text, borders and surfaces react live to every token.</p>
                <div className="mt-2.5 flex items-center gap-2">
                  <button type="button" className="btn-primary px-3 py-1.5 text-xs">Primary</button>
                  <button type="button" className="btn-secondary px-3 py-1.5 text-xs">Secondary</button>
                </div>
              </div>
            </div>
          </div>
        </div>
        <p className="mt-3 text-[11px] text-muted">
          Workspace previews and project files are managed in{" "}
          <Link href="/projects" className="text-violet-300 underline-offset-2 hover:underline">Projects</Link>.
        </p>
      </section>

      {/* Interface style */}
      <section className="rounded-2xl border border-ink-700/70 bg-ink-900/50 p-5 sm:p-6">
        <h2 className="text-base font-semibold">Interface style</h2>
        <p className="mt-0.5 text-xs text-muted">Button finish, accent preset, typography and interface sounds.</p>
        <div className="mt-4 grid gap-5">
          <div>
            <p className="label">Accent preset</p>
            <div className="flex flex-wrap gap-2">
              {ACCENTS.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => updateFromCurrent({ accent: a.id })}
                  aria-pressed={ui.accent === a.id}
                  className={cn(
                    "inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium transition",
                    ui.accent === a.id ? "border-violet-500/60 bg-violet-500/10 text-fg" : "border-ink-700 bg-ink-850 text-muted hover:text-fg"
                  )}
                >
                  <span className="h-3.5 w-3.5 rounded-full border border-white/10" style={{ background: a.swatch }} />
                  {a.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="label">Button finish</p>
            <div className="flex flex-wrap gap-2">
              {BUTTON_FINISHES.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => updateFromCurrent({ buttonFinish: f.id })}
                  aria-pressed={ui.buttonFinish === f.id}
                  className={cn(
                    "rounded-xl border px-3 py-1.5 text-xs font-medium transition",
                    ui.buttonFinish === f.id ? "border-violet-500/60 bg-violet-500/10 text-fg" : "border-ink-700 bg-ink-850 text-muted hover:text-fg"
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="label">Typography</p>
            <div className="flex flex-wrap gap-2">
              {FONTS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => updateFromCurrent({ font: f.id })}
                  aria-pressed={ui.font === f.id}
                  className={cn(
                    "rounded-xl border px-3 py-2 text-left text-xs transition",
                    ui.font === f.id ? "border-violet-500/60 bg-violet-500/10 text-fg" : "border-ink-700 bg-ink-850 text-muted hover:text-fg"
                  )}
                >
                  <span className="block font-medium">{f.label}</span>
                  <span className="block text-[10.5px] text-muted">{f.sample}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ink-700/70 bg-ink-950/40 px-3.5 py-3">
            <div>
              <p className="text-[13px] font-medium text-fg">Interface sounds</p>
              <p className="text-[11px] text-muted">Subtle clicks and completion chimes.</p>
            </div>
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={ui.soundVolume}
                onChange={(e) => updateFromCurrent({ soundVolume: Number(e.target.value) })}
                className="w-28 accent-violet-500"
                aria-label="Sound volume"
              />
              <button
                type="button"
                role="switch"
                aria-checked={ui.soundsEnabled}
                onClick={() => updateFromCurrent({ soundsEnabled: !ui.soundsEnabled })}
                className={cn(
                  "relative inline-flex h-6 w-11 items-center rounded-full transition",
                  ui.soundsEnabled ? "bg-violet-600" : "bg-ink-600"
                )}
                aria-label="Toggle interface sounds"
              >
                <span className={cn("h-[18px] w-[18px] rounded-full bg-white shadow transition-transform", ui.soundsEnabled ? "translate-x-5" : "translate-x-1")} />
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

function isLight(hex: string): boolean {
  const h = hex.replace("#", "");
  if (h.length !== 6) return false;
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.55;
}
