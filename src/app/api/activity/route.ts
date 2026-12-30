import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ACTIVITY_DEFAULT_LIMIT, buildActivityFeed } from "@/lib/activity";

export const dynamic = "force-dynamic";

/**
 * GET /api/activity
 *
 * Read-only aggregation for the Activity panel. Only SELECTs run here: the
 * panel is a view over existing workspace rows and never writes, migrates or
 * replaces the chat database.
 */
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const rawLimit = Number(new URL(request.url).searchParams.get("limit"));
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(Math.floor(rawLimit), 500)
      : ACTIVITY_DEFAULT_LIMIT;

  const [conversations, messages, projects, files, revisions, builds, checks] = await Promise.all([
    supabase
      .from("conversations")
      .select("id, title, model_id, provider, project_id, archived, created_at, updated_at, user_id")
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false })
      .limit(500),
    supabase
      .from("messages")
      .select("id, conversation_id, role, created_at, user_id")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(5000),
    supabase
      .from("projects")
      .select("id, name, description, conversation_id, created_at, updated_at, user_id")
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false })
      .limit(500),
    supabase
      .from("project_files")
      .select("id, project_id, user_id")
      .eq("user_id", user.id)
      .limit(5000),
    supabase
      .from("project_revisions")
      .select("id, project_id, revision, label, kind, created_at, user_id")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(500),
    supabase
      .from("project_builds")
      .select("id, project_id, command, exit_code, ok, duration_ms, created_at, user_id")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(500),
    supabase
      .from("model_capability_checks")
      .select("id, model_id, status, report, tested_at, updated_at, created_at, user_id")
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false })
      .limit(200)
  ]);

  const data = buildActivityFeed(
    {
      conversations: conversations.data ?? [],
      messages: messages.data ?? [],
      projects: projects.data ?? [],
      project_files: files.data ?? [],
      project_revisions: revisions.data ?? [],
      project_builds: builds.data ?? [],
      model_capability_checks: checks.data ?? []
    },
    limit
  );

  return NextResponse.json({ ...data, generatedAt: new Date().toISOString() });
}
