/**
 * Persistent task memory for the desktop assistant.
 *
 * Desktop builds expose window.nexusDesktop.tasks (SQLite on the PC, JSON
 * fallback). In the browser we mirror the same records into localStorage so
 * task state still survives refreshes and tab restarts.
 */

import type { PersistentTask } from "./desktop";

const LS_KEY = "nexus:tasks:v1";
const MAX_TASKS = 120;

function nowIso() {
  return new Date().toISOString();
}

export function createTaskRecord(input: {
  originalRequest: string;
  objective?: string;
  conversationId?: string | null;
  projectId?: string | null;
  remaining?: string[];
}): PersistentTask {
  const stamp = nowIso();
  const request = String(input.originalRequest ?? "").slice(0, 4000);
  return {
    id: `task_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    originalRequest: request,
    objective: String(input.objective ?? request).slice(0, 2000),
    completed: [],
    remaining: Array.isArray(input.remaining) ? input.remaining.slice(0, 40) : [],
    currentApp: "",
    lastSuccessfulAction: "",
    errors: [],
    nextPlannedAction: "",
    conversationId: input.conversationId ?? "",
    projectId: input.projectId ?? "",
    status: "active",
    createdAt: stamp,
    updatedAt: stamp
  };
}

function readLocal(): PersistentTask[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PersistentTask[]) : [];
  } catch {
    return [];
  }
}

function writeLocal(tasks: PersistentTask[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(tasks.slice(-MAX_TASKS)));
  } catch {
    // storage full/unavailable — task still lives in memory
  }
}

async function bridge() {
  if (typeof window === "undefined") return null;
  const b = window.nexusDesktop;
  if (b && b.tasks) return b.tasks;
  return null;
}

export async function listTasks(): Promise<PersistentTask[]> {
  const b = await bridge();
  if (b) {
    try {
      const res = await b.list();
      if (res && res.ok && Array.isArray(res.tasks)) return res.tasks;
    } catch {
      // fall back to localStorage
    }
  }
  return readLocal().sort((a, b2) => (a.updatedAt < b2.updatedAt ? 1 : -1));
}

export async function getTask(id: string): Promise<PersistentTask | null> {
  if (!id) return null;
  const b = await bridge();
  if (b) {
    try {
      const res = await b.get(id);
      if (res && res.ok && res.task) return res.task;
    } catch {
      // fall back
    }
  }
  return readLocal().find((t) => t.id === id) ?? null;
}

export async function saveTask(task: PersistentTask): Promise<PersistentTask> {
  const record: PersistentTask = {
    ...task,
    updatedAt: nowIso(),
    completed: (task.completed ?? []).slice(-200),
    errors: (task.errors ?? []).slice(-60),
    remaining: (task.remaining ?? []).slice(0, 60)
  };
  const b = await bridge();
  if (b) {
    try {
      const res = await b.save(record);
      if (res && res.ok && res.task) return res.task;
    } catch {
      // mirror into localStorage below
    }
  }
  const all = readLocal().filter((t) => t.id !== record.id);
  all.push(record);
  writeLocal(all.slice(-MAX_TASKS));
  return record;
}

export async function removeTask(id: string): Promise<void> {
  const b = await bridge();
  if (b) {
    try {
      await b.remove(id);
    } catch {
      // ignore
    }
  }
  writeLocal(readLocal().filter((t) => t.id !== id));
}

export async function latestActiveTask(conversationId?: string | null): Promise<PersistentTask | null> {
  const tasks = await listTasks();
  const isActive = (t: PersistentTask) => t.status === "active" || t.status === "paused";
  if (!conversationId) return tasks.find(isActive) ?? null;
  // Never pick up another conversation's unfinished task — it would inject
  // stale instructions into an unrelated chat. Legacy records with no
  // conversationId are still resumable.
  return (
    tasks.find((t) => isActive(t) && t.conversationId === conversationId) ??
    tasks.find((t) => isActive(t) && !t.conversationId) ??
    null
  );
}

/**
 * Most recent task for "verify it" — completed tasks included, so a check after
 * a finished action works instead of pretending there is no task. Same
 * conversation isolation as latestActiveTask.
 */
export async function latestTask(conversationId?: string | null): Promise<PersistentTask | null> {
  const tasks = await listTasks();
  if (!conversationId) return tasks[0] ?? null;
  return (
    tasks.find((t) => t.conversationId === conversationId) ??
    tasks.find((t) => !t.conversationId) ??
    null
  );
}

/** Snapshot injected into the model so it never forgets the original objective. */
export function formatTaskPrompt(task: PersistentTask): string {
  const lines = [
    "## Persistent task record (do not restart completed steps)",
    `Task ID: ${task.id}`,
    `Original request: ${task.originalRequest}`,
    `Current objective: ${task.objective || task.originalRequest}`,
    `Status: ${task.status}`
  ];
  if (task.completed.length) lines.push(`Completed steps (do NOT repeat these):\n${task.completed.map((s) => `- ${s}`).join("\n")}`);
  if (task.remaining.length) lines.push(`Remaining steps:\n${task.remaining.map((s) => `- ${s}`).join("\n")}`);
  if (task.currentApp) lines.push(`Current application: ${task.currentApp}`);
  if (task.lastSuccessfulAction) lines.push(`Last successful action: ${task.lastSuccessfulAction}`);
  if (task.errors.length) lines.push(`Errors encountered:\n${task.errors.slice(-6).map((s) => `- ${s}`).join("\n")}`);
  if (task.nextPlannedAction) lines.push(`Next planned action: ${task.nextPlannedAction}`);
  lines.push(
    "Continue from the first unfinished step. If a step already succeeded, verify it instead of doing it again. Only report completion after tools confirm the result."
  );
  return lines.join("\n");
}

/** Human-readable completion/status report built from the task record. */
export function taskReport(task: PersistentTask): string {
  const parts: string[] = [];
  const header =
    task.status === "completed"
      ? "**Task completed.**"
      : task.status === "failed"
        ? "**Task finished with errors.**"
        : task.status === "paused"
          ? "**Task paused.**"
          : "**Task status:**";
  parts.push(`${header} ${task.objective || task.originalRequest}`);
  if (task.completed.length) parts.push(`Completed:\n${task.completed.slice(-12).map((s) => `- ${s}`).join("\n")}`);
  if (task.errors.length) parts.push(`Errors:\n${task.errors.slice(-6).map((s) => `- ${s}`).join("\n")}`);
  const remaining = task.remaining.length ? task.remaining : task.nextPlannedAction ? [task.nextPlannedAction] : [];
  if (remaining.length && task.status !== "completed") {
    parts.push(`Remaining:\n${remaining.slice(0, 12).map((s) => `- ${s}`).join("\n")}`);
  }
  return parts.join("\n\n");
}

/**
 * Meta / self-referential questions about the assistant itself. These are chat,
 * not tasks — they must never create a persistent task record or trigger the
 * agent's "verify with tools" loop.
 */
const SELF_QUESTION_RE =
  /^\s*(?:can\s+you|could\s+you|are\s+you|do\s+you|will\s+you|would\s+you|how\s+do\s+you|how\s+can\s+you|what\s+can\s+you|what\s+are\s+you|who\s+are\s+you|why\s+(?:can'?t|can\s+not|don'?t|do\s+not)\s+you)\b[^.!?]{0,80}\b(?:fix\s+(?:your\s*self|yourself)|improve\s+(?:your\s*self|yourself)|upgrade\s+(?:your\s*self|yourself)|repair\s+(?:your\s*self|yourself)|debug\s+(?:your\s*self|yourself)|work\s+on\s+(?:your\s*self|yourself)|do\s+better|be\s+(?:better|smarter|faster)|you\s+ok|you\s+alright|you\s+working|stay\s+alive|survive|kill\s+your\s*self|shut\s+(?:your\s*self|yourself)\s+down)\b/i;

/** True for short conversational questions that are not work orders. */
export function isConversationalQuestion(raw: string): boolean {
  const t = raw.trim();
  if (!t) return false;
  if (SELF_QUESTION_RE.test(t)) return true;
  // Pure question about the assistant's own capability/state.
  if (/^(?:what|who|how|why|are|is|can|could|do|does|will|would)\b/i.test(t) && t.length < 120 && !/\b(?:build|create|write|make|fix|open|run|install|check|find|search|ship|generate|draw|download|launch|delete|change|update|add|remove|edit|explain|show|take|list)\b/i.test(t)) {
    return true;
  }
  return false;
}

export function isActionableRequest(raw: string): boolean {
  const t = raw.trim();
  if (!t) return false;
  if (/^(?:yo+|hey+|hi+|hello+|sup|wass?up|wsp|what'?s\s+up|morning)[\s!.,?]*$/i.test(t)) return false;
  if (/^(?:verify|check|confirm)(?:\s+it)?[\s.!?]*$/i.test(t)) return false;
  if (/^(?:continue|resume|finish\s+it)[\s.!?]*$/i.test(t)) return false;
  if (/^(?:cancel|stop|abort)[\s.!?]*$/i.test(t)) return false;
  if (isConversationalQuestion(t)) return false;
  return true;
}
