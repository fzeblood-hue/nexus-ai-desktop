import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  MAX_FILES_PER_PROJECT,
  extractProjectFiles,
  writeProjectFile
} from "@/lib/projects";
import { captureProjectRevision } from "@/lib/project-server";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * POST { text: string } — extract every fenced code block from an assistant reply
 * and write it into data/projects/<id>/<path>. Called by the chat UI right after
 * a response finishes when a project is attached.
 */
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
  const text = typeof body.text === "string" ? body.text : "";
  const extracted = extractProjectFiles(text);
  if (extracted.length === 0) return NextResponse.json({ saved: [], count: 0 });

  const { data: existingRows } = await supabase
    .from("project_files")
    .select("id, path")
    .eq("project_id", id)
    .eq("user_id", user.id);
  const existingByPath = new Map<string, string>();
  for (const r of existingRows ?? []) existingByPath.set(String(r.path), String(r.id));

  const room = Math.max(0, MAX_FILES_PER_PROJECT - existingByPath.size);
  const saved: { path: string; size: number }[] = [];
  const rejected: { path: string; error: string }[] = [];

  for (const file of extracted.slice(0, room)) {
    const written = writeProjectFile(id, file.path, file.content);
    if (!written.ok) {
      rejected.push({ path: file.path, error: written.error });
      continue;
    }
    const existingId = existingByPath.get(written.path);
    if (existingId) {
      await supabase
        .from("project_files")
        .update({ size: written.size })
        .eq("id", existingId)
        .eq("user_id", user.id);
    } else {
      const { data: inserted } = await supabase
        .from("project_files")
        .insert({ project_id: id, user_id: user.id, path: written.path, size: written.size })
        .select("id")
        .single();
      if (inserted) existingByPath.set(written.path, String(inserted.id));
    }
    saved.push({ path: written.path, size: written.size });
  }

  let revision: number | null = null;
  if (saved.length > 0) {
    await supabase
      .from("projects")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("user_id", user.id);
    const rev = await captureProjectRevision(supabase, user.id, id, {
      label: `AI saved ${saved.length} file${saved.length === 1 ? "" : "s"}`,
      kind: "sync"
    });
    revision = rev?.revision ?? null;
  }

  return NextResponse.json({ saved, count: saved.length, rejected, revision });
}
