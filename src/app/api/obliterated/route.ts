import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { sanitizeSavedThemes, sanitizeThemeTokens } from "@/lib/ui-prefs";

export const dynamic = "force-dynamic";

const FINISHES = ["flat", "glass", "keycap", "well", "soft"];
const DOCKS = ["split", "tray"];
const ACCENTS = ["violet", "ember", "emerald", "ocean", "rose", "mono"];
const FONTS = ["inter", "grotesk", "mono"];
const TAB_MODES = ["auth_incognito", "all_incognito", "normal"];
const BROWSERS = ["system", "chrome", "edge", "brave", "firefox", "opera", "vivaldi", "arc", "zen"];

const DEFAULTS = {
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
  custom_text: "#eceae5",
  theme_tokens: null,
  saved_themes: []
};

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

const TABLE = "obliterated_settings";

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let { data: row } = await supabase.from(TABLE).select("*").eq("user_id", user.id).maybeSingle();
  if (!row) {
    const { data: created } = await supabase
      .from(TABLE)
      .insert({ user_id: user.id, ...DEFAULTS })
      .select("*")
      .single();
    row = created;
  }

  return NextResponse.json({ settings: row ?? { user_id: user.id, ...DEFAULTS } });
}

export async function PATCH(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const updates: Record<string, unknown> = {};

  if (body.button_finish !== undefined) {
    if (typeof body.button_finish !== "string" || !FINISHES.includes(body.button_finish)) {
      return NextResponse.json({ error: "Invalid button finish" }, { status: 400 });
    }
    updates.button_finish = body.button_finish;
  }
  if (body.dock_placement !== undefined) {
    if (typeof body.dock_placement !== "string" || !DOCKS.includes(body.dock_placement)) {
      return NextResponse.json({ error: "Invalid dock placement" }, { status: 400 });
    }
    updates.dock_placement = body.dock_placement;
  }
  if (body.accent !== undefined) {
    if (typeof body.accent !== "string" || !ACCENTS.includes(body.accent)) {
      return NextResponse.json({ error: "Invalid accent theme" }, { status: 400 });
    }
    updates.accent = body.accent;
  }
  if (body.font !== undefined) {
    if (typeof body.font !== "string" || !FONTS.includes(body.font)) {
      return NextResponse.json({ error: "Invalid font" }, { status: 400 });
    }
    updates.font = body.font;
  }
  if (body.sounds_enabled !== undefined) {
    if (typeof body.sounds_enabled !== "boolean") {
      return NextResponse.json({ error: "sounds_enabled must be boolean" }, { status: 400 });
    }
    updates.sounds_enabled = body.sounds_enabled;
  }
  if (body.sound_volume !== undefined) {
    if (typeof body.sound_volume !== "number" || !Number.isFinite(body.sound_volume)) {
      return NextResponse.json({ error: "sound_volume must be a number" }, { status: 400 });
    }
    updates.sound_volume = Math.min(1, Math.max(0, body.sound_volume));
  }
  if (body.tab_mode !== undefined) {
    if (typeof body.tab_mode !== "string" || !TAB_MODES.includes(body.tab_mode)) {
      return NextResponse.json({ error: "Invalid tab mode" }, { status: 400 });
    }
    updates.tab_mode = body.tab_mode;
  }
  if (body.preferred_browser !== undefined) {
    if (typeof body.preferred_browser !== "string" || !BROWSERS.includes(body.preferred_browser)) {
      return NextResponse.json({ error: "Invalid browser" }, { status: 400 });
    }
    updates.preferred_browser = body.preferred_browser;
  }
  if (body.network_shield !== undefined) {
    if (typeof body.network_shield !== "boolean") {
      return NextResponse.json({ error: "network_shield must be boolean" }, { status: 400 });
    }
    updates.network_shield = body.network_shield;
  }
  if (body.custom_theme !== undefined) {
    if (typeof body.custom_theme !== "boolean") {
      return NextResponse.json({ error: "custom_theme must be boolean" }, { status: 400 });
    }
    updates.custom_theme = body.custom_theme;
  }
  if (body.custom_accent !== undefined) {
    if (typeof body.custom_accent !== "string" || !HEX_RE.test(body.custom_accent)) {
      return NextResponse.json({ error: "custom_accent must be a #rrggbb colour" }, { status: 400 });
    }
    updates.custom_accent = body.custom_accent.toLowerCase();
  }
  if (body.custom_bg !== undefined) {
    if (typeof body.custom_bg !== "string" || !HEX_RE.test(body.custom_bg)) {
      return NextResponse.json({ error: "custom_bg must be a #rrggbb colour" }, { status: 400 });
    }
    updates.custom_bg = body.custom_bg.toLowerCase();
  }
  if (body.custom_surface !== undefined) {
    if (typeof body.custom_surface !== "string" || !HEX_RE.test(body.custom_surface)) {
      return NextResponse.json({ error: "custom_surface must be a #rrggbb colour" }, { status: 400 });
    }
    updates.custom_surface = body.custom_surface.toLowerCase();
  }
  if (body.custom_text !== undefined) {
    if (typeof body.custom_text !== "string" || !HEX_RE.test(body.custom_text)) {
      return NextResponse.json({ error: "custom_text must be a #rrggbb colour" }, { status: 400 });
    }
    updates.custom_text = body.custom_text.toLowerCase();
  }

  if (body.theme_tokens !== undefined) {
    if (!body.theme_tokens || typeof body.theme_tokens !== "object" || Array.isArray(body.theme_tokens)) {
      return NextResponse.json({ error: "theme_tokens must be an object" }, { status: 400 });
    }
    updates.theme_tokens = sanitizeThemeTokens(body.theme_tokens);
  }
  if (body.saved_themes !== undefined) {
    if (!Array.isArray(body.saved_themes)) {
      return NextResponse.json({ error: "saved_themes must be an array" }, { status: 400 });
    }
    updates.saved_themes = sanitizeSavedThemes(body.saved_themes);
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  }

  const { data, error } = await supabase
    .from(TABLE)
    .upsert({ user_id: user.id, ...updates }, { onConflict: "user_id" })
    .select("*")
    .single();

  if (error || !data) {
    return NextResponse.json({ error: "Failed to save settings" }, { status: 500 });
  }

  return NextResponse.json({ settings: data });
}
