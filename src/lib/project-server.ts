import fs from "node:fs";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  MAX_FILES_PER_PROJECT,
  deleteProjectFile,
  projectDir,
  readProjectFile,
  safeRelPath,
  writeProjectFile
} from "@/lib/projects";

/**
 * Server-side project versioning + build history helpers. Every snapshot holds
 * the full text of the project's files so an overwritten file can always be
 * recovered, viewed, compared and restored.
 */

export interface SnapshotFile {
  path: string;
  content: string;
  size: number;
}

export interface RevisionRow {
  id: string;
  project_id: string;
  user_id: string;
  revision: number;
  label: string;
  kind: string;
  snapshot: { files: SnapshotFile[]; truncated?: boolean };
  created_at: string;
}

/** Cap the stored snapshot so huge binary-ish files cannot bloat the database. */
const MAX_SNAPSHOT_BYTES = 3 * 1024 * 1024;
const MAX_SNAPSHOT_FILES = 120;

export async function captureProjectRevision(
  supabase: SupabaseClient,
  userId: string,
  projectId: string,
  opts: { label?: string; kind?: string } = {}
): Promise<{ id: string; revision: number; label: string; kind: string; fileCount: number; created_at: string } | null> {
  const { data: rows } = await supabase
    .from("project_files")
    .select("path")
    .eq("project_id", projectId)
    .eq("user_id", userId)
    .order("path", { ascending: true })
    .limit(MAX_FILES_PER_PROJECT);

  const files: SnapshotFile[] = [];
  let bytes = 0;
  let truncated = false;
  for (const r of rows ?? []) {
    if (files.length >= MAX_SNAPSHOT_FILES) {
      truncated = true;
      break;
    }
    const rel = String(r.path);
    const content = readProjectFile(projectId, rel);
    if (content === null) continue;
    const size = Buffer.byteLength(content, "utf-8");
    if (bytes + size > MAX_SNAPSHOT_BYTES) {
      truncated = true;
      continue;
    }
    bytes += size;
    files.push({ path: rel, content, size });
  }

  const { data: last } = await supabase
    .from("project_revisions")
    .select("revision")
    .eq("project_id", projectId)
    .eq("user_id", userId)
    .order("revision", { ascending: false })
    .limit(1)
    .maybeSingle();
  const revision = Number(last?.revision ?? 0) + 1;

  const { data, error } = await supabase
    .from("project_revisions")
    .insert({
      project_id: projectId,
      user_id: userId,
      revision,
      label: (opts.label ?? "").trim().slice(0, 120) || `Revision ${revision}`,
      kind: (opts.kind ?? "save").slice(0, 32),
      snapshot: { files, truncated }
    })
    .select("id, revision, label, kind, created_at")
    .single();

  if (error || !data) return null;
  return {
    id: String(data.id),
    revision: Number(data.revision),
    label: String(data.label),
    kind: String(data.kind),
    fileCount: files.length,
    created_at: String(data.created_at)
  };
}

export async function listProjectRevisions(
  supabase: SupabaseClient,
  userId: string,
  projectId: string,
  limit = 60
): Promise<Omit<RevisionRow, "snapshot" | "project_id" | "user_id">[] & { fileCount?: number }[]> {
  const { data } = await supabase
    .from("project_revisions")
    .select("id, revision, label, kind, created_at, snapshot")
    .eq("project_id", projectId)
    .eq("user_id", userId)
    .order("revision", { ascending: false })
    .limit(Math.min(200, Math.max(1, limit)));
  return (data ?? []).map((r) => {
    const snap = (r.snapshot && typeof r.snapshot === "object" ? r.snapshot : {}) as { files?: unknown[] };
    return {
      id: String(r.id),
      revision: Number(r.revision),
      label: String(r.label ?? ""),
      kind: String(r.kind ?? "save"),
      created_at: String(r.created_at ?? ""),
      fileCount: Array.isArray(snap.files) ? snap.files.length : 0
    };
  });
}

export async function getProjectRevision(
  supabase: SupabaseClient,
  userId: string,
  projectId: string,
  revisionId: string
): Promise<RevisionRow | null> {
  const { data } = await supabase
    .from("project_revisions")
    .select("*")
    .eq("id", revisionId)
    .eq("project_id", projectId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!data) return null;
  return data as unknown as RevisionRow;
}

/** Replace the project's files with a revision snapshot; the restore itself is versioned. */
export async function restoreProjectRevision(
  supabase: SupabaseClient,
  userId: string,
  projectId: string,
  revisionId: string
): Promise<{ ok: true; restored: number; revision: number | null } | { ok: false; error: string }> {
  const rev = await getProjectRevision(supabase, userId, projectId, revisionId);
  if (!rev) return { ok: false, error: "Revision not found" };
  const snapFiles = Array.isArray(rev.snapshot?.files) ? rev.snapshot.files : [];

  const dir = projectDir(projectId);
  if (!dir) return { ok: false, error: "Project folder unavailable" };
  try {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not clear project folder" };
  }
  await supabase.from("project_files").delete().eq("project_id", projectId).eq("user_id", userId);

  let restored = 0;
  for (const f of snapFiles.slice(0, MAX_FILES_PER_PROJECT)) {
    const rel = safeRelPath((f as SnapshotFile).path);
    const content = (f as SnapshotFile).content;
    if (!rel || typeof content !== "string") continue;
    const written = writeProjectFile(projectId, rel, content);
    if (!written.ok) continue;
    await supabase.from("project_files").insert({
      project_id: projectId,
      user_id: userId,
      path: written.path,
      size: written.size
    });
    restored += 1;
  }

  const now = new Date().toISOString();
  await supabase.from("projects").update({ updated_at: now }).eq("id", projectId).eq("user_id", userId);
  const next = await captureProjectRevision(supabase, userId, projectId, {
    label: `Restored from rev ${rev.revision}`,
    kind: "restore"
  });
  return { ok: true, restored, revision: next?.revision ?? null };
}

export async function recordProjectBuild(
  supabase: SupabaseClient,
  userId: string,
  projectId: string,
  build: {
    command: string;
    exitCode: number | null;
    ok: boolean;
    stdout: string;
    stderr: string;
    durationMs: number;
  }
): Promise<void> {
  const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}\n…[truncated]` : s);
  try {
    await supabase.from("project_builds").insert({
      project_id: projectId,
      user_id: userId,
      command: build.command.slice(0, 500),
      exit_code: build.exitCode,
      ok: build.ok,
      stdout: clip(build.stdout ?? "", 8000),
      stderr: clip(build.stderr ?? "", 8000),
      duration_ms: Math.max(0, Math.round(build.durationMs))
    });
  } catch {
    // build history is best-effort and must never fail the command itself
  }
}

export async function listProjectBuilds(
  supabase: SupabaseClient,
  userId: string,
  projectId: string,
  limit = 30
) {
  const { data } = await supabase
    .from("project_builds")
    .select("id, command, exit_code, ok, stdout, stderr, duration_ms, created_at")
    .eq("project_id", projectId)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(Math.min(100, Math.max(1, limit)));
  return data ?? [];
}

/** Remove a single file + its index row (shared by routes). */
export async function removeIndexedProjectFile(
  supabase: SupabaseClient,
  userId: string,
  projectId: string,
  relPath: string
): Promise<boolean> {
  const deleted = deleteProjectFile(projectId, relPath);
  await supabase
    .from("project_files")
    .delete()
    .eq("project_id", projectId)
    .eq("user_id", userId)
    .eq("path", relPath);
  return deleted;
}

export function projectContentType(relPath: string): string {
  const ext = path.extname(relPath).toLowerCase();
  const map: Record<string, string> = {
    ".html": "text/html; charset=utf-8",
    ".htm": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".cjs": "text/javascript; charset=utf-8",
    ".jsx": "text/javascript; charset=utf-8",
    ".ts": "text/plain; charset=utf-8",
    ".tsx": "text/plain; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".md": "text/markdown; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".wasm": "application/wasm",
    ".xml": "application/xml; charset=utf-8"
  };
  return map[ext] ?? "application/octet-stream";
}
