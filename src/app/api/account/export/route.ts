import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const [profile, prefs, instructions, favorites, conversations, messages, files] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
    supabase.from("user_preferences").select("*").eq("user_id", user.id).maybeSingle(),
    supabase.from("custom_instructions").select("*").eq("user_id", user.id).maybeSingle(),
    supabase.from("favorite_models").select("*").eq("user_id", user.id),
    supabase.from("conversations").select("*").eq("user_id", user.id).order("created_at"),
    supabase.from("messages").select("*").eq("user_id", user.id).order("created_at"),
    supabase.from("uploaded_files").select("*").eq("user_id", user.id).order("created_at")
  ]);

  const payload = {
    exported_at: new Date().toISOString(),
    account: { id: user.id, email: user.email ?? null },
    profile: profile.data ?? null,
    preferences: prefs.data ?? null,
    custom_instructions: instructions.data ?? null,
    favorite_models: favorites.data ?? [],
    conversations: conversations.data ?? [],
    messages: messages.data ?? [],
    uploaded_files: files.data ?? []
  };

  return new NextResponse(JSON.stringify(payload, null, 2), {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="nexus-ai-export-${new Date().toISOString().slice(0, 10)}.json"`,
      "Cache-Control": "no-store"
    }
  });
}
