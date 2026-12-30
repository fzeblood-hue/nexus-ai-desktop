"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Check,
  ExternalLink,
  Globe,
  Loader2,
  Palette,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  Volume2,
  X
} from "lucide-react";
import { apiFetch } from "@/lib/client-api";
import {
  ACCENTS,
  BUTTON_FINISHES,
  DEFAULT_UI_PREFS,
  FONTS,
  getUiPrefs,
  sanitizeSavedThemes,
  sanitizeThemeTokens,
  saveUiPrefs,
  type AccentId,
  type ButtonFinish,
  type DockPlacement,
  type FontId,
  type ThemePreset,
  type ThemeTokens,
  type UiPrefs
} from "@/lib/ui-prefs";
import { playSound } from "@/lib/sound";
import { NetworkShieldModal } from "@/components/settings/network-shield-modal";
import { cn } from "@/lib/utils";

type TabMode = "auth_incognito" | "all_incognito" | "normal";
type BrowserId = "system" | "chrome" | "edge" | "brave" | "firefox" | "opera" | "vivaldi" | "arc" | "zen";

interface Row {
  button_finish: ButtonFinish;
  dock_placement: DockPlacement;
  accent: AccentId;
  font: FontId;
  sounds_enabled: boolean;
  sound_volume: number;
  tab_mode: TabMode;
  preferred_browser: BrowserId;
  network_shield: boolean;
  custom_theme?: boolean;
  custom_accent?: string;
  custom_bg?: string;
  custom_surface?: string;
  custom_text?: string;
  theme_tokens?: ThemeTokens | null;
  saved_themes?: ThemePreset[] | null;
}

interface NetworkInfo {
  ok: boolean;
  proxyConfigured: boolean;
  shielded: boolean;
  exitIpMasked: string;
  region: string;
  latencyMs: number;
  checkedAt: string;
}

const DEFAULTS: Row = {
  button_finish: "flat",
  dock_placement: "split",
  accent: "violet",
  font: "inter",
  sounds_enabled: true,
  sound_volume: 0.5,
  tab_mode: "auth_incognito",
  preferred_browser: "system",
  network_shield: true,
  custom_theme: false,
  custom_accent: "#8b5cf6",
  custom_bg: "#07060b",
  custom_surface: "#0f0e17",
  custom_text: "#eceae5"
};

const TAB_MODES: { id: TabMode; label: string }[] = [
  { id: "auth_incognito", label: "Auth Incognito" },
  { id: "all_incognito", label: "All Incognito" },
  { id: "normal", label: "Normal Window" }
];

const BROWSER_LIST: { id: BrowserId; label: string }[] = [
  { id: "system", label: "System Default" },
  { id: "chrome", label: "Chrome" },
  { id: "edge", label: "Edge" },
  { id: "brave", label: "Brave" },
  { id: "firefox", label: "Firefox" },
  { id: "opera", label: "Opera" },
  { id: "vivaldi", label: "Vivaldi" },
  { id: "arc", label: "Arc" },
  { id: "zen", label: "Zen" }
];

function toUiPrefs(row: Row): UiPrefs {
  const local = getUiPrefs();
  return {
    ...local,
    buttonFinish: row.button_finish,
    dockPlacement: row.dock_placement,
    accent: row.accent,
    font: row.font,
    soundsEnabled: row.sounds_enabled,
    soundVolume: row.sound_volume,
    customTheme: Boolean(row.custom_theme),
    customAccent: row.custom_accent || local.themeTokens.primary,
    customBg: row.custom_bg || local.themeTokens.background,
    customSurface: row.custom_surface || local.themeTokens.panel,
    customText: row.custom_text || local.themeTokens.text,
    themeTokens:
      row.theme_tokens && typeof row.theme_tokens === "object"
        ? sanitizeThemeTokens(row.theme_tokens, local.themeTokens)
        : local.themeTokens,
    savedThemes: row.saved_themes ? sanitizeSavedThemes(row.saved_themes) : local.savedThemes
  };
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-ink-700/70 bg-ink-900/50 p-5 sm:p-6">
      <h2 className="mb-4 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-muted/80">
        {title}
      </h2>
      <div className="space-y-5">{children}</div>
    </section>
  );
}

function SettingRow({
  title,
  description,
  children
}: {
  title: string;
  description?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 border-b border-ink-800 pb-5 last:border-b-0 last:pb-0 lg:flex-row lg:items-center lg:justify-between">
      <div className="min-w-0 max-w-xl">
        <p className="text-sm font-semibold text-fg">{title}</p>
        {description && <p className="mt-0.5 text-xs leading-relaxed text-muted">{description}</p>}
      </div>
      {children && <div className="flex shrink-0 flex-wrap items-center gap-1.5">{children}</div>}
    </div>
  );
}

function Segmented<T extends string>({
  options,
  value,
  onChange
}: {
  options: { id: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="inline-flex flex-wrap rounded-xl border border-ink-700 bg-ink-950/60 p-1">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => onChange(o.id)}
          className={cn(
            "rounded-lg px-3 py-1.5 text-xs font-medium transition",
            value === o.id
              ? "border border-violet-500/40 bg-violet-500/15 text-violet-100"
              : "border border-transparent text-muted hover:text-fg"
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-6 w-11 items-center rounded-full transition",
        checked ? "bg-emerald-500" : "bg-ink-600"
      )}
    >
      <span
        className={cn(
          "absolute h-4.5 w-4.5 h-[18px] w-[18px] rounded-full bg-white shadow transition-transform",
          checked ? "translate-x-5" : "translate-x-1"
        )}
      />
    </button>
  );
}

export default function ObliteratedPage() {
  const [row, setRow] = useState<Row>(DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [showThemes, setShowThemes] = useState(false);
  const [showSounds, setShowSounds] = useState(false);
  const [showShield, setShowShield] = useState(false);
  const [net, setNet] = useState<NetworkInfo | null>(null);
  const [netLoading, setNetLoading] = useState(false);
  const [testUrl, setTestUrl] = useState("https://accounts.google.com/");
  const [opening, setOpening] = useState(false);
  const [openResult, setOpenResult] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const loadNetwork = useCallback(async () => {
    setNetLoading(true);
    try {
      const res = await apiFetch<NetworkInfo>("/api/obliterated/network");
      setNet(res);
    } catch (e) {
      setNet(null);
      setStatus({ kind: "err", text: e instanceof Error ? e.message : "Network check failed" });
    } finally {
      setNetLoading(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const res = await apiFetch<{ settings: Row }>("/api/obliterated");
        const merged: Row = { ...DEFAULTS, ...res.settings };
        setRow(merged);
        saveUiPrefs(toUiPrefs(merged));
      } catch (e) {
        setStatus({ kind: "err", text: e instanceof Error ? e.message : "Failed to load settings" });
      } finally {
        setLoading(false);
      }
    })();
    void loadNetwork();
  }, [loadNetwork]);

  const update = async <K extends keyof Row>(key: K, value: Row[K]) => {
    const next = { ...row, [key]: value };
    setRow(next);
    saveUiPrefs(toUiPrefs(next)); // instant visual feedback
    setSaving(true);
    setStatus(null);
    try {
      const res = await apiFetch<{ settings: Row }>("/api/obliterated", {
        method: "PATCH",
        body: JSON.stringify({ [key]: value })
      });
      const merged = { ...next, ...res.settings };
      setRow(merged);
      saveUiPrefs(toUiPrefs(merged));
      setStatus({ kind: "ok", text: "Saved." });
    } catch (e) {
      setStatus({ kind: "err", text: e instanceof Error ? e.message : "Failed to save" });
      setRow(row);
      saveUiPrefs(toUiPrefs(row));
    } finally {
      setSaving(false);
    }
  };

  const openLink = async (url: string) => {
    if (!url.trim()) return;
    setOpening(true);
    setOpenResult(null);
    try {
      const res = await apiFetch<{ browserLabel: string; private: boolean; reason: string }>(
        "/api/obliterated/open-browser",
        { method: "POST", body: JSON.stringify({ url: url.trim() }) }
      );
      setOpenResult({
        kind: "ok",
        text: `Opened in ${res.browserLabel} — ${res.private ? "private window" : res.reason}.`
      });
    } catch (e) {
      setOpenResult({ kind: "err", text: e instanceof Error ? e.message : "Could not open browser" });
    } finally {
      setOpening(false);
    }
  };

  if (loading) {
    return (
      <div className="panel flex items-center justify-center gap-2 p-10 text-sm text-muted">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading obliterated settings…
      </div>
    );
  }

  const statusLine = net && row.network_shield
    ? net.shielded && net.ok
      ? "Protected (Wi-Fi Safe)"
      : net.ok
        ? "Direct — no proxy configured"
        : "Unverified"
    : "Shield off";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight">obliterated</h1>
          <p className="mt-1 text-sm text-muted">
            Customize button finishes, dock placement, Network Shield, Auto JB, and connected accounts.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted">
          {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {status && (
            <span className={status.kind === "ok" ? "text-emerald-300" : "text-red-300"}>{status.text}</span>
          )}
        </div>
      </div>

      {/* INTERFACE STYLE */}
      <Section title="Interface Style">
        <SettingRow
          title="Button finish"
          description="Switch obliterated toolbar controls live between Hairline Flat (default), Glass, Keycap, Well, or Soft."
        >
          <Segmented
            options={BUTTON_FINISHES}
            value={row.button_finish}
            onChange={(v) => void update("button_finish", v)}
          />
        </SettingRow>

        <SettingRow
          title="Dock placement"
          description="Split Dock tucks controls cleanly under the composer; Bottom Tray pins a full-width strip to the bottom edge."
        >
          <Segmented
            options={[
              { id: "split", label: "Split Dock" },
              { id: "tray", label: "Bottom Tray" }
            ]}
            value={row.dock_placement}
            onChange={(v) => void update("dock_placement", v)}
          />
        </SettingRow>

        <SettingRow
          title="Themes, Fonts & Sounds"
          description="Pick from curated obliterated themes, fonts, and click audio. Custom themes and wallpapers live below."
        >
          <button type="button" onClick={() => setShowThemes(true)} className="btn-secondary px-3 py-1.5 text-xs">
            <Palette className="h-3.5 w-3.5" /> Theme Picker &amp; Fonts
          </button>
          <button type="button" onClick={() => setShowSounds(true)} className="btn-secondary px-3 py-1.5 text-xs">
            <Volume2 className="h-3.5 w-3.5" /> Sounds
          </button>
        </SettingRow>
      </Section>

      {/* EXTERNAL BROWSER & TABS */}
      <Section title="External Browser & Tabs">
        <SettingRow
          title="How external tabs open"
          description="Auth Incognito (default) opens sign-ins in a private window while keeping regular links normal. Switch to All Incognito or Normal Window anytime."
        >
          <Segmented options={TAB_MODES} value={row.tab_mode} onChange={(v) => void update("tab_mode", v)} />
        </SettingRow>

        <SettingRow
          title="Preferred browser"
          description="System Default detects your browser automatically. Pick a specific browser to launch it with the right private-window flag."
        >
          <Segmented
            options={BROWSER_LIST}
            value={row.preferred_browser}
            onChange={(v) => void update("preferred_browser", v)}
          />
        </SettingRow>

        <SettingRow
          title="Open an external link"
          description="Runs the browser launcher on the server using your chosen tab mode and browser."
        >
          <input
            value={testUrl}
            onChange={(e) => setTestUrl(e.target.value)}
            placeholder="https://"
            className="field w-[240px] py-1.5 text-xs"
          />
          <button
            type="button"
            onClick={() => void openLink(testUrl)}
            disabled={opening || !testUrl.trim()}
            className="btn-secondary px-3 py-1.5 text-xs"
          >
            {opening ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ExternalLink className="h-3.5 w-3.5" />}
            Open
          </button>
        </SettingRow>
        {openResult && (
          <p className={cn("text-xs", openResult.kind === "ok" ? "text-emerald-300" : "text-red-300")}>
            {openResult.text}
          </p>
        )}
      </Section>

      {/* NETWORK SHIELD */}
      <Section title="Network Shield (Proxy-Only)">
        <SettingRow
          title="Network Shield"
          description="When enabled, routing status reflects your server's proxy configuration (HTTPS_PROXY / NEXUS_PROXY_URL). Reports the real exit node — never faked."
        >
          <Switch
            checked={row.network_shield}
            onChange={(v) => void update("network_shield", v)}
            label="Network Shield"
          />
        </SettingRow>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-ink-700/70 bg-ink-950/50 p-4">
            <p className="text-xs text-muted">Status</p>
            <p
              className={cn(
                "mt-1 flex items-center gap-1.5 text-sm font-semibold",
                row.network_shield && net?.shielded && net.ok
                  ? "text-emerald-400"
                  : net && net.ok && row.network_shield
                    ? "text-amber-300"
                    : "text-muted"
              )}
            >
              {row.network_shield && net?.shielded ? (
                <ShieldCheck className="h-4 w-4" />
              ) : (
                <ShieldOff className="h-4 w-4" />
              )}
              {netLoading ? "Checking…" : statusLine}
            </p>
          </div>
          <div className="rounded-xl border border-ink-700/70 bg-ink-950/50 p-4">
            <p className="text-xs text-muted">Exit IP</p>
            <p className="mt-1 font-mono text-sm font-semibold">
              {netLoading ? "…" : net ? `${net.exitIpMasked}${net.shielded ? " (Protected)" : ""}` : "—"}
            </p>
          </div>
          <div className="rounded-xl border border-ink-700/70 bg-ink-950/50 p-4">
            <p className="text-xs text-muted">Region</p>
            <p className="mt-1 flex items-center gap-1.5 text-sm font-semibold">
              <Globe className="h-4 w-4 text-muted" />
              {netLoading ? "…" : net?.ok ? net.region : "Unknown"}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-muted/80">
            {net
              ? `Checked ${new Date(net.checkedAt).toLocaleTimeString()} · ${net.latencyMs}ms round-trip`
              : "No check yet."}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowShield(true)}
              className="btn-primary px-3 py-1.5 text-xs"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Open shield
            </button>
            <button
              type="button"
              onClick={() => void loadNetwork()}
              disabled={netLoading}
              className="btn-secondary px-3 py-1.5 text-xs"
            >
              {netLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              Verify connection
            </button>
          </div>
        </div>
      </Section>

      {/* THEME PICKER MODAL */}
      {showThemes && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/65 animate-fade-in" onClick={() => setShowThemes(false)} />
          <div className="panel relative w-full max-w-lg p-6 animate-fade-up">
            <div className="mb-5 flex items-center justify-between">
              <div>
                <h3 className="font-display text-lg font-semibold tracking-tight">Theme Picker &amp; Fonts</h3>
                <p className="text-xs text-muted">Changes apply instantly across the whole app.</p>
              </div>
              <button type="button" onClick={() => setShowThemes(false)} className="btn-ghost p-2" aria-label="Close">
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">Accent theme</p>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {ACCENTS.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => void update("accent", a.id)}
                  className={cn(
                    "flex flex-col items-center gap-1.5 rounded-xl border p-2.5 text-[11px] font-medium transition",
                    row.accent === a.id
                      ? "border-violet-500/70 bg-violet-500/10 text-fg"
                      : "border-ink-700 bg-ink-850 text-muted hover:text-fg"
                  )}
                >
                  <span
                    className="h-6 w-6 rounded-full border border-white/20"
                    style={{ backgroundColor: a.swatch }}
                  />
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
                  onClick={() => void update("font", f.id)}
                  className={cn(
                    "rounded-xl border p-3 text-left transition",
                    row.font === f.id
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
                    {row.font === f.id && <Check className="h-3.5 w-3.5 text-violet-300" />}
                  </span>
                  <span className="mt-0.5 block text-[11px] text-muted">{f.sample}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SOUNDS MODAL */}
      {showSounds && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/65 animate-fade-in" onClick={() => setShowSounds(false)} />
          <div className="panel relative w-full max-w-sm p-6 animate-fade-up">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold tracking-tight">Sounds</h3>
              <button type="button" onClick={() => setShowSounds(false)} className="btn-ghost p-2" aria-label="Close">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-4">
              <div className="flex items-center justify-between rounded-xl border border-ink-700 bg-ink-950/50 px-3.5 py-3">
                <div>
                  <p className="text-sm font-medium">UI sounds</p>
                  <p className="text-xs text-muted">Soft blips on send, done and errors.</p>
                </div>
                <Switch
                  checked={row.sounds_enabled}
                  onChange={(v) => void update("sounds_enabled", v)}
                  label="UI sounds"
                />
              </div>
              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="text-muted">Volume</span>
                  <span className="font-medium">{Math.round(row.sound_volume * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={row.sound_volume}
                  onChange={(e) => void update("sound_volume", Number(e.target.value))}
                  className="think-slider w-full"
                  style={{ ["--pct" as string]: `${row.sound_volume * 100}%` }}
                />
              </div>
              <button
                type="button"
                onClick={() => playSound("done")}
                className="btn-secondary w-full py-2 text-xs"
              >
                <Volume2 className="h-3.5 w-3.5" /> Test sound
              </button>
            </div>
          </div>
        </div>
      )}

      <NetworkShieldModal
        open={showShield}
        onClose={() => setShowShield(false)}
        enabled={row.network_shield}
        onToggleEnabled={(v) => void update("network_shield", v)}
        net={net}
        netLoading={netLoading}
        onRefresh={loadNetwork}
      />

      <p className="text-[11px] text-muted/70">
        Auto JB lives in the chat composer. Connected accounts:{" "}
        <a href="/settings/security" className="text-violet-300 hover:text-violet-200">
          Security &amp; sign-in
        </a>
        .
      </p>
    </div>
  );
}
