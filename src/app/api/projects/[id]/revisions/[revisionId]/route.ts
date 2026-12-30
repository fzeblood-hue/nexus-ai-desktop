import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getProjectRevision, restoreProjectRevision } from "@/lib/project-server";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; revisionId: string }> };

async function authorize(id: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  const { data: project } = await supabase
    .from("projects")
    .select("id")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!project) return { error: NextResponse.json({ error: "Project not found" }, { status: 404 }) };
  return { supabase, user };
}

export async function GET(_request: NextRequest, { params }: Params) {
  const { id, revisionId } = await params;
  const auth = await authorize(id);
  if ("error" in auth) return auth.error;
  const rev = await getProjectRevision(auth.supabase, auth.user!.id, id, revisionId);
  if (!rev) return NextResponse.json({ error: "Revision not found" }, { status: 404 });
  return NextResponse.json({ revision: rev });
}

/** Restore the project files to this revision (the restore is saved as a new revision). */
export async function POST(_request: NextRequest, { params }: Params) {
  const { id, revisionId } = await params;
  const auth = await authorize(id);
  if ("error" in auth) return auth.error;
  const result = await restoreProjectRevision(auth.supabase, auth.user!.id, id, revisionId);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json(result);
}
