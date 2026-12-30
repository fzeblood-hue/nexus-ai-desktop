/**
 * Client-side durable backup for the local backend.
 *
 * The free hosted server (Render) has an ephemeral disk: every deploy/restart wipes
 * `data/nexus-db.json`, which used to erase avatars, chat history and projects.
 * This module keeps a copy on the user's own machine — a real file in the Electron
 * app (`nexusDesktop.backup`), or IndexedDB/localStorage in a plain browser — and
 * restores it into the server when the server comes up empty.
 */

export interface BackupProfile {
  id?: string;
  email?: string | null;
  full_name?: string | null;
  avatar_url?: string | null;
  created_at?: string;
}

export interface UserBackup {
  version: 1;
  savedAt: string;
  profile: BackupProfile | null;
  preferences: Record<string, unknown> | null;
  instructions: Record<string, unknown> | null;
  obliterated: Record<string, unknown> | null;
  favoriteModels: Record<string, unknown>[];
  conversations: Record<string, unknown>[];
  messages: Record<string, unknown>[];
  projects: Record<string, unknown>[];
  projectFiles: Record<string, unknown>[];
}

const IDB_NAME = "nexus-local-backup";
const IDB_STORE = "backups";

function idbOpen(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await idbOpen();
  try {
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error("IndexedDB read failed"));
    });
  } finally {
    db.close();
  }
}

async function idbPut(key: string, value: unknown): Promise<void> {
  const db = await idbOpen();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB write failed"));
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB write aborted"));
    });
  } finally {
    db.close();
  }
}

function normEmail(email: string): string {
  return (email || "local").trim().toLowerCase();
}

export async function readLocalBackup(email: string): Promise<UserBackup | null> {
  const key = normEmail(email);
  const bridge = typeof window !== "undefined" ? window.nexusDesktop : undefined;
  if (bridge?.backup?.read) {
    try {
      const res = await bridge.backup.read(key);
      if (res && res.ok && res.backup && typeof res.backup === "object") {
        return res.backup as UserBackup;
      }
    } catch {
      // fall through to IndexedDB
    }
  }
  try {
    const fromIdb = await idbGet<UserBackup>(key);
    if (fromIdb && typeof fromIdb === "object") return fromIdb;
  } catch {
    // fall through to localStorage
  }
  try {
    const raw = localStorage.getItem(`nexus:backup:${key}`);
    if (raw) {
      const parsed = JSON.parse(raw) as UserBackup;
      if (parsed && typeof parsed === "object") return parsed;
    }
  } catch {
    // storage unavailable
  }
  return null;
}

export async function writeLocalBackup(email: string, backup: UserBackup): Promise<void> {
  const key = normEmail(email);
  const bridge = typeof window !== "undefined" ? window.nexusDesktop : undefined;
  let wrote = false;
  if (bridge?.backup?.write) {
    try {
      const res = await bridge.backup.write(key, backup);
      wrote = Boolean(res && res.ok);
    } catch {
      wrote = false;
    }
  }
  try {
    await idbPut(key, backup);
    wrote = true;
  } catch {
    // fall through to localStorage
  }
  if (!wrote) {
    try {
      localStorage.setItem(`nexus:backup:${key}`, JSON.stringify(backup));
    } catch {
      // quota / storage unavailable — nothing else to do
    }
  }
}

function asArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? (value as Record<string, unknown>[]) : [];
}

/** True when the local copy has user data the live server is missing (post-wipe). */
export function shouldRestoreBackup(server: UserBackup, local: UserBackup): boolean {
  const serverConvos = asArray(server.conversations).length;
  const serverProjects = asArray(server.projects).length;
  const serverMessages = asArray(server.messages).length;
  const localConvos = asArray(local.conversations).length;
  const localProjects = asArray(local.projects).length;
  const localMessages = asArray(local.messages).length;

  const serverData = serverConvos + serverProjects + serverMessages;
  const localData = localConvos + localProjects + localMessages;
  const localAvatar = typeof local.profile?.avatar_url === "string" ? local.profile.avatar_url.trim() : "";
  const localName = typeof local.profile?.full_name === "string" ? local.profile.full_name.trim() : "";

  // Complete wipe: server has nothing, local has history/projects/avatar/name.
  if (serverData === 0 && (localData > 0 || localAvatar || localName)) return true;

  // Partial loss: server kept chats but the profile row lost the avatar/name.
  const serverAvatar = typeof server.profile?.avatar_url === "string" ? server.profile.avatar_url.trim() : "";
  const serverName = typeof server.profile?.full_name === "string" ? server.profile.full_name.trim() : "";
  if (localAvatar && !serverAvatar) return true;
  if (localName && !serverName) return true;
  return false;
}

const BACKUP_TIMEOUT_MS = 8000;

async function fetchWithTimeout(input: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), BACKUP_TIMEOUT_MS);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchServerBackup(): Promise<UserBackup | null> {
  try {
    const res = await fetchWithTimeout("/api/backup", { cache: "no-store" });
    if (!res.ok) return null;
    const json = (await res.json()) as { backup?: UserBackup | null; supported?: boolean };
    if (!json?.supported || !json.backup) return null;
    return json.backup;
  } catch {
    return null;
  }
}

export async function pushBackupToServer(backup: UserBackup): Promise<boolean> {
  try {
    const res = await fetchWithTimeout("/api/backup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ backup })
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Compare the live server with the machine-local backup, restore local → server
 * when the server was wiped, and save the fresh server copy locally afterwards.
 */
export async function reconcileBackup(email: string): Promise<{ restored: boolean; server: UserBackup | null }> {
  const [server, local] = await Promise.all([fetchServerBackup(), readLocalBackup(email)]);
  if (!server) return { restored: false, server: null };

  if (local && shouldRestoreBackup(server, local)) {
    const ok = await pushBackupToServer(local);
    if (ok) {
      const fresh = await fetchServerBackup();
      if (fresh) await writeLocalBackup(email, fresh);
      return { restored: true, server: fresh ?? server };
    }
  }
  await writeLocalBackup(email, server);
  return { restored: false, server };
}

export async function refreshLocalBackup(email: string): Promise<void> {
  const server = await fetchServerBackup();
  if (server) await writeLocalBackup(email, server);
}

export function notifyProfileChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("nexus:profile-changed"));
  }
}

export function notifyProjectsChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("nexus:projects"));
  }
}
