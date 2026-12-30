import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getModel, isValidModel } from "@/lib/validation";

export const dynamic = "force-dynamic";

const THEMES = ["dark", "light", "system"];

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let { data: prefs } = await supabase
    .from("user_preferences")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();

  if (!prefs) {
    const { data: created } = await supabase
      .from("user_preferences")
      .insert({ user_id: user.id })
      .select("*")
      .single();
    prefs = created;
  }

  return NextResponse.json({ preferences: prefs });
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

  if (body.default_model_id !== undefined) {
    if (body.default_model_id === null || body.default_model_id === "") {
      updates.default_model_id = null;
      updates.default_provider = null;
    } else if (isValidModel(body.default_model_id)) {
      const def = getModel(body.default_model_id)!;
      updates.default_model_id = def.id;
      updates.default_provider = def.provider;
    } else {
      return NextResponse.json({ error: "Unknown model" }, { status: 400 });
    }
  }

  if (typeof body.theme === "string") {
    if (!THEMES.includes(body.theme)) {
      return NextResponse.json({ error: "Invalid theme" }, { status: 400 });
    }
    updates.theme = body.theme;
  }

  if (body.default_thinking !== undefined) {
    const allowed = ["low", "medium", "high"];
    if (body.default_thinking === null || body.default_thinking === "") {
      updates.default_thinking = null;
    } else if (typeof body.default_thinking === "string" && allowed.includes(body.default_thinking)) {
      updates.default_thinking = body.default_thinking;
    } else {
      return NextResponse.json({ error: "Invalid thinking level" }, { status: 400 });
    }
  }

  if (typeof body.free_mode === "boolean") {
    updates.free_mode = body.free_mode;
  }
  if (typeof body.auto_free_select === "boolean") {
    updates.auto_free_select = body.auto_free_select;
  }
  for (const key of ["free_model_preference", "local_model_preference"] as const) {
    if (body[key] !== undefined) {
      const v = body[key];
      if (v === null || v === "") {
        updates[key] = null;
      } else if (typeof v === "string" && v.length <= 160) {
        const trimmed = v.trim();
        if (!trimmed) updates[key] = null;
        else if (key === "local_model_preference") {
          // Accept either a bare Ollama tag or a full ollama:<tag> model id.
          const tag = trimmed.startsWith("ollama:") ? trimmed.slice(7) : trimmed;
          updates[key] = tag;
        } else {
          updates[key] = isValidModel(trimmed) ? trimmed : null;
        }
      } else {
        return NextResponse.json({ error: `Invalid ${key}` }, { status: 400 });
      }
    }
  }

  if (typeof body.email_notifications === "boolean") {
    updates.email_notifications = body.email_notifications;
  }
  if (typeof body.product_updates === "boolean") {
    updates.product_updates = body.product_updates;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  }

  // Upsert so a missing row never blocks a save.
  const { data, error } = await supabase
    .from("user_preferences")
    .upsert({ user_id: user.id, ...updates }, { onConflict: "user_id" })
    .select("*")
    .single();

  if (error || !data) {
    return NextResponse.json({ error: "Failed to update preferences" }, { status: 500 });
  }

  return NextResponse.json({ preferences: data });
}
