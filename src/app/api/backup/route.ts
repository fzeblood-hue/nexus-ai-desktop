import { NextRequest, NextResponse } from "next/server";
import { createClient, isLocalMode } from "@/lib/supabase/server";
import { readDb, writeDb, nowIso, type LocalDb, type LocalRow } from "@/lib/local/store";
import { projectDir, readProjectFile, safeRelPath, writeProjectFile } from "@/lib/projects";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Durable user backup for the local backend.
 *
 * Hosted free instances (Render) wipe their disk on every deploy / restart, taking
 * profiles, avatars, chats and projects with them. The client keeps an encrypted-at-rest
 * (actually: local-machine) copy on the user's computer and pushes it back through this
 * endpoint whenever the server comes up empty, then keeps it fresh after every change.
 */

const MAX_ITEMS = 5000;

function arr(value: unknown): LocalRow[] {
  return Array.isArray(value) ? (value.filter((v) => v && typeof v === "object") as LocalRow[]).slice(0, MAX_ITEMS) : [];
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function buildBackup(db: LocalDb, userId: string) {
  const conversations = db.conversations.filter((c) => c.user_id === userId);
  const conversationIds = new Set(conversations.map((c) => String(c.id)));
  const projects = db.projects.filter((p) => p.user_id === userId);
  const projectFiles = db.project_files
    .filter((f) => f.user_id === userId)
    .map((f) => ({
      ...f,
      content: readProjectFile(String(f.project_id), String(f.path))
    }));
  return {
    version: 1 as const,
    savedAt: nowIso(),
    profile: db.profiles.find((p) => p.id === userId) ?? null,
    preferences: db.user_preferences.find((r) => r.user_id === userId) ?? null,
    instructions: db.custom_instructions.find((r) => r.user_id === userId) ?? null,
    obliterated: db.obliterated_settings.find((r) => r.user_id === userId) ?? null,
    favoriteModels: db.favorite_models.filter((r) => r.user_id === userId),
    conversations,
    messages: db.messages.filter((m) => conversationIds.has(String(m.conversation_id))),
    projects,
    projectFiles
  };
}

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isLocalMode()) {
    return NextResponse.json({ ok: true, supported: false, backup: null });
  }
  const db = readDb();
  return NextResponse.json({ ok: true, supported: true, backup: buildBackup(db, user.id) });
}

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isLocalMode()) {
    return NextResponse.json({ ok: true, supported: false });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const backup = body.backup as Record<string, unknown> | undefined;
  if (!backup || typeof backup !== "object") {
    return NextResponse.json({ error: "Missing backup payload" }, { status: 400 });
  }

  const db = readDb();
  const userId = user.id;
  const restored = {
    profile: false,
    conversations: 0,
    messages: 0,
    projects: 0,
    projectFiles: 0,
    preferences: false,
    instructions: false,
    obliterated: false,
    favorites: 0
  };

  // 1. Profile (avatar + display name) — fill only what the live row is missing.
  const incomingProfile = backup.profile as LocalRow | null;
  if (incomingProfile && typeof incomingProfile === "object") {
    const avatar = str(incomingProfile.avatar_url).trim();
    const fullName = str(incomingProfile.full_name).trim().slice(0, 120);
    let row = db.profiles.find((p) => p.id === userId);
    if (!row) {
      row = {
        id: userId,
        email: user.email ?? "",
        full_name: fullName,
        avatar_url: avatar || null,
        created_at: nowIso(),
        updated_at: nowIso()
      };
      db.profiles.push(row);
      restored.profile = true;
    } else {
      if (!str(row.avatar_url) && avatar) {
        row.avatar_url = avatar;
        restored.profile = true;
      }
      if (!str(row.full_name) && fullName) {
        row.full_name = fullName;
        restored.profile = true;
      }
      if (restored.profile) row.updated_at = nowIso();
    }
    if (restored.profile) {
      const uidx = db.users.findIndex((u) => u.id === userId);
      if (uidx >= 0) {
        if (!str(db.users[uidx].avatar_url) && avatar) db.users[uidx].avatar_url = avatar;
        const meta = { ...((db.users[uidx].user_metadata as Record<string, unknown> | undefined) ?? {}) };
        if (!str(meta.full_name) && fullName) meta.full_name = fullName;
        db.users[uidx].user_metadata = meta;
        if (!str(db.users[uidx].full_name) && fullName) db.users[uidx].full_name = fullName;
      }
    }
  }

  // 2. Projects (must exist before their files are restored).
  const projectIds = new Set(
    db.projects.filter((p) => p.user_id === userId).map((p) => String(p.id))
  );
  for (const p of arr(backup.projects)) {
    const id = str(p.id);
    if (!id || projectIds.has(id)) continue;
    const row: LocalRow = {
      ...p,
      id,
      user_id: userId,
      name: str(p.name).trim().slice(0, 80) || "Untitled project",
      description: str(p.description).slice(0, 300),
      conversation_id: str(p.conversation_id) || null,
      created_at: str(p.created_at) || nowIso(),
      updated_at: str(p.updated_at) || nowIso()
    };
    db.projects.push(row);
    projectIds.add(id);
    restored.projects++;
  }
  if (restored.projects > 0) writeDb(db);

  // 3. Project files (metadata rows + real file contents on disk).
  const existingProjectFiles = new Set(
    db.project_files.map((f) => `${String(f.project_id)}\u0000${String(f.path)}`)
  );
  for (const f of arr(backup.projectFiles)) {
    const projectId = str(f.project_id);
    const rel = safeRelPath(f.path);
    if (!projectId || !rel || !projectIds.has(projectId)) continue;
    const key = `${projectId}\u0000${rel}`;
    const content = typeof f.content === "string" ? f.content : "";
    if (existingProjectFiles.has(key)) {
      // File row survived but contents may be gone after a disk wipe.
      if (content && readProjectFile(projectId, rel) === null) writeProjectFile(projectId, rel, content);
      continue;
    }
    try {
      projectDir(projectId);
    } catch {
      // folder creation retried by writeProjectFile
    }
    if (content) writeProjectFile(projectId, rel, content);
    db.project_files.push({
      id: str(f.id) || `${projectId}-${rel}`,
      project_id: projectId,
      user_id: userId,
      path: rel,
      content: "",
      size: typeof f.size === "number" ? f.size : Buffer.byteLength(content, "utf-8"),
      language: f.language ?? null,
      created_at: str(f.created_at) || nowIso(),
      updated_at: str(f.updated_at) || nowIso()
    });
    existingProjectFiles.add(key);
    restored.projectFiles++;
  }

  // 4. Conversations that belong to this user and reference a real project (or none).
  const existingConversations = new Set(
    db.conversations.filter((c) => c.user_id === userId).map((c) => String(c.id))
  );
  for (const c of arr(backup.conversations)) {
    const id = str(c.id);
    if (!id || existingConversations.has(id)) continue;
    const projectId = str(c.project_id);
    db.conversations.push({
      ...c,
      id,
      user_id: userId,
      title: str(c.title).trim().slice(0, 120) || "New chat",
      model_id: str(c.model_id) || "nexus-free",
      provider: str(c.provider) || "free",
      pinned: c.pinned === true,
      project_id: projectId && projectIds.has(projectId) ? projectId : null,
      created_at: str(c.created_at) || nowIso(),
      updated_at: str(c.updated_at) || nowIso()
    });
    existingConversations.add(id);
    restored.conversations++;
  }

  // 5. Messages for those conversations (same id = no duplicates).
  const existingMessages = new Set(
    db.messages.map((m) => String(m.id))
  );
  for (const m of arr(backup.messages)) {
    const id = str(m.id);
    const conversationId = str(m.conversation_id);
    const role = str(m.role);
    if (!id || !conversationId || existingMessages.has(id)) continue;
    if (!existingConversations.has(conversationId)) continue;
    if (role !== "user" && role !== "assistant" && role !== "system") continue;
    db.messages.push({
      ...m,
      id,
      conversation_id: conversationId,
      user_id: userId,
      role,
      content: typeof m.content === "string" ? m.content : "",
      created_at: str(m.created_at) || nowIso()
    });
    existingMessages.add(id);
    restored.messages++;
  }

  // 6. Settings rows — restore only when the live DB has none.
  const restoreSetting = (key: "user_preferences" | "custom_instructions" | "obliterated_settings", incoming: unknown) => {
    if (!incoming || typeof incoming !== "object") return false;
    if (db[key].some((r) => r.user_id === userId)) return false;
    db[key].push({ ...(incoming as LocalRow), user_id: userId });
    return true;
  };
  restored.preferences = restoreSetting("user_preferences", backup.preferences);
  restored.instructions = restoreSetting("custom_instructions", backup.instructions);
  restored.obliterated = restoreSetting("obliterated_settings", backup.obliterated);

  for (const fav of arr(backup.favoriteModels)) {
    const modelId = str(fav.model_id);
    if (!modelId) continue;
    if (db.favorite_models.some((r) => r.user_id === userId && r.model_id === modelId)) continue;
    db.favorite_models.push({
      ...fav,
      id: str(fav.id) || `${userId}-${modelId}`,
      user_id: userId,
      model_id: modelId,
      provider: str(fav.provider) || "openai",
      created_at: str(fav.created_at) || nowIso()
    });
    restored.favorites++;
  }

  const changed =
    restored.profile ||
    restored.conversations > 0 ||
    restored.messages > 0 ||
    restored.projects > 0 ||
    restored.projectFiles > 0 ||
    restored.preferences ||
    restored.instructions ||
    restored.obliterated ||
    restored.favorites > 0;
  if (changed) writeDb(db);

  return NextResponse.json({ ok: true, restored });
}
