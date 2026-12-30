import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import { createClient } from "@/lib/supabase/server";
import { projectDir } from "@/lib/projects";

export const dynamic = "force-dynamic";

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: projects } = await supabase
    .from("projects")
    .select("id, name, description, conversation_id, created_at, updated_at")
    .eq("user_id", user.id)
    .order("updated_at", { ascending: false })
    .limit(200);

  const { data: files } = await supabase
    .from("project_files")
    .select("project_id")
    .eq("user_id", user.id)
    .limit(5000);

  const counts = new Map<string, number>();
  for (const f of files ?? []) {
    const pid = String(f.project_id);
    counts.set(pid, (counts.get(pid) ?? 0) + 1);
  }

  const list = (projects ?? []).map((p) => {
    const dir = projectDir(String(p.id)) ?? null;
    return {
      ...p,
      file_count: counts.get(String(p.id)) ?? 0,
      dir,
      folder: dir ? dir.split(/[\\/]/).pop() ?? null : null
    };
  });

  return NextResponse.json({ projects: list });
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

  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 80) : "Untitled project";
  const description = typeof body.description === "string" ? body.description.trim().slice(0, 300) : "";
  const conversationId = typeof body.conversationId === "string" ? body.conversationId : null;

  const { data, error } = await supabase
    .from("projects")
    .insert({ user_id: user.id, name, description, conversation_id: conversationId })
    .select("*")
    .single();

  if (error || !data) return NextResponse.json({ error: "Failed to create project" }, { status: 500 });

  // A project created from a chat owns that chat from the start.
  if (conversationId) {
    await supabase
      .from("conversations")
      .update({ project_id: String(data.id) })
      .eq("id", conversationId)
      .eq("user_id", user.id);
  }

  // Create the folder named after the project right away so it exists on disk
  // before the first file is written.
  const dir = projectDir(String(data.id));
  if (dir) {
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch {
      // the folder is created lazily on first write
    }
  }
  return NextResponse.json({
    project: { ...data, file_count: 0, dir, folder: dir ? dir.split(/[\\/]/).pop() ?? null : null }
  });
}
