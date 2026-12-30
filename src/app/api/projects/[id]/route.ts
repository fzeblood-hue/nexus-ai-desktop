import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { projectDir, readProjectFile, removeProjectDir } from "@/lib/projects";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, { params }: Params) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: project } = await supabase
    .from("projects")
    .select("*")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });

  const { data: rows } = await supabase
    .from("project_files")
    .select("path, size, updated_at, created_at")
    .eq("project_id", id)
    .eq("user_id", user.id)
    .order("path", { ascending: true });

  const files = (rows ?? []).map((r) => ({
    path: String(r.path),
    size: Number(r.size ?? 0),
    updated_at: r.updated_at ?? r.created_at ?? null,
    content: readProjectFile(id, String(r.path))
  }));

  return NextResponse.json({ project: { ...project, dir: projectDir(id) ?? null }, files });
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: Record<string, unknown> = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const updates: Record<string, unknown> = {};

  if (body.name !== undefined) {
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";
    if (!name) return NextResponse.json({ error: "Name is required" }, { status: 400 });
    updates.name = name;
  }
  if (body.description !== undefined) {
    updates.description = typeof body.description === "string" ? body.description.trim().slice(0, 300) : "";
  }
  if (body.settings !== undefined) {
    if (!body.settings || typeof body.settings !== "object" || Array.isArray(body.settings)) {
      return NextResponse.json({ error: "settings must be an object" }, { status: 400 });
    }
    const raw = body.settings as Record<string, unknown>;
    const settings: Record<string, string> = {};
    for (const key of ["startCommand", "buildCommand", "testCommand", "installCommand", "previewPath", "framework"]) {
      if (typeof raw[key] === "string") settings[key] = raw[key].trim().slice(0, 300);
    }
    updates.settings = settings;
  }
  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  }

  const { data, error } = await supabase
    .from("projects")
    .update(updates)
    .eq("id", id)
    .eq("user_id", user.id)
    .select("*")
    .single();
  if (error || !data) return NextResponse.json({ error: "Update failed" }, { status: 500 });
  return NextResponse.json({ project: data });
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: project } = await supabase
    .from("projects")
    .select("id")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });

  // Chats in this project go back to plain history instead of dangling.
  await supabase
    .from("conversations")
    .update({ project_id: null })
    .eq("user_id", user.id)
    .eq("project_id", id);
  await supabase.from("project_files").delete().eq("project_id", id).eq("user_id", user.id);
  await supabase.from("project_revisions").delete().eq("project_id", id).eq("user_id", user.id);
  await supabase.from("project_builds").delete().eq("project_id", id).eq("user_id", user.id);
  await supabase.from("projects").delete().eq("id", id).eq("user_id", user.id);
  removeProjectDir(id);
  return NextResponse.json({ ok: true });
}
