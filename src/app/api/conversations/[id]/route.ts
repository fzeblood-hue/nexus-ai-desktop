import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getModel, isValidModel } from "@/lib/validation";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, { params }: Params) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: conversation } = await supabase
    .from("conversations")
    .select("*")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!conversation) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { data: messages } = await supabase
    .from("messages")
    .select("id, role, content, model_id, provider, attachments, created_at")
    .eq("conversation_id", id)
    .eq("user_id", user.id)
    .order("created_at", { ascending: true });

  return NextResponse.json({ conversation, messages: messages ?? [] });
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const updates: Record<string, unknown> = {};
  if (typeof body.title === "string" && body.title.trim()) updates.title = body.title.trim().slice(0, 120);
  if (typeof body.pinned === "boolean") updates.pinned = body.pinned;
  if (typeof body.archived === "boolean") updates.archived = body.archived;
  if (isValidModel(body.model_id)) updates.model_id = body.model_id;
  if ("project_id" in body) {
    const raw = body.project_id;
    if (raw === null || raw === "") {
      updates.project_id = null;
    } else if (typeof raw === "string") {
      const { data: project } = await supabase
        .from("projects")
        .select("id")
        .eq("id", raw)
        .eq("user_id", user.id)
        .maybeSingle();
      if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });
      updates.project_id = raw;
    } else {
      return NextResponse.json({ error: "Invalid project" }, { status: 400 });
    }
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  }

  const { data, error } = await supabase
    .from("conversations")
    .update(updates)
    .eq("id", id)
    .eq("user_id", user.id)
    .select("*")
    .single();

  if (error || !data) return NextResponse.json({ error: "Update failed" }, { status: 500 });
  return NextResponse.json({ conversation: data });
}

/**
 * Append an assistant reply produced locally by the desktop's Ollama runtime.
 * Only local `ollama:*` models may be persisted this way — everything else is
 * generated and saved server-side by /api/chat.
 */
export async function POST(request: NextRequest, { params }: Params) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const content = typeof body.content === "string" ? body.content : "";
  const modelId = body.modelId;
  if (!content.trim() || content.length > 400_000) {
    return NextResponse.json({ error: "Invalid content" }, { status: 400 });
  }
  if (!isValidModel(modelId)) return NextResponse.json({ error: "Unknown model" }, { status: 400 });
  const def = getModel(modelId)!;
  if (def.provider !== "ollama") {
    return NextResponse.json({ error: "Only local Ollama replies can be appended directly" }, { status: 400 });
  }

  const { data: convo } = await supabase
    .from("conversations")
    .select("id")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!convo) return NextResponse.json({ error: "Conversation not found" }, { status: 404 });

  const meta = body.meta && typeof body.meta === "object" ? body.meta : {};
  const { data: saved, error } = await supabase
    .from("messages")
    .insert({
      conversation_id: id,
      user_id: user.id,
      role: "assistant",
      content,
      model_id: def.id,
      provider: def.provider,
      tokens_used: typeof body.tokens === "number" && Number.isFinite(body.tokens) ? Math.floor(body.tokens) : null,
      attachments: [{ type: "meta", ...meta }]
    })
    .select("id, role, content, created_at")
    .single();
  if (error || !saved) return NextResponse.json({ error: "Failed to save reply" }, { status: 500 });

  await supabase
    .from("conversations")
    .update({ model_id: def.id, provider: def.provider, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", user.id);

  return NextResponse.json({ message: saved });
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { error } = await supabase
    .from("conversations")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) return NextResponse.json({ error: "Delete failed" }, { status: 500 });
  return NextResponse.json({ ok: true });
}
