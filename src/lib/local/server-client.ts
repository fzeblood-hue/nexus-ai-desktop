import { cookies } from "next/headers";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { readDb, writeDb, newId, nowIso, uploadsDir, type LocalDb, type LocalRow } from "./store";

export const SESSION_COOKIE = "nexus_session";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/* ------------------------------------------------------------------ */
/* Password hashing                                                    */
/* ------------------------------------------------------------------ */

export function hashPassword(password: string) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

/* ------------------------------------------------------------------ */
/* User helpers                                                        */
/* ------------------------------------------------------------------ */

export function publicUser(row: LocalRow) {
  const meta = (row.user_metadata as Record<string, unknown> | undefined) ?? {};
  const fullName = (meta.full_name as string | undefined) ?? (row.full_name as string | undefined) ?? "";
  return {
    id: row.id as string,
    email: row.email as string,
    created_at: row.created_at as string,
    last_sign_in_at: (row.last_sign_in_at as string | null) ?? null,
    user_metadata: { ...meta, full_name: fullName }
  };
}

/* ------------------------------------------------------------------ */
/* Signed (stateless) session tokens                                   */
/*                                                                     */
/* The local DB lives on disk; on ephemeral hosts (Render free) a      */
/* container restart wipes it and every plain DB session is lost,      */
/* signing people out on every wake. A signed token carries the user   */
/* id/email/expiry itself, HMAC'd with a stable secret from env, so a  */
/* valid cookie survives server restarts. The DB session row is still  */
/* written for backwards compatibility and untouched tables.           */
/* ------------------------------------------------------------------ */

export function sessionSigningSecret(): string {
  return (
    process.env.NEXUS_SESSION_SECRET ||
    process.env.GOOGLE_CLIENT_SECRET ||
    "nexus-local-session-secret-v1"
  );
}

interface SignedPayload {
  uid: string;
  email: string;
  name: string;
  exp: number;
}

function signBody(body: string): string {
  return crypto.createHmac("sha256", sessionSigningSecret()).update(body).digest("base64url");
}

function signSessionToken(user: LocalRow): string {
  const meta = (user.user_metadata as Record<string, unknown> | undefined) ?? {};
  const payload: SignedPayload = {
    uid: String(user.id ?? ""),
    email: String(user.email ?? ""),
    name: String((meta.full_name as string) ?? (user.full_name as string) ?? ""),
    exp: Date.now() + SESSION_TTL_MS
  };
  const body = Buffer.from(JSON.stringify(payload), "utf-8").toString("base64url");
  return `v2.${body}.${signBody(body)}`;
}

function verifySignedToken(token: string): SignedPayload | null {
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v2") return null;
  const [, body, sig] = parts;
  const expected = signBody(body);
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  } catch {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf-8")) as SignedPayload;
    if (!payload || typeof payload.uid !== "string" || typeof payload.exp !== "number") return null;
    if (payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

export function createSession(db: LocalDb, userId: string) {
  const user = db.users.find((u) => u.id === userId);
  const token = user
    ? signSessionToken(user)
    : crypto.randomBytes(32).toString("hex");
  db.sessions.push({
    token,
    user_id: userId,
    created_at: nowIso(),
    expires_at: new Date(Date.now() + SESSION_TTL_MS).toISOString()
  });
  return token;
}

export function userFromToken(token: string | undefined | null) {
  if (!token) return null;
  const db = readDb();
  const session = db.sessions.find((s) => s.token === token);
  if (session) {
    if (new Date(session.expires_at as string).getTime() >= Date.now()) {
      const user = db.users.find((u) => u.id === session.user_id);
      if (user) return user;
    }
  }
  // Fall back to the stateless signed token: survives ephemeral DB wipes.
  const payload = verifySignedToken(token);
  if (!payload) return null;
  let user = db.users.find((u) => u.id === payload.uid);
  if (!user && payload.email) {
    user = db.users.find((u) => (u.email as string) === payload.email);
  }
  if (!user) {
    // DB was wiped (server restart on ephemeral disk). Recreate the user row
    // from the signed claims so the signed-in session keeps working.
    user = {
      id: payload.uid,
      email: payload.email,
      created_at: nowIso(),
      last_sign_in_at: nowIso(),
      user_metadata: { full_name: payload.name || payload.email.split("@")[0] || "Member" }
    };
    db.users.push(user);
    db.profiles.push({
      id: newId(),
      user_id: payload.uid,
      full_name: (user.user_metadata as Record<string, unknown>).full_name,
      avatar_url: null,
      created_at: nowIso()
    });
    writeDb(db);
  }
  return user;
}

/**
 * Is this request actually served over HTTPS? Behind a proxy check
 * x-forwarded-proto; locally it's plain http://localhost.
 *
 * The session cookie's Secure flag must follow the real protocol, NOT
 * NODE_ENV — otherwise `next start` on http://localhost sets a Secure cookie
 * that browsers/Electron drop, and every click bounces you back to /login.
 */
export function requestIsHttps(request: Request): boolean {
  try {
    const forwarded = request.headers.get("x-forwarded-proto");
    if (forwarded) return forwarded.split(",")[0].trim().toLowerCase() === "https";
    return new URL(request.url).protocol === "https:";
  } catch {
    return false;
  }
}

export function sessionCookieOptions(maxAgeSeconds = SESSION_TTL_MS / 1000, secure = false) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: "/",
    maxAge: maxAgeSeconds
  };
}

/* ------------------------------------------------------------------ */
/* Query builder                                                       */
/* ------------------------------------------------------------------ */

const TABLE_DEFAULTS: Record<string, LocalRow> = {
  profiles: { full_name: "", avatar_url: null },
  user_preferences: {
    default_model_id: null,
    default_provider: null,
    theme: "dark",
    email_notifications: false,
    product_updates: true,
    free_mode: false,
    free_model_preference: null,
    local_model_preference: null,
    auto_free_select: false
  },
  custom_instructions: {
    about_you: "",
    response_style: "",
    response_length: "medium",
    tone: "balanced",
    language: "auto"
  },
  conversations: { title: "New chat", pinned: false, project_id: null, archived: false },
  messages: { model_id: null, provider: null, attachments: null, tokens_used: null },
  favorite_models: {},
  uploaded_files: { conversation_id: null },
  project_files: { path: "", content: "", size: 0, language: null },
  obliterated_settings: {
    button_finish: "flat",
    dock_placement: "split",
    accent: "violet",
    font: "inter",
    sounds_enabled: true,
    sound_volume: 0.5,
    tab_mode: "auth_incognito",
    preferred_browser: "system",
    network_shield: true,
    custom_theme: false,
    custom_accent: "#8b5cf6",
    custom_bg: "#07060b",
    custom_surface: "#0f0e17",
    custom_text: "#eceae5",
    theme_tokens: null,
    saved_themes: []
  },
  projects: { name: "Untitled project", description: "", conversation_id: null, settings: {} },
  project_revisions: {},
  project_builds: {},
  model_capability_checks: {}
};

const NO_ID_TABLES = new Set(["profiles", "user_preferences", "custom_instructions", "obliterated_settings"]);

const HAS_UPDATED_AT = new Set(["profiles", "user_preferences", "custom_instructions", "conversations", "projects", "project_files"]);

type Filter = { col: string; val: unknown };
type Mode = "many" | "single" | "maybeSingle";
type Action = "select" | "insert" | "update" | "upsert" | "delete";

function matches(row: LocalRow, filters: Filter[]) {
  return filters.every((f) => row[f.col] === f.val);
}

function project(row: LocalRow, cols: string | null) {
  if (!cols || cols.trim() === "*") return { ...row };
  const out: LocalRow = {};
  for (const c of cols.split(",").map((s) => s.trim()).filter(Boolean)) {
    out[c] = row[c];
  }
  return out;
}

function findConflictIndex(db: LocalDb, table: keyof LocalDb, row: LocalRow, conflictCols: string[]) {
  if (conflictCols.length === 0) return -1;
  return db[table].findIndex((r) => conflictCols.every((c) => r[c] === row[c]));
}

class LocalQueryBuilder implements PromiseLike<{ data: unknown; error: null | { message: string } }> {
  private table: keyof LocalDb;
  private action: Action = "select";
  private payload: LocalRow | LocalRow[] | null = null;
  private conflictCols: string[] = ["id"];
  private filters: Filter[] = [];
  private orderBy: { col: string; ascending: boolean } | null = null;
  private limitN: number | null = null;
  private mode: Mode = "many";
  private cols: string | null = "*";

  constructor(table: keyof LocalDb) {
    this.table = table;
  }

  select(cols = "*") {
    this.cols = cols;
    return this;
  }

  insert(payload: LocalRow | LocalRow[]) {
    this.action = "insert";
    this.payload = payload;
    return this;
  }

  update(payload: LocalRow) {
    this.action = "update";
    this.payload = payload;
    return this;
  }

  upsert(payload: LocalRow | LocalRow[], opts?: { onConflict?: string }) {
    this.action = "upsert";
    this.payload = payload;
    if (opts?.onConflict) {
      this.conflictCols = opts.onConflict.split(",").map((s) => s.trim()).filter(Boolean);
    }
    return this;
  }

  delete() {
    this.action = "delete";
    return this;
  }

  eq(col: string, val: unknown) {
    this.filters.push({ col, val });
    return this;
  }

  order(col: string, opts?: { ascending?: boolean }) {
    this.orderBy = { col, ascending: opts?.ascending !== false };
    return this;
  }

  limit(n: number) {
    this.limitN = n;
    return this;
  }

  maybeSingle() {
    this.mode = "maybeSingle";
    return this;
  }

  single() {
    this.mode = "single";
    return this;
  }

  then<TResult1 = { data: unknown; error: null | { message: string } }, TResult2 = never>(
    onfulfilled?: ((value: { data: unknown; error: null | { message: string } }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve()
      .then(() => this.execute())
      .then(onfulfilled, onrejected);
  }

  private execute(): { data: unknown; error: null | { message: string } } {
    try {
      const db = readDb();
      const defaults = TABLE_DEFAULTS[this.table] ?? {};
      let rows: LocalRow[] = [];

      if (this.action === "select") {
        rows = db[this.table].filter((r) => matches(r, this.filters));
        if (this.orderBy) {
          const { col, ascending } = this.orderBy;
          rows = [...rows].sort((a, b) => {
            const av = a[col];
            const bv = b[col];
            if (av === bv) return 0;
            const cmp = String(av ?? "") < String(bv ?? "") ? -1 : 1;
            return ascending ? cmp : -cmp;
          });
        }
        if (this.limitN !== null) rows = rows.slice(0, this.limitN);
      } else if (this.action === "insert") {
        const list = Array.isArray(this.payload) ? this.payload : [this.payload!];
        const inserted: LocalRow[] = [];
        for (const item of list) {
          const row: LocalRow = {
            ...defaults,
            ...item,
            created_at: (item.created_at as string | undefined) ?? nowIso()
          };
          if (!row.id && !NO_ID_TABLES.has(this.table)) {
            row.id = newId();
          }
          if (HAS_UPDATED_AT.has(this.table) && !("updated_at" in item)) {
            row.updated_at = nowIso();
          }
          db[this.table].push(row);
          inserted.push(row);
        }
        rows = inserted;
        writeDb(db);
      } else if (this.action === "update") {
        const patch = this.payload as LocalRow;
        const updated: LocalRow[] = [];
        for (const row of db[this.table]) {
          if (!matches(row, this.filters)) continue;
          Object.assign(row, patch);
          if (HAS_UPDATED_AT.has(this.table)) row.updated_at = nowIso();
          updated.push(row);
        }
        rows = updated;
        writeDb(db);
      } else if (this.action === "upsert") {
        const list = Array.isArray(this.payload) ? this.payload : [this.payload!];
        const result: LocalRow[] = [];
        const conflicts = this.conflictCols.length > 0 ? this.conflictCols : ["id"];
        for (const item of list) {
          const idx = findConflictIndex(db, this.table, item, conflicts);
          if (idx >= 0) {
            Object.assign(db[this.table][idx], item);
            if (HAS_UPDATED_AT.has(this.table)) db[this.table][idx].updated_at = nowIso();
            result.push(db[this.table][idx]);
          } else {
            const row: LocalRow = {
              ...defaults,
              ...item,
              created_at: (item.created_at as string | undefined) ?? nowIso()
            };
            if (!("id" in item) && !NO_ID_TABLES.has(this.table)) {
              row.id = newId();
            }
            if (HAS_UPDATED_AT.has(this.table)) row.updated_at = nowIso();
            db[this.table].push(row);
            result.push(row);
          }
        }
        rows = result;
        writeDb(db);
      } else if (this.action === "delete") {
        const removed: LocalRow[] = [];
        db[this.table] = db[this.table].filter((row) => {
          const hit = matches(row, this.filters);
          if (hit) removed.push(row);
          return !hit;
        });
        rows = removed;
        writeDb(db);
      }

      // Rows persisted before a column was added still read back with the
      // current defaults, so new preference fields behave like they exist.
      const projected = rows.map((r) => project(this.action === "select" ? { ...defaults, ...r } : r, this.cols));
      if (this.mode === "single") {
        if (projected.length !== 1) {
          return { data: null, error: { message: "Expected a single row" } };
        }
        return { data: projected[0], error: null };
      }
      if (this.mode === "maybeSingle") {
        return { data: projected[0] ?? null, error: null };
      }
      return { data: projected, error: null };
    } catch (e) {
      return { data: null, error: { message: e instanceof Error ? e.message : "Database error" } };
    }
  }
}

/* ------------------------------------------------------------------ */
/* Local server client (Supabase-shaped surface)                       */
/* ------------------------------------------------------------------ */

interface StorageBucket {
  upload(path: string, bytes: Uint8Array | Buffer, opts?: { contentType?: string; upsert?: boolean }): Promise<{ data: { path: string } | null; error: null | { message: string } }>;
  remove(paths: string[]): Promise<{ data: null; error: null }>;
}

/** Resolve a storage path strictly inside uploads/<bucket> — no traversal. */
function safeStoragePath(bucket: string, relPath: string): string | null {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(bucket)) return null;
  if (typeof relPath !== "string" || !relPath || relPath.includes("\0")) return null;
  const base = path.resolve(uploadsDir(), bucket);
  const full = path.resolve(base, relPath);
  if (full !== base && !full.startsWith(base + path.sep)) return null;
  return full;
}

function createStorage(): { from(bucket: string): StorageBucket } {
  return {
    from(bucket: string): StorageBucket {
      return {
        async upload(relPath: string, bytes: Uint8Array | Buffer) {
          try {
            const full = safeStoragePath(bucket, relPath);
            if (!full) return { data: null, error: { message: "Invalid storage path" } };
            fs.mkdirSync(path.dirname(full), { recursive: true });
            fs.writeFileSync(full, bytes);
            return { data: { path: relPath }, error: null };
          } catch (e) {
            return { data: null, error: { message: e instanceof Error ? e.message : "Upload failed" } };
          }
        },
        async remove(paths: string[]) {
          for (const relPath of paths) {
            try {
              const full = safeStoragePath(bucket, relPath);
              if (!full) continue;
              fs.rmSync(full, { force: true });
            } catch {
              // best-effort
            }
          }
          return { data: null, error: null };
        }
      };
    }
  };
}

export function createLocalServerClient() {
  return {
    isLocal: true as const,
    auth: {
      async getUser() {
        try {
          const store = await cookies();
          const token = store.get(SESSION_COOKIE)?.value;
          const user = userFromToken(token);
          return { data: { user: user ? publicUser(user) : null }, error: null };
        } catch {
          return { data: { user: null }, error: null };
        }
      },
      async signOut() {
        try {
          const store = await cookies();
          const token = store.get(SESSION_COOKIE)?.value;
          if (token) {
            const db = readDb();
            db.sessions = db.sessions.filter((s) => s.token !== token);
            writeDb(db);
          }
          store.delete(SESSION_COOKIE);
        } catch {
          // cookie mutation may be unavailable from Server Components
        }
        return { error: null };
      },
      async updateUser(attrs: { password?: string; data?: Record<string, unknown> }) {
        const store = await cookies();
        const token = store.get(SESSION_COOKIE)?.value;
        const user = userFromToken(token);
        if (!user) return { data: { user: null }, error: { message: "Not signed in" } };
        const db = readDb();
        const idx = db.users.findIndex((u) => u.id === user.id);
        if (idx < 0) return { data: { user: null }, error: { message: "Not signed in" } };
        if (attrs.password) {
          if (attrs.password.length < 8) return { data: { user: null }, error: { message: "Password must be at least 8 characters." } };
          db.users[idx].password_hash = hashPassword(attrs.password);
        }
        if (attrs.data) {
          const meta = { ...((db.users[idx].user_metadata as Record<string, unknown> | undefined) ?? {}), ...attrs.data };
          db.users[idx].user_metadata = meta;
          if (typeof attrs.data.full_name === "string") db.users[idx].full_name = attrs.data.full_name;
        }
        writeDb(db);
        return { data: { user: publicUser(db.users[idx]) }, error: null };
      },
      admin: {
        async deleteUser(id: string) {
          const db = readDb();
          const before = db.users.length;
          db.users = db.users.filter((u) => u.id !== id);
          if (db.users.length === before) return { error: { message: "User not found" } };
          db.sessions = db.sessions.filter((s) => s.user_id !== id);
          db.profiles = db.profiles.filter((r) => r.id !== id);
          for (const table of ["user_preferences", "custom_instructions", "conversations", "messages", "favorite_models", "uploaded_files", "obliterated_settings", "projects", "project_files", "project_revisions", "project_builds", "model_capability_checks"] as const) {
            db[table] = db[table].filter((r) => r.user_id !== id);
          }
          writeDb(db);
          return { error: null };
        }
      }
    },
    from(table: string) {
      return new LocalQueryBuilder(table as keyof LocalDb);
    },
    storage: createStorage()
  };
}

export type LocalServerClient = ReturnType<typeof createLocalServerClient>;
