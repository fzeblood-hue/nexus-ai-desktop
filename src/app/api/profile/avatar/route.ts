import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/rate-limit";
import { MAX_AVATAR_BYTES, validateAvatarBytes } from "@/lib/file-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Upload a profile picture (PNG, JPG, WebP, or animated GIF accepted). */
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const rl = rateLimit(`avatar:${user.id}`, 10, 60_000);
  if (!rl.allowed) return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Invalid form data" }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No image provided" }, { status: 400 });
  }
  if (file.size <= 0) return NextResponse.json({ error: "Empty file" }, { status: 400 });
  if (file.size > MAX_AVATAR_BYTES) {
    return NextResponse.json({ error: "Profile picture must be 3 MB or smaller" }, { status: 400 });
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  const check = validateAvatarBytes(bytes);
  if (!check.ok || !check.mime) {
    return NextResponse.json({ error: check.reason || "Unsupported image" }, { status: 400 });
  }

  const dataUrl = `data:${check.mime};base64,${bytes.toString("base64")}`;

  const { data: existing } = await supabase
    .from("profiles")
    .select("id")
    .eq("id", user.id)
    .maybeSingle();

  let saved;
  if (existing) {
    const { data, error } = await supabase
      .from("profiles")
      .update({ avatar_url: dataUrl })
      .eq("id", user.id)
      .select("*")
      .single();
    if (error || !data) return NextResponse.json({ error: "Failed to save profile picture" }, { status: 500 });
    saved = data;
  } else {
    const { data, error } = await supabase
      .from("profiles")
      .insert({ id: user.id, full_name: "", avatar_url: dataUrl })
      .select("*")
      .single();
    if (error || !data) return NextResponse.json({ error: "Failed to save profile picture" }, { status: 500 });
    saved = data;
  }

  return NextResponse.json({ profile: saved });
}

/** Remove the profile picture. */
export async function DELETE() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data, error } = await supabase
    .from("profiles")
    .update({ avatar_url: null })
    .eq("id", user.id)
    .select("*")
    .maybeSingle();
  if (error) return NextResponse.json({ error: "Failed to remove profile picture" }, { status: 500 });
  return NextResponse.json({ profile: data });
}
