import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import { createClient } from "@/lib/supabase/server";
import { projectDir } from "@/lib/projects";
import { runProjectShell } from "@/lib/project-runner";
import { captureProjectRevision, listProjectBuilds, recordProjectBuild } from "@/lib/project-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Params = { params: Promise<{ id: string }> };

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

/** GET — recent build/terminal history for the project. */
export async function GET(_request: NextRequest, { params }: Params) {
  const { id } = await params;
  const auth = await authorize(id);
  if ("error" in auth) return auth.error;
  const builds = await listProjectBuilds(auth.supabase, auth.user!.id, id, 40);
  return NextResponse.json({ builds });
}

/** POST { command, cwd?, timeoutMs?, label? } — run in the project folder, record the build. */
export async function POST(request: NextRequest, { params }: Params) {
  const { id } = await params;
  if (process.env.NEXUS_ENABLE_PROJECT_COMMANDS === "0") {
    return NextResponse.json({ ok: false, error: "Project commands are disabled on this server." }, { status: 403 });
  }
  const auth = await authorize(id);
  if ("error" in auth) return auth.error;

  let body: Record<string, unknown> = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const command = typeof body.command === "string" ? body.command.trim().slice(0, 2000) : "";
  if (!command) return NextResponse.json({ ok: false, error: "Missing command" }, { status: 400 });
  const dir = projectDir(id);
  if (!dir || !fs.existsSync(dir)) {
    return NextResponse.json({ ok: false, error: "Project folder does not exist yet." }, { status: 400 });
  }
  const cwdRel = typeof body.cwd === "string" ? body.cwd.trim() : "";
  const rawTimeout = typeof body.timeoutMs === "number" ? body.timeoutMs : 60_000;
  const timeoutMs = Math.max(1_000, Math.min(120_000, rawTimeout));

  const started = Date.now();
  const result = await runProjectShell(dir, command, cwdRel, timeoutMs);
  const durationMs = Date.now() - started;
  await recordProjectBuild(auth.supabase, auth.user!.id, id, {
    command,
    exitCode: result.exitCode,
    ok: result.ok,
    stdout: result.stdout,
    stderr: result.stderr || result.error || "",
    durationMs
  });
  let revision: number | null = null;
  if (result.ok && /(^|\s)(npm|pnpm|yarn)\s+(run\s+)?(build|install|ci|add)\b|(^|\s)(tsc|vite\s+build|next\s+build|webpack|make|build)\b/i.test(command)) {
    const rev = await captureProjectRevision(auth.supabase, auth.user!.id, id, {
      label: `After: ${command}`.slice(0, 120),
      kind: "build"
    });
    revision = rev?.revision ?? null;
  }
  return NextResponse.json({ ...result, durationMs, revision });
}
