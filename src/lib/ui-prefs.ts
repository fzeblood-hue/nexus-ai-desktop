/**
 * Client-side UI preferences for the Obliterated panel (button finish, dock
 * placement, accent theme, font, sounds). Mirrored to localStorage for instant
 * application before the server round-trip, and synced to the account via
 * /api/obliterated.
 */

export type ButtonFinish = "flat" | "glass" | "keycap" | "well" | "soft";
export type DockPlacement = "split" | "tray";
export type AccentId = "violet" | "ember" | "emerald" | "ocean" | "rose" | "mono";
export type FontId = "inter" | "grotesk" | "mono";

export interface UiPrefs {
  buttonFinish: ButtonFinish;
  dockPlacement: DockPlacement;
  accent: AccentId;
  font: FontId;
  soundsEnabled: boolean;
  soundVolume: number;
  /** Full custom theme: recolours accent AND the whole page/surface palette. */
  customTheme: boolean;
  /** Accent colour hex (#rrggbb) when customTheme is on. */
  customAccent: string;
  /** Page background colour hex (#rrggbb) when customTheme is on. */
  customBg: string;
  /** Panels, cards, inputs, sidebar surface hex (#rrggbb). */
  customSurface: string;
  /** Primary text colour hex (#rrggbb). */
  customText: string;
}

export const DEFAULT_UI_PREFS: UiPrefs = {
  buttonFinish: "flat",
  dockPlacement: "split",
  accent: "violet",
  font: "inter",
  soundsEnabled: true,
  soundVolume: 0.5,
  customTheme: false,
  customAccent: "#8b5cf6",
  customBg: "#07060b",
  customSurface: "#0f0e17",
  customText: "#eceae5"
};

const STORAGE_KEY = "nexus-ui-prefs";
const TOUCH_KEY = "nexus-ui-prefs-touched";
export const UI_PREFS_EVENT = "nexus:ui-prefs";

/** Marks that the user changed appearance this session so hydration won't overwrite it. */
export function markUiPrefsTouched(): void {
  try {
    sessionStorage.setItem(TOUCH_KEY, "1");
  } catch {
    // ignore
  }
}

export function uiPrefsTouched(): boolean {
  try {
    return sessionStorage.getItem(TOUCH_KEY) === "1";
  } catch {
    return false;
  }
}

export const BUTTON_FINISHES: { id: ButtonFinish; label: string }[] = [
  { id: "flat", label: "Hairline Flat" },
  { id: "glass", label: "Glass" },
  { id: "keycap", label: "Keycap" },
  { id: "well", label: "Well" },
  { id: "soft", label: "Soft" }
];

export const ACCENTS: { id: AccentId; label: string; swatch: string }[] = [
  { id: "violet", label: "Violet", swatch: "#8b5cf6" },
  { id: "ember", label: "Ember", swatch: "#f97316" },
  { id: "emerald", label: "Emerald", swatch: "#10b981" },
  { id: "ocean", label: "Ocean", swatch: "#3b82f6" },
  { id: "rose", label: "Rose", swatch: "#f43f5e" },
  { id: "mono", label: "Mono", swatch: "#a1a1aa" }
];

export const FONTS: { id: FontId; label: string; sample: string }[] = [
  { id: "inter", label: "Inter", sample: "Modern neutral sans" },
  { id: "grotesk", label: "Space Grotesk", sample: "Geometric display" },
  { id: "mono", label: "JetBrains Mono", sample: "Developer mono" }
];

export function getUiPrefs(): UiPrefs {
  if (typeof window === "undefined") return DEFAULT_UI_PREFS;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_UI_PREFS;
    const parsed = JSON.parse(raw) as Partial<UiPrefs>;
    return sanitizeUiPrefs(parsed);
  } catch {
    return DEFAULT_UI_PREFS;
  }
}

export function sanitizeUiPrefs(input: Partial<UiPrefs> | null | undefined): UiPrefs {
  const p = input ?? {};
  const finish = BUTTON_FINISHES.some((f) => f.id === p.buttonFinish)
    ? (p.buttonFinish as ButtonFinish)
    : DEFAULT_UI_PREFS.buttonFinish;
  const dock: DockPlacement = p.dockPlacement === "tray" ? "tray" : "split";
  const accent = ACCENTS.some((a) => a.id === p.accent) ? (p.accent as AccentId) : DEFAULT_UI_PREFS.accent;
  const font = FONTS.some((f) => f.id === p.font) ? (p.font as FontId) : DEFAULT_UI_PREFS.font;
  const soundsEnabled = typeof p.soundsEnabled === "boolean" ? p.soundsEnabled : DEFAULT_UI_PREFS.soundsEnabled;
  const vol = typeof p.soundVolume === "number" && Number.isFinite(p.soundVolume) ? p.soundVolume : DEFAULT_UI_PREFS.soundVolume;
  return {
    buttonFinish: finish,
    dockPlacement: dock,
    accent,
    font,
    soundsEnabled,
    soundVolume: Math.min(1, Math.max(0, vol)),
    customTheme: typeof p.customTheme === "boolean" ? p.customTheme : DEFAULT_UI_PREFS.customTheme,
    customAccent: normalizeHex(p.customAccent) || DEFAULT_UI_PREFS.customAccent,
    customBg: normalizeHex(p.customBg) || DEFAULT_UI_PREFS.customBg,
    customSurface: normalizeHex(p.customSurface) || DEFAULT_UI_PREFS.customSurface,
    customText: normalizeHex(p.customText) || DEFAULT_UI_PREFS.customText
  };
}

/* ------------------------------------------------------------------ */
/* Custom theme — turn two hex colours into the full CSS palette       */
/* ------------------------------------------------------------------ */

export function normalizeHex(v: unknown): string {
  if (typeof v !== "string") return "";
  const s = v.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  if (/^#[0-9a-f]{3}$/.test(s)) {
    return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  }
  return "";
}

type RGB = [number, number, number];

function hexToRgb(hex: string): RGB | null {
  const h = normalizeHex(hex);
  if (!h) return null;
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}

function rgbToHsl([r, g, b]: RGB): [number, number, number] {
  const rr = r / 255, gg = g / 255, bb = b / 255;
  const max = Math.max(rr, gg, bb), min = Math.min(rr, gg, bb);
  const l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rr) h = ((gg - bb) / d + (gg < bb ? 6 : 0)) / 6;
    else if (max === gg) h = ((bb - rr) / d + 2) / 6;
    else h = ((rr - gg) / d + 4) / 6;
  }
  return [h * 360, s, l];
}

function hslToRgb([h, s, l]: [number, number, number]): RGB {
  const hh = ((h % 360) + 360) % 360 / 360;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const conv = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return [Math.round(conv(hh + 1 / 3) * 255), Math.round(conv(hh) * 255), Math.round(conv(hh - 1 / 3) * 255)];
}

const rgbTriplet = (rgb: RGB) => `${Math.round(rgb[0])} ${Math.round(rgb[1])} ${Math.round(rgb[2])}`;

function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function luminance(rgb: RGB): number {
  const [r, g, b] = rgb.map((c) => c / 255) as RGB;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function isLightHex(hex: string): boolean {
  const rgb = hexToRgb(hex);
  return rgb ? luminance(rgb) > 0.55 : false;
}

/** Build the CSS custom properties for a full custom theme (accent + bg + surface + text). */
export function buildCustomThemeVars(prefs: UiPrefs): Record<string, string> {
  if (!prefs.customTheme) return {};
  const vars: Record<string, string> = {};

  const accent = hexToRgb(prefs.customAccent);
  if (accent) {
    const [h, s, l] = rgbToHsl(accent);
    const shade = (dl: number, ds = 0) =>
      rgbTriplet(hslToRgb([h, Math.min(1, Math.max(0, s + ds)), Math.min(0.95, Math.max(0.04, l + dl))]));
    vars["--violet-300"] = shade(+0.24, -0.05);
    vars["--violet-400"] = shade(+0.13);
    vars["--violet-500"] = rgbTriplet(accent);
    vars["--violet-600"] = shade(-0.08);
    vars["--violet-700"] = shade(-0.17);
  }

  const bg = hexToRgb(prefs.customBg);
  if (bg) {
    const surface = hexToRgb(prefs.customSurface) ?? mix(bg, luminance(bg) > 0.55 ? [0, 0, 0] : [255, 255, 255], 0.06);
    const text = hexToRgb(prefs.customText) ?? mix(bg, luminance(bg) > 0.55 ? [0, 0, 0] : [255, 255, 255], 0.92);
    // Every surface, border and text tone is derived from the four inputs,
    // so changing the whole theme reaches sidebar, panels, inputs and bubbles.
    vars["--ink-950"] = rgbTriplet(bg);
    vars["--ink-900"] = rgbTriplet(mix(bg, surface, 0.55));
    vars["--ink-850"] = rgbTriplet(surface);
    vars["--ink-800"] = rgbTriplet(mix(surface, text, 0.07));
    vars["--ink-750"] = rgbTriplet(mix(surface, text, 0.10));
    vars["--ink-700"] = rgbTriplet(mix(surface, text, 0.16));
    vars["--ink-600"] = rgbTriplet(mix(surface, text, 0.24));
    vars["--ink-500"] = rgbTriplet(mix(surface, text, 0.36));
    vars["--ink-400"] = rgbTriplet(mix(surface, text, 0.52));
    vars["--ink-300"] = rgbTriplet(mix(surface, text, 0.68));
    vars["--fg"] = rgbTriplet(text);
    vars["--muted"] = rgbTriplet(mix(bg, text, 0.62));
    vars["--scrollbar"] = rgbTriplet(mix(bg, text, 0.18));
  }
  return vars;
}

export const CUSTOM_THEME_PRESETS: {
  label: string;
  accent: string;
  bg: string;
  surface: string;
  text: string;
  light?: boolean;
}[] = [
  { label: "Nexus", accent: "#8b5cf6", bg: "#07060b", surface: "#0f0e17", text: "#eceae5" },
  { label: "Ember", accent: "#f97316", bg: "#0b0705", surface: "#1a100b", text: "#f5e9e0" },
  { label: "Emerald", accent: "#10b981", bg: "#040b08", surface: "#0d1a14", text: "#e6f7ef" },
  { label: "Ocean", accent: "#3b82f6", bg: "#050912", surface: "#0e1a2e", text: "#e6f0ff" },
  { label: "Rose", accent: "#f43f5e", bg: "#0e0509", surface: "#1f0d16", text: "#ffe9ef" },
  { label: "Mono", accent: "#a1a1aa", bg: "#0a0a0c", surface: "#16161a", text: "#f0f0f2" },
  { label: "Nebula", accent: "#c084fc", bg: "#0d0620", surface: "#1a0f38", text: "#f1e9ff" },
  { label: "Nord", accent: "#88c0d0", bg: "#1e2229", surface: "#2b303b", text: "#eceff4" },
  { label: "Sunset", accent: "#fb7185", bg: "#1a0b14", surface: "#2b1222", text: "#ffe9f0" },
  { label: "Paper", accent: "#6d28d9", bg: "#f7f6fb", surface: "#ffffff", text: "#181426", light: true },
  { label: "Sand", accent: "#b45309", bg: "#f5efe6", surface: "#fffaf2", text: "#2a2015", light: true },
  { label: "Mint", accent: "#059669", bg: "#f0fdf8", surface: "#ffffff", text: "#10241c", light: true }
];

const THEME_VARS_KEY = "nexus-theme-vars";
const THEME_KEYS_KEY = "nexus-theme-vars-keys";

/** Apply (or clear) the custom palette as inline CSS variables on <html>. */
export function applyCustomThemeVars(el: HTMLElement, prefs: UiPrefs): void {
  try {
    const prevKeys: string[] = JSON.parse(localStorage.getItem(THEME_KEYS_KEY) || "[]");
    for (const k of prevKeys) el.style.removeProperty(k);
  } catch {
    // ignore
  }
  const vars = buildCustomThemeVars(prefs);
  for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, v);
  try {
    localStorage.setItem(THEME_VARS_KEY, JSON.stringify(vars));
    localStorage.setItem(THEME_KEYS_KEY, JSON.stringify(Object.keys(vars)));
  } catch {
    // ignore
  }
  if (prefs.customTheme) {
    const light = isLightHex(prefs.customBg);
    el.classList.toggle("light", light);
    el.dataset.theme = light ? "light" : "dark";
    el.style.colorScheme = light ? "light" : "dark";
  } else {
    el.style.removeProperty("color-scheme");
    let stored = "dark";
    try {
      stored = localStorage.getItem("nexus-theme") || el.dataset.theme || "dark";
    } catch {
      // storage unavailable
    }
    const resolved =
      stored === "system"
        ? typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: light)").matches
          ? "light"
          : "dark"
        : stored === "light"
          ? "light"
          : "dark";
    el.classList.toggle("light", resolved === "light");
    el.dataset.theme = resolved;
  }
}

export function resetUiPrefs(): UiPrefs {
  return { ...DEFAULT_UI_PREFS };
}

export function applyUiPrefs(prefs: UiPrefs): void {
  if (typeof document === "undefined") return;
  const el = document.documentElement;
  el.dataset.finish = prefs.buttonFinish;
  el.dataset.dock = prefs.dockPlacement;
  el.dataset.accent = prefs.accent;
  el.dataset.font = prefs.font;
  applyCustomThemeVars(el, prefs);
}

export function saveUiPrefs(prefs: UiPrefs, broadcast = true): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // storage unavailable
  }
  applyUiPrefs(prefs);
  if (broadcast) {
    window.dispatchEvent(new CustomEvent<UiPrefs>(UI_PREFS_EVENT, { detail: prefs }));
  }
}
