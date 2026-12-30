import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { captureProjectRevision, listProjectRevisions } from "@/lib/project-server";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Params) {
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

  const limit = Number(request.nextUrl.searchParams.get("limit") ?? 60);
  const revisions = await listProjectRevisions(supabase, user.id, id, Number.isFinite(limit) ? limit : 60);
  return NextResponse.json({ revisions });
}

/** Manually snapshot the current project files. */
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
    // empty body is fine
  }
  const label = typeof body.label === "string" ? body.label.trim().slice(0, 120) : "";
  const revision = await captureProjectRevision(supabase, user.id, id, {
    label: label || "Manual snapshot",
    kind: "manual"
  });
  if (!revision) return NextResponse.json({ error: "Could not save revision" }, { status: 500 });
  return NextResponse.json({ revision });
}
