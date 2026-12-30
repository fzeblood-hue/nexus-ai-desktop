import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@/lib/supabase/server";
import { projectDir, safeRelPath } from "@/lib/projects";
import { projectContentType } from "@/lib/project-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Params = { params: Promise<{ id: string; path?: string[] }> };

function pickEntry(files: string[], preferred?: string): string | null {
  if (preferred) {
    const wanted = safeRelPath(preferred);
    if (wanted && files.includes(wanted)) return wanted;
  }
  const html = files.filter((f) => /\.(html?|htm)$/i.test(f));
  return (
    html.find((f) => f.toLowerCase() === "index.html") ??
    html.find((f) => f.toLowerCase().endsWith("/index.html")) ??
    html[0] ??
    null
  );
}

/**
 * Serve a project's real files so live previews can load multi-file apps
 * (HTML + CSS + JS + images) with working relative URLs. Account-scoped:
 * only the project's owner can fetch its files.
 */
export async function GET(request: NextRequest, { params }: Params) {
  const { id, path: segments = [] } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: project } = await supabase
    .from("projects")
    .select("id, settings")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });

  const dir = projectDir(id);
  if (!dir) return NextResponse.json({ error: "Project folder unavailable" }, { status: 404 });
  const root = path.resolve(dir);
  if (!fs.existsSync(root)) return NextResponse.json({ error: "Project folder does not exist yet" }, { status: 404 });

  const requested = segments.join("/");
  let rel = requested;

  if (!rel) {
    const settings = (project.settings && typeof project.settings === "object" ? project.settings : {}) as Record<string, unknown>;
    const { data: rows } = await supabase
      .from("project_files")
      .select("path")
      .eq("project_id", id)
      .eq("user_id", user.id)
      .limit(300);
    const entry = pickEntry((rows ?? []).map((r) => String(r.path)), typeof settings.previewPath === "string" ? settings.previewPath : undefined);
    if (!entry) {
      return new NextResponse(
        "<!doctype html><meta charset=utf-8><title>No preview yet</title><body style=\"font-family:system-ui;background:#0b0a12;color:#e5e7eb;display:grid;place-items:center;height:100vh;margin:0\"><div style=\"text-align:center\"><p style=\"font-size:15px\">No HTML entry file in this project yet.</p><p style=\"color:#9ca3af;font-size:12px\">Ask the AI to build the app, or create index.html in the workspace.</p></div></body>",
        { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } }
      );
    }
    rel = entry;
  }

  // "/" or a directory path resolves to its index.html.
  const safe = safeRelPath(rel.replace(/\/+$/, ""));
  if (!safe) return NextResponse.json({ error: "Invalid path" }, { status: 400 });
  let full = path.resolve(root, safe);
  let resolvedRel = safe;

  if (!fs.existsSync(full) && !path.extname(safe)) {
    const htmlCandidate = path.resolve(root, `${safe}.html`);
    if (fs.existsSync(htmlCandidate)) {
      full = htmlCandidate;
      resolvedRel = `${safe}.html`;
    }
  }
  try {
    if (fs.existsSync(full) && fs.statSync(full).isDirectory()) {
      const idx = path.join(full, "index.html");
      if (fs.existsSync(idx)) {
        full = idx;
        resolvedRel = `${resolvedRel}/index.html`;
      }
    }
  } catch {
    // fall through to 404
  }

  if (full !== root && !full.startsWith(root + path.sep)) {
    return NextResponse.json({ error: "Path is outside the project folder" }, { status: 400 });
  }
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }

  const stat = fs.statSync(full);
  if (stat.size > 8 * 1024 * 1024) return NextResponse.json({ error: "File too large" }, { status: 413 });

  const raw = fs.readFileSync(full);
  const contentType = projectContentType(resolvedRel);
  const headers: Record<string, string> = {
    "Content-Type": contentType,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  };

  if (contentType.startsWith("text/html")) {
    const slash = resolvedRel.lastIndexOf("/");
    const dirPrefix = slash >= 0 ? `${resolvedRel.slice(0, slash + 1)}` : "";
    const baseHref = `/api/projects/${encodeURIComponent(id)}/preview/${dirPrefix}`;
    let html = raw.toString("utf-8");
    const baseTag = `<base href="${baseHref}">`;
    if (/<base[\s>]/i.test(html)) {
      html = html.replace(/<base[^>]*>/i, baseTag);
    } else if (/<head[^>]*>/i.test(html)) {
      html = html.replace(/<head[^>]*>/i, (m) => `${m}\n${baseTag}`);
    } else {
      html = `${baseTag}\n${html}`;
    }
    return new NextResponse(html, { status: 200, headers });
  }

  return new NextResponse(new Uint8Array(raw), { status: 200, headers });
}
