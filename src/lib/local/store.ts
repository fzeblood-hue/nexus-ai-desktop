import fs from "node:fs";
import path from "node:path";

export type LocalRow = Record<string, unknown>;

export interface LocalDb {
  users: LocalRow[];
  sessions: LocalRow[];
  profiles: LocalRow[];
  user_preferences: LocalRow[];
  custom_instructions: LocalRow[];
  conversations: LocalRow[];
  messages: LocalRow[];
  favorite_models: LocalRow[];
  uploaded_files: LocalRow[];
  obliterated_settings: LocalRow[];
  desktop_links: LocalRow[];
  projects: LocalRow[];
  project_files: LocalRow[];
  project_revisions: LocalRow[];
  project_builds: LocalRow[];
  model_capability_checks: LocalRow[];
  delete_requests: LocalRow[];
}

function emptyDb(): LocalDb {
  return {
    users: [],
    sessions: [],
    profiles: [],
    user_preferences: [],
    custom_instructions: [],
    conversations: [],
    messages: [],
    favorite_models: [],
    uploaded_files: [],
    obliterated_settings: [],
    desktop_links: [],
    projects: [],
    project_files: [],
    project_revisions: [],
    project_builds: [],
    model_capability_checks: [],
    delete_requests: []
  };
}

export function dataDir() {
  return path.join(process.cwd(), "data");
}

function dbFile() {
  return path.join(dataDir(), "nexus-db.json");
}

export function uploadsDir() {
  return path.join(dataDir(), "uploads");
}

export function projectsDir() {
  return path.join(dataDir(), "projects");
}

/**
 * Additive-only normalization for the local JSON database.
 *
 * Existing rows/arrays are kept as-is (never dropped or rebuilt), missing
 * known collections default to a fresh empty array, and unknown/legacy
 * collections are preserved so an older or newer writer never loses data.
 * Fresh arrays per call prevent accidental cross-request mutation of defaults.
 */
export function normalizeLocalDb(parsed: unknown): LocalDb {
  const db: Record<string, unknown> = { ...emptyDb() };
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (key in db) {
        if (Array.isArray(value)) db[key] = value;
      } else {
        db[key] = value;
      }
    }
  }
  return db as unknown as LocalDb;
}

export function readDb(): LocalDb {
  try {
    const raw = fs.readFileSync(dbFile(), "utf-8");
    return normalizeLocalDb(JSON.parse(raw));
  } catch {
    return emptyDb();
  }
}

export function writeDb(db: LocalDb) {
  fs.mkdirSync(dataDir(), { recursive: true });
  const tmp = `${dbFile()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), "utf-8");
  fs.renameSync(tmp, dbFile());
}

export function newId() {
  return crypto.randomUUID();
}

export function nowIso() {
  return new Date().toISOString();
}
