/**
 * Client-side UI preferences: button finish, dock placement, accent, font,
 * sounds and the full live theme editor (colour tokens, glass, blur, radius,
 * density, saved custom themes). Mirrored to localStorage for instant
 * application before the server round-trip and synced to the account via
 * /api/obliterated.
 */

export type ButtonFinish = "flat" | "glass" | "keycap" | "well" | "soft";
export type DockPlacement = "split" | "tray";
export type AccentId = "violet" | "ember" | "emerald" | "ocean" | "rose" | "mono";
export type FontId = "inter" | "grotesk" | "mono";
export type Density = "compact" | "comfortable" | "spacious";

/** Every colour + surface token the live theme editor can change. */
export interface ThemeTokens {
  primary: string;
  secondary: string;
  background: string;
  sidebar: string;
  chat: string;
  panel: string;
  border: string;
  text: string;
  mutedText: string;
  button: string;
  hover: string;
  selected: string;
  /** 0.2–1 surface opacity. 1 = fully opaque. */
  transparency: number;
  glass: boolean;
  /** Backdrop blur in px (0–40). */
  blur: number;
  /** Corner radius in px (0–24). */
  radius: number;
  density: Density;
}

export interface ThemePreset {
  id: string;
  name: string;
  mode: "dark" | "light";
  tokens: ThemeTokens;
  builtin?: boolean;
}

export const NEXUS_DARK_TOKENS: ThemeTokens = {
  primary: "#8b5cf6",
  secondary: "#d946ef",
  background: "#07060b",
  sidebar: "#0b0a12",
  chat: "#07060b",
  panel: "#0f0e17",
  border: "#211f30",
  text: "#eceae5",
  mutedText: "#948faa",
  button: "#7c3aed",
  hover: "#1b1929",
  selected: "#2a1f4d",
  transparency: 1,
  glass: false,
  blur: 14,
  radius: 14,
  density: "comfortable"
};

export const NEXUS_LIGHT_TOKENS: ThemeTokens = {
  primary: "#7c3aed",
  secondary: "#c026d3",
  background: "#faf9fc",
  sidebar: "#f3f1f9",
  chat: "#faf9fc",
  panel: "#ffffff",
  border: "#ece9f6",
  text: "#181426",
  mutedText: "#686280",
  button: "#7c3aed",
  hover: "#ece9f6",
  selected: "#e6dcff",
  transparency: 1,
  glass: false,
  blur: 14,
  radius: 14,
  density: "comfortable"
};

function preset(
  id: string,
  name: string,
  mode: "dark" | "light",
  patch: Partial<ThemeTokens>
): ThemePreset {
  const base = mode === "light" ? NEXUS_LIGHT_TOKENS : NEXUS_DARK_TOKENS;
  return { id, name, mode, builtin: true, tokens: { ...base, ...patch } };
}

export const BUILTIN_THEMES: ThemePreset[] = [
  preset("nexus-purple", "Purple Nexus", "dark", {}),
  preset("paper-light", "Paper Light", "light", {}),
  preset("ember", "Ember", "dark", {
    primary: "#f97316",
    secondary: "#f43f5e",
    background: "#0b0705",
    sidebar: "#120b07",
    chat: "#0b0705",
    panel: "#1a100b",
    border: "#33200f",
    text: "#f5e9e0",
    mutedText: "#b39a8a",
    button: "#ea580c",
    hover: "#24160d",
    selected: "#3b1f0c"
  }),
  preset("emerald", "Emerald", "dark", {
    primary: "#10b981",
    secondary: "#22d3ee",
    background: "#040b08",
    sidebar: "#07120d",
    chat: "#040b08",
    panel: "#0d1a14",
    border: "#163528",
    text: "#e6f7ef",
    mutedText: "#8bb5a2",
    button: "#059669",
    hover: "#10261c",
    selected: "#0d3b2a"
  }),
  preset("ocean", "Ocean", "dark", {
    primary: "#3b82f6",
    secondary: "#06b6d4",
    background: "#050912",
    sidebar: "#080f1c",
    chat: "#050912",
    panel: "#0e1a2e",
    border: "#1c3358",
    text: "#e6f0ff",
    mutedText: "#8ea6c9",
    button: "#2563eb",
    hover: "#12233f",
    selected: "#16345f"
  }),
  preset("rose", "Rose", "dark", {
    primary: "#f43f5e",
    secondary: "#fb923c",
    background: "#0e0509",
    sidebar: "#15080e",
    chat: "#0e0509",
    panel: "#1f0d16",
    border: "#3d1a2a",
    text: "#ffe9ef",
    mutedText: "#c597a7",
    button: "#e11d48",
    hover: "#2b1220",
    selected: "#47152b"
  }),
  preset("nebula", "Nebula", "dark", {
    primary: "#c084fc",
    secondary: "#38bdf8",
    background: "#0d0620",
    sidebar: "#130a2b",
    chat: "#0d0620",
    panel: "#1a0f38",
    border: "#33216b",
    text: "#f1e9ff",
    mutedText: "#a99cc9",
    button: "#9333ea",
    hover: "#221547",
    selected: "#3a237a"
  }),
  preset("nord", "Nord", "dark", {
    primary: "#88c0d0",
    secondary: "#81a1c1",
    background: "#1e2229",
    sidebar: "#242933",
    chat: "#1e2229",
    panel: "#2b303b",
    border: "#3b4252",
    text: "#eceff4",
    mutedText: "#a4adbd",
    button: "#5e81ac",
    hover: "#353c4a",
    selected: "#3e4c63"
  }),
  preset("sunset", "Sunset", "dark", {
    primary: "#fb7185",
    secondary: "#fbbf24",
    background: "#1a0b14",
    sidebar: "#220f1b",
    chat: "#1a0b14",
    panel: "#2b1222",
    border: "#4a2038",
    text: "#ffe9f0",
    mutedText: "#c59aae",
    button: "#e11d48",
    hover: "#38172c",
    selected: "#591c3c"
  }),
  preset("sand-light", "Warm Sand", "light", {
    primary: "#b45309",
    secondary: "#d97706",
    background: "#f5efe6",
    sidebar: "#efe7da",
    chat: "#f5efe6",
    panel: "#fffaf2",
    border: "#e2d5c2",
    text: "#2a2015",
    mutedText: "#7a6a55",
    button: "#b45309",
    hover: "#e9dece",
    selected: "#f6dec0"
  }),
  preset("mint-light", "Fresh Mint", "light", {
    primary: "#059669",
    secondary: "#0891b2",
    background: "#f0fdf8",
    sidebar: "#e6f8f0",
    chat: "#f0fdf8",
    panel: "#ffffff",
    border: "#cdeee0",
    text: "#10241c",
    mutedText: "#54766a",
    button: "#059669",
    hover: "#dcf3e9",
    selected: "#c3ecdc"
  })
];

export const DENSITIES: { id: Density; label: string; hint: string }[] = [
  { id: "compact", label: "Compact", hint: "Tighter spacing for dense screens" },
  { id: "comfortable", label: "Comfortable", hint: "Balanced default spacing" },
  { id: "spacious", label: "Spacious", hint: "Roomier padding and text" }
];

export interface UiPrefs {
  buttonFinish: ButtonFinish;
  dockPlacement: DockPlacement;
  accent: AccentId;
  font: FontId;
  soundsEnabled: boolean;
  soundVolume: number;
  /** Full custom theme: recolours accent AND every surface palette. */
  customTheme: boolean;
  /** Legacy single-accent hex kept in sync with themeTokens.primary. */
  customAccent: string;
  /** Legacy page background hex kept in sync with themeTokens.background. */
  customBg: string;
  /** Legacy panel surface hex kept in sync with themeTokens.panel. */
  customSurface: string;
  /** Legacy text hex kept in sync with themeTokens.text. */
  customText: string;
  /** Complete live theme token set. */
  themeTokens: ThemeTokens;
  /** Saved custom themes (built-ins are always available). */
  savedThemes: ThemePreset[];
  /** Id of the active theme preset, or null while editing unsaved. */
  activeThemeId: string | null;
}

export const DEFAULT_UI_PREFS: UiPrefs = {
  buttonFinish: "flat",
  dockPlacement: "split",
  accent: "violet",
  font: "inter",
  soundsEnabled: true,
  soundVolume: 0.5,
  customTheme: false,
  customAccent: NEXUS_DARK_TOKENS.primary,
  customBg: NEXUS_DARK_TOKENS.background,
  customSurface: NEXUS_DARK_TOKENS.panel,
  customText: NEXUS_DARK_TOKENS.text,
  themeTokens: NEXUS_DARK_TOKENS,
  savedThemes: [],
  activeThemeId: "nexus-purple"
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

export const THEME_TOKEN_FIELDS: {
  key: keyof ThemeTokens;
  label: string;
  hint: string;
  group: "Accent" | "Surfaces" | "Text" | "States";
}[] = [
  { key: "primary", label: "Primary accent", hint: "Brand, links, focus rings", group: "Accent" },
  { key: "secondary", label: "Secondary accent", hint: "Gradient partner colour", group: "Accent" },
  { key: "button", label: "Button colour", hint: "Primary action buttons", group: "Accent" },
  { key: "background", label: "Background", hint: "App base colour", group: "Surfaces" },
  { key: "sidebar", label: "Sidebar background", hint: "Navigation column", group: "Surfaces" },
  { key: "chat", label: "Chat background", hint: "Conversation canvas", group: "Surfaces" },
  { key: "panel", label: "Panel background", hint: "Cards, menus, inputs", group: "Surfaces" },
  { key: "border", label: "Border colour", hint: "Dividers and outlines", group: "Surfaces" },
  { key: "text", label: "Text colour", hint: "Primary readable text", group: "Text" },
  { key: "mutedText", label: "Muted text", hint: "Secondary labels and hints", group: "Text" },
  { key: "hover", label: "Hover colour", hint: "Rows and items on hover", group: "States" },
  { key: "selected", label: "Selected colour", hint: "Active nav and selections", group: "States" }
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

export function normalizeHex(v: unknown): string {
  if (typeof v !== "string") return "";
  const s = v.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  if (/^#[0-9a-f]{3}$/.test(s)) {
    return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  }
  return "";
}

function finiteNumber(v: unknown, fallback: number, min: number, max: number): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
}

export function sanitizeThemeTokens(input: unknown, fallback: ThemeTokens = NEXUS_DARK_TOKENS): ThemeTokens {
  const t = (input && typeof input === "object" ? input : {}) as Partial<ThemeTokens>;
  const hex = (key: keyof ThemeTokens) => normalizeHex(t[key]) || fallback[key as keyof ThemeTokens] as string;
  return {
    primary: hex("primary"),
    secondary: hex("secondary"),
    background: hex("background"),
    sidebar: hex("sidebar"),
    chat: hex("chat"),
    panel: hex("panel"),
    border: hex("border"),
    text: hex("text"),
    mutedText: hex("mutedText"),
    button: hex("button"),
    hover: hex("hover"),
    selected: hex("selected"),
    transparency: finiteNumber(t.transparency, fallback.transparency, 0.2, 1),
    glass: typeof t.glass === "boolean" ? t.glass : fallback.glass,
    blur: Math.round(finiteNumber(t.blur, fallback.blur, 0, 40)),
    radius: Math.round(finiteNumber(t.radius, fallback.radius, 0, 24)),
    density: t.density === "compact" || t.density === "spacious" ? t.density : t.density === "comfortable" ? "comfortable" : fallback.density
  };
}

export function sanitizeSavedThemes(input: unknown): ThemePreset[] {
  if (!Array.isArray(input)) return [];
  const out: ThemePreset[] = [];
  const seen = new Set<string>();
  for (const raw of input.slice(0, 40)) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Partial<ThemePreset>;
    const id = typeof r.id === "string" && /^[a-z0-9_-]{1,64}$/i.test(r.id) ? r.id : "";
    const name = typeof r.name === "string" ? r.name.trim().slice(0, 48) : "";
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      name,
      mode: r.mode === "light" ? "light" : "dark",
      tokens: sanitizeThemeTokens(r.tokens),
      builtin: false
    });
  }
  return out;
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
  const legacyAccent = normalizeHex(p.customAccent);
  const legacyBg = normalizeHex(p.customBg);
  const legacySurface = normalizeHex(p.customSurface);
  const legacyText = normalizeHex(p.customText);
  const legacyTokens: ThemeTokens = sanitizeThemeTokens(
    {
      primary: legacyAccent || NEXUS_DARK_TOKENS.primary,
      secondary: legacyAccent || NEXUS_DARK_TOKENS.secondary,
      background: legacyBg || NEXUS_DARK_TOKENS.background,
      sidebar: legacyBg ? blendHex(legacyBg, legacySurface || legacyBg, 0.55) : NEXUS_DARK_TOKENS.sidebar,
      chat: legacyBg || NEXUS_DARK_TOKENS.chat,
      panel: legacySurface || NEXUS_DARK_TOKENS.panel,
      border: blendHex(legacySurface || NEXUS_DARK_TOKENS.panel, legacyText || NEXUS_DARK_TOKENS.text, 0.16),
      text: legacyText || NEXUS_DARK_TOKENS.text,
      mutedText: blendHex(legacyBg || NEXUS_DARK_TOKENS.background, legacyText || NEXUS_DARK_TOKENS.text, 0.62),
      button: legacyAccent || NEXUS_DARK_TOKENS.button,
      hover: blendHex(legacySurface || NEXUS_DARK_TOKENS.panel, legacyText || NEXUS_DARK_TOKENS.text, 0.1),
      selected: blendHex(legacyAccent || NEXUS_DARK_TOKENS.primary, legacyBg || NEXUS_DARK_TOKENS.background, 0.7)
    },
    NEXUS_DARK_TOKENS
  );
  const themeTokens = p.themeTokens
    ? sanitizeThemeTokens(p.themeTokens, legacyTokens)
    : legacyTokens;
  return {
    buttonFinish: finish,
    dockPlacement: dock,
    accent,
    font,
    soundsEnabled,
    soundVolume: Math.min(1, Math.max(0, vol)),
    customTheme: typeof p.customTheme === "boolean" ? p.customTheme : DEFAULT_UI_PREFS.customTheme,
    customAccent: themeTokens.primary,
    customBg: themeTokens.background,
    customSurface: themeTokens.panel,
    customText: themeTokens.text,
    themeTokens,
    savedThemes: sanitizeSavedThemes(p.savedThemes),
    activeThemeId: typeof p.activeThemeId === "string" && p.activeThemeId ? p.activeThemeId : null
  };
}

/* ------------------------------------------------------------------ */
/* Theme colours → full CSS variable palette                            */
/* ------------------------------------------------------------------ */

type RGB = [number, number, number];

function hexToRgb(hex: string): RGB | null {
  const h = normalizeHex(hex);
  if (!h) return null;
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}

export function blendHex(a: string, b: string, t: number): string {
  const ra = hexToRgb(a);
  const rb = hexToRgb(b);
  if (!ra || !rb) return a;
  const mixc = (i: number) => Math.round(ra[i] + (rb[i] - ra[i]) * t);
  const to = (n: number) => n.toString(16).padStart(2, "0");
  return `#${to(mixc(0))}${to(mixc(1))}${to(mixc(2))}`;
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

function withAlpha(hex: string, alpha: number): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  return `rgba(${Math.round(rgb[0])}, ${Math.round(rgb[1])}, ${Math.round(rgb[2])}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

/** Build the CSS custom properties for the live theme tokens. */
export function buildCustomThemeVars(prefs: UiPrefs): Record<string, string> {
  if (!prefs.customTheme) return {};
  const t = prefs.themeTokens;
  const vars: Record<string, string> = {};
  const alpha = t.transparency;

  const primary = hexToRgb(t.primary);
  if (primary) {
    const [h, s, l] = rgbToHsl(primary);
    const shade = (dl: number, ds = 0) =>
      rgbTriplet(hslToRgb([h, Math.min(1, Math.max(0, s + ds)), Math.min(0.95, Math.max(0.04, l + dl))]));
    vars["--violet-300"] = shade(+0.24, -0.05);
    vars["--violet-400"] = shade(+0.13);
    vars["--violet-500"] = rgbTriplet(primary);
    vars["--violet-600"] = shade(-0.08);
    vars["--violet-700"] = shade(-0.17);
  }

  const bg = hexToRgb(t.background);
  const panel = hexToRgb(t.panel) ?? bg;
  const text = hexToRgb(t.text) ?? (bg && luminance(bg) > 0.55 ? [0, 0, 0] : [255, 255, 255]);
  const border = hexToRgb(t.border) ?? (panel && text ? mix(panel, text, 0.16) : null);
  const hover = hexToRgb(t.hover) ?? (panel && text ? mix(panel, text, 0.1) : null);
  const muted = hexToRgb(t.mutedText) ?? (bg && text ? mix(bg, text, 0.62) : null);

  if (bg && panel && text) {
    const lightBg = luminance(bg) > 0.55;
    vars["--ink-950"] = rgbTriplet(bg);
    vars["--ink-900"] = rgbTriplet(mix(bg, panel, 0.6));
    vars["--ink-850"] = rgbTriplet(panel);
    vars["--ink-800"] = rgbTriplet(hover ?? mix(panel, text, 0.08));
    vars["--ink-750"] = rgbTriplet(mix(panel, text, 0.1));
    vars["--ink-700"] = rgbTriplet(border ?? mix(panel, text, 0.16));
    vars["--ink-600"] = rgbTriplet(mix(border ?? panel, text, 0.22));
    vars["--ink-500"] = rgbTriplet(mix(panel, text, 0.38));
    vars["--ink-400"] = rgbTriplet(mix(panel, text, 0.54));
    vars["--ink-300"] = rgbTriplet(mix(panel, text, 0.7));
    vars["--fg"] = rgbTriplet(text);
    vars["--muted"] = rgbTriplet(muted ?? mix(panel, text, 0.62));
    vars["--scrollbar"] = rgbTriplet(mix(bg, text, 0.18));
    vars["--sidebar-bg"] = withAlpha(t.sidebar, alpha);
    vars["--chat-bg"] = withAlpha(t.chat, alpha);
    vars["--panel-bg"] = withAlpha(t.panel, alpha);
    vars["--line"] = t.border;
    vars["--hover-surface"] = t.hover;
    vars["--selected-surface"] = t.selected;
    vars["--btn-bg"] = t.button;
    vars["--btn-hover"] = blendHex(t.button, lightBg ? "#000000" : "#ffffff", 0.14);
    vars["--accent-1"] = t.primary;
    vars["--accent-2"] = t.secondary;
    vars["--app-bg"] = t.background;
  }
  return vars;
}

/** Legacy export: presets in the old shape, derived from the built-in themes. */
export const CUSTOM_THEME_PRESETS = BUILTIN_THEMES.map((p) => ({
  label: p.name,
  accent: p.tokens.primary,
  bg: p.tokens.background,
  surface: p.tokens.panel,
  text: p.tokens.text,
  light: p.mode === "light"
}));

const THEME_VARS_KEY = "nexus-theme-vars";
const THEME_KEYS_KEY = "nexus-theme-vars-keys";
const LAYOUT_VARS = new Set(["--ui-radius", "--ui-blur"]);

/** Apply (or clear) the live theme palette as CSS variables on <html>. */
export function applyCustomThemeVars(el: HTMLElement, prefs: UiPrefs): void {
  try {
    const prevKeys: string[] = JSON.parse(localStorage.getItem(THEME_KEYS_KEY) || "[]");
    for (const k of prevKeys) el.style.removeProperty(k);
  } catch {
    // ignore
  }
  const vars = buildCustomThemeVars(prefs);
  for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, v);
  el.style.setProperty("--ui-radius", `${prefs.themeTokens.radius}px`);
  el.style.setProperty("--ui-blur", `${prefs.themeTokens.blur}px`);
  try {
    localStorage.setItem(THEME_VARS_KEY, JSON.stringify(vars));
    localStorage.setItem(THEME_KEYS_KEY, JSON.stringify([...Object.keys(vars), ...LAYOUT_VARS]));
  } catch {
    // ignore
  }
  el.dataset.customTheme = prefs.customTheme ? "true" : "false";
  el.dataset.glass = prefs.themeTokens.glass ? "true" : "false";
  el.dataset.density = prefs.themeTokens.density;
  if (prefs.customTheme) {
    const light = isLightHex(prefs.themeTokens.background);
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
  return { ...DEFAULT_UI_PREFS, themeTokens: { ...NEXUS_DARK_TOKENS }, savedThemes: [] };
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

/** Find a theme by id across built-ins and saved themes. */
export function findTheme(prefs: UiPrefs, id: string | null): ThemePreset | null {
  if (!id) return null;
  return (
    BUILTIN_THEMES.find((t) => t.id === id) ??
    prefs.savedThemes.find((t) => t.id === id) ??
    null
  );
}

/** Build the next prefs state with a preset applied (also syncs legacy fields). */
export function withThemePreset(prefs: UiPrefs, preset: ThemePreset): UiPrefs {
  const tokens = sanitizeThemeTokens(preset.tokens, preset.mode === "light" ? NEXUS_LIGHT_TOKENS : NEXUS_DARK_TOKENS);
  return {
    ...prefs,
    customTheme: true,
    customAccent: tokens.primary,
    customBg: tokens.background,
    customSurface: tokens.panel,
    customText: tokens.text,
    themeTokens: tokens,
    activeThemeId: preset.id
  };
}
