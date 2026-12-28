import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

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
    updates.full_name = body.full_name.trim().slice(0, 100);
  }
  if (typeof body.avatar_url === "string") {
    const url = body.avatar_url.trim();
    if (url && !/^https?:\/\//.test(url)) {
      return NextResponse.json({ error: "Avatar URL must start with http(s)://" }, { status: 400 });
    }
    updates.avatar_url = url.slice(0, 500) || null;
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
