import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const LENGTHS = ["concise", "medium", "detailed"];
const TONES = ["professional", "friendly", "casual", "balanced", "direct"];

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let { data: instructions } = await supabase
    .from("custom_instructions")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();

  if (!instructions) {
    const { data: created } = await supabase
      .from("custom_instructions")
      .insert({ user_id: user.id })
      .select("*")
      .single();
    instructions = created;
  }

  return NextResponse.json({ instructions });
}

export async function PUT(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const about_you = typeof body.about_you === "string" ? body.about_you.slice(0, 8000) : "";
  const response_style = typeof body.response_style === "string" ? body.response_style.slice(0, 8000) : "";
  const response_length = typeof body.response_length === "string" && LENGTHS.includes(body.response_length)
    ? body.response_length
    : "medium";
  const tone = typeof body.tone === "string" && TONES.includes(body.tone) ? body.tone : "balanced";
  const language = typeof body.language === "string" && body.language.trim()
    ? body.language.trim().slice(0, 48)
    : "auto";

  const { data, error } = await supabase
    .from("custom_instructions")
    .upsert(
      { user_id: user.id, about_you, response_style, response_length, tone, language },
      { onConflict: "user_id" }
    )
    .select("*")
    .single();

  if (error || !data) {
    return NextResponse.json({ error: "Failed to save instructions" }, { status: 500 });
  }

  return NextResponse.json({ instructions: data });
}
