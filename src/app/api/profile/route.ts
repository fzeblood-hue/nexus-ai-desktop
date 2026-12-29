import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isValidAvatarDataUrl } from "@/lib/file-validation";
import { normalizeName } from "@/lib/sanitize";

export const dynamic = "force-dynamic";

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (!profile) {
    const { data: created } = await supabase
      .from("profiles")
      .insert({ id: user.id, email: user.email ?? null, full_name: "" })
      .select("*")
      .single();
    profile = created;
  }

  return NextResponse.json({ profile, email: user.email ?? null });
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
  if (typeof body.full_name === "string") {
    updates.full_name = normalizeName(body.full_name);
  }
  if (typeof body.avatar_url === "string") {
    const url = body.avatar_url.trim();
    if (!url) {
      updates.avatar_url = null;
    } else if (url.startsWith("data:")) {
      if (!isValidAvatarDataUrl(url)) {
        return NextResponse.json({ error: "Uploaded image is not a valid PNG, JPG, WebP, or GIF" }, { status: 400 });
      }
      updates.avatar_url = url;
    } else {
      if (url.length > 500) {
        return NextResponse.json({ error: "Avatar URL is too long" }, { status: 400 });
      }
      let parsed: URL;
      try {
        parsed = new URL(url);
      } catch {
        return NextResponse.json({ error: "Avatar URL must start with http(s)://" }, { status: 400 });
      }
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return NextResponse.json({ error: "Avatar URL must start with http(s)://" }, { status: 400 });
      }
      if (parsed.username || parsed.password) {
        return NextResponse.json({ error: "Avatar URL must not contain credentials" }, { status: 400 });
      }
      updates.avatar_url = parsed.toString();
    }
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  }

  const { data, error } = await supabase
    .from("profiles")
    .update(updates)
    .eq("id", user.id)
    .select("*")
    .single();

  if (error || !data) {
    return NextResponse.json({ error: "Failed to update profile" }, { status: 500 });
  }

  if (typeof updates.full_name === "string") {
    await supabase.auth.updateUser({ data: { full_name: updates.full_name } });
  }

  return NextResponse.json({ profile: data });
}
