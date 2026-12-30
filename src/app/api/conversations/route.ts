import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isValidModel } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data, error } = await supabase
    .from("conversations")
    .select("id, title, model_id, provider, pinned, archived, project_id, created_at, updated_at")
    .eq("user_id", user.id)
    .order("updated_at", { ascending: false })
    .limit(200);

  if (error) return NextResponse.json({ error: "Failed to load conversations" }, { status: 500 });
  // Normalize old rows created before chats could be filed into projects.
  const conversations = (data ?? []).map((c) => {
    const row = c as { project_id?: string | null; archived?: boolean };
    return { ...c, project_id: row.project_id ?? null, archived: row.archived === true };
  });
  return NextResponse.json({ conversations });
}

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: Record<string, unknown> = {};
  try {
    body = await request.json();
  } catch {
    // empty body allowed
  }

  const model = isValidModel(body.model) ? body.model : "gpt-4o";
  const title = typeof body.title === "string" && body.title.trim() ? body.title.trim().slice(0, 120) : "New chat";
  const provider = typeof body.provider === "string" ? body.provider : "openai";

  const { data, error } = await supabase
    .from("conversations")
    .insert({ user_id: user.id, title, model_id: model, provider, project_id: null })
    .select("*")
    .single();

  if (error || !data) return NextResponse.json({ error: "Failed to create conversation" }, { status: 500 });
  return NextResponse.json({ conversation: data });
}
