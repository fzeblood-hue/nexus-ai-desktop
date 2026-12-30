import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { deleteProjectFile, writeProjectFile } from "@/lib/projects";
import { captureProjectRevision } from "@/lib/project-server";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Params) {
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

  let body: Record<string, unknown> = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const written = writeProjectFile(id, String(body.path ?? ""), typeof body.content === "string" ? body.content : "");
  if (!written.ok) return NextResponse.json({ error: written.error }, { status: 400 });

  const { data: existing } = await supabase
    .from("project_files")
    .select("id")
    .eq("project_id", id)
    .eq("user_id", user.id)
    .eq("path", written.path)
    .maybeSingle();

  if (existing) {
    await supabase
      .from("project_files")
      .update({ size: written.size })
      .eq("id", existing.id)
      .eq("user_id", user.id);
  } else {
    await supabase.from("project_files").insert({
      project_id: id,
      user_id: user.id,
      path: written.path,
      size: written.size
    });
  }
  await supabase
    .from("projects")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", user.id);
  const revision = await captureProjectRevision(supabase, user.id, id, {
    label: typeof body.label === "string" && body.label.trim() ? body.label : `Saved ${written.path}`,
    kind: "save"
  });

  return NextResponse.json({
    file: { path: written.path, size: written.size },
    revision: revision?.revision ?? null
  });
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const rel = request.nextUrl.searchParams.get("path") ?? "";
  const { data: project } = await supabase
    .from("projects")
    .select("id")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });

  const deleted = deleteProjectFile(id, rel);
  await supabase
    .from("project_files")
    .delete()
    .eq("project_id", id)
    .eq("user_id", user.id)
    .eq("path", rel);
  if (deleted) {
    await captureProjectRevision(supabase, user.id, id, { label: `Deleted ${rel}`, kind: "delete" });
  }

  return NextResponse.json({ ok: deleted });
}
