/**
 * Autonomous task execution engine.
 *
 * Runs a planned list of tool calls one at a time: start step → execute →
 * verify (the caller marks ok only on a verified result) → update persistent
 * task memory → move to the next unfinished step. Failures never abort the
 * remaining steps and never lose the original objective; the failed step stays
 * in `remaining` so a later resume retries only what is still unfinished.
 *
 * Pure and dependency-free (type-only import) so it can be tested directly
 * under Node with `node --test` as well as bundled into the browser app.
 */

import type { NexusToolCall, PersistentTask } from "./desktop";

export interface TaskStepResult {
  call: NexusToolCall;
  label: string;
  ok: boolean;
  denied?: boolean;
  summary: string;
  raw: Record<string, unknown>;
}

export interface TaskStepInfo {
  label: string;
  index: number;
  total: number;
}

export interface TaskEngineOptions {
  execute: (
    call: NexusToolCall,
    step: TaskStepInfo
  ) => Promise<{
    ok: boolean;
    summary: string;
    raw?: Record<string, unknown>;
    denied?: boolean;
  }>;
  save?: (task: PersistentTask) => Promise<unknown> | unknown;
  signal?: AbortSignal;
  onStepStart?: (call: NexusToolCall, label: string, index: number, total: number) => void | Promise<void>;
  onStepDone?: (result: TaskStepResult, task: PersistentTask, index: number, total: number) => void | Promise<void>;
  now?: () => string;
}

export interface TaskEngineResult {
  task: PersistentTask;
  results: TaskStepResult[];
  cancelled: boolean;
}

/** Human-readable label for a step, used for task memory and resume matching. */
export function stepLabel(call: NexusToolCall): string {
  const args = (call.args ?? {}) as Record<string, unknown>;
  const name = typeof args.name === "string" && args.name.trim() ? args.name.trim() : "";
  switch (call.tool) {
    case "open_app":
      return name ? `Open ${name}` : "Open app";
    case "close_app": {
      const except = Array.isArray(args.except)
        ? args.except.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
        : [];
      if (name && /^(?:everything|all)$/i.test(name)) {
        return except.length ? `Close everything except ${except.join(", ")}` : "Close everything";
      }
      return name ? `Close ${name}` : "Close app";
    }
    case "focus_app":
      return name ? `Switch to ${name}` : "Switch app";
    case "install_app":
      return name ? `Install ${name}` : "Install app";
    case "open_external": {
      const url = typeof args.url === "string" ? args.url : "";
      return url ? `Open website ${url}` : "Open website";
    }
    case "open_path": {
      const p = typeof args.path === "string" ? args.path : typeof args.rel === "string" ? args.rel : "";
      return p ? `Open path ${p}` : "Open path";
    }
    case "screenshot":
      return "Take a screenshot";
    case "list_apps":
      return "List installed apps";
    case "list_windows":
      return "List open windows";
    case "find_app":
      return name ? `Find app ${name}` : "Find app";
    case "list_dir":
      return `List folder ${typeof args.path === "string" ? args.path : "~"}`;
    default: {
      const hint = JSON.stringify(args);
      const short = hint && hint !== "{}" ? hint.slice(0, 60) : "";
      return short ? `${call.tool} ${short}` : call.tool;
    }
  }
}

/** Labels for every step of a plan, in execution order. */
export function planSteps(calls: NexusToolCall[]): string[] {
  return calls.map((call) => stepLabel(call));
}

/**
 * Return the calls for the steps that are still unfinished, in the order they
 * appear in `task.remaining`. Already-completed steps are skipped so a resumed
 * task never repeats work that already succeeded.
 */
export function remainingCalls(task: PersistentTask, calls: NexusToolCall[]): NexusToolCall[] {
  const byLabel = new Map<string, NexusToolCall>();
  for (const call of calls) {
    const label = stepLabel(call);
    if (!byLabel.has(label)) byLabel.set(label, call);
  }
  const out: NexusToolCall[] = [];
  const seen = new Set<string>();
  for (const label of task.remaining) {
    if (seen.has(label)) continue;
    const call = byLabel.get(label);
    if (call) {
      seen.add(label);
      out.push(call);
    }
  }
  return out;
}

function setNextPlanned(task: PersistentTask, fallbackLabel: string) {
  task.nextPlannedAction = task.remaining[0] || fallbackLabel || "";
}

/**
 * Execute the unfinished steps of a task plan sequentially.
 *
 * - A failed step is recorded in `task.errors`, stays in `task.remaining` for a
 *   later retry, and execution continues with the next step.
 * - A succeeded step is moved to `task.completed` and removed from `remaining`.
 * - Cancellation via `signal` stops before the next step, keeps the unstarted
 *   steps in `remaining`, and marks the task failed with "Cancelled by user."
 * - The task is persisted after every step through `options.save`.
 */
export async function runTask(
  task: PersistentTask,
  calls: NexusToolCall[],
  options: TaskEngineOptions
): Promise<TaskEngineResult> {
  const now = options.now ?? (() => new Date().toISOString());
  const results: TaskStepResult[] = [];
  let cancelled = false;
  let failures = 0;

  const queue = remainingCalls(task, calls);
  const total = queue.length;
  const persist = async () => {
    task.updatedAt = now();
    if (options.save) await options.save(task);
  };

  if (total === 0) {
    if (task.remaining.length === 0 && task.status !== "completed") {
      task.status = "completed";
      task.nextPlannedAction = "";
      await persist();
    }
    return { task, results, cancelled };
  }

  if (task.status !== "active") task.status = "active";

  for (let index = 0; index < queue.length; index += 1) {
    const call = queue[index];
    const label = stepLabel(call);
    if (options.signal?.aborted) {
      cancelled = true;
      task.errors.push("Cancelled by user.");
      task.nextPlannedAction = label;
      break;
    }
    task.nextPlannedAction = label;
    await options.onStepStart?.(call, label, index, total);

    let outcome: { ok: boolean; summary: string; raw?: Record<string, unknown>; denied?: boolean };
    try {
      outcome = await options.execute(call, { label, index, total });
    } catch (err) {
      outcome = {
        ok: false,
        summary: err instanceof Error ? err.message : String(err),
        raw: { ok: false, error: err instanceof Error ? err.message : String(err) }
      };
    }

    const result: TaskStepResult = {
      call,
      label,
      ok: outcome.ok === true,
      denied: outcome.denied === true,
      summary: outcome.summary,
      raw: outcome.raw ?? {}
    };
    results.push(result);

    if (result.ok) {
      task.completed.push(label);
      task.remaining = task.remaining.filter((s) => s !== label);
      task.lastSuccessfulAction = label;
      if (call.tool === "open_app" || call.tool === "install_app" || call.tool === "focus_app") {
        const name = typeof call.args.name === "string" ? call.args.name.trim() : "";
        if (name) task.currentApp = name;
      } else if (call.tool === "close_app") {
        const name = typeof call.args.name === "string" ? call.args.name.trim() : "";
        if (name && task.currentApp.toLowerCase() === name.toLowerCase()) task.currentApp = "";
      }
    } else {
      failures += 1;
      task.errors.push(`${label} failed: ${String(result.summary || "unknown error").slice(0, 300)}`);
    }
    setNextPlanned(task, label);
    await persist();
    await options.onStepDone?.(result, task, index, total);
  }

  if (options.signal?.aborted && !cancelled) {
    cancelled = true;
    if (!task.errors.some((e) => e === "Cancelled by user.")) task.errors.push("Cancelled by user.");
  }

  if (cancelled) {
    task.status = "failed";
  } else if (failures > 0) {
    task.status = "failed";
    if (!task.nextPlannedAction) setNextPlanned(task, results[results.length - 1]?.label ?? "");
  } else if (task.remaining.length === 0) {
    task.status = "completed";
    task.nextPlannedAction = "";
  } else {
    // Some remaining steps had no matching call in this run (plan changed or
    // resumed from model context) — pause so they can be continued later.
    task.status = "paused";
    setNextPlanned(task, "");
  }
  await persist();
  return { task, results, cancelled };
}

/** Final user-facing completion report for a task run (per-step outcomes). */
export function formatTaskOutcomes(
  task: PersistentTask,
  results: TaskStepResult[],
  cancelled = false
): string {
  const objective = task.objective || task.originalRequest;
  const failed = results.filter((r) => !r.ok);
  const header = cancelled
    ? `**Cancelled:** ${objective}`
    : failed.length > 0
      ? `**Finished with ${failed.length === 1 ? "an error" : "errors"}:** ${objective}`
      : `**Done:** ${objective}`;
  const lines: string[] = [];
  for (const r of results) {
    const mark = r.ok ? "✅" : r.denied ? "⛔" : "❌";
    const summary = String(r.summary || r.label).trim();
    lines.push(`${mark} ${summary}`);
  }
  if (task.remaining.length > 0 && !cancelled && results.length === 0) {
    lines.push(`Still to do: ${task.remaining.map((s) => `- ${s}`).join(" ")}`);
  }
  if (task.remaining.length > 0 && failed.length > 0) {
    lines.push(`Remaining (will retry on resume): ${task.remaining.map((s) => `- ${s}`).join(" ")}`);
  }
  return [header, ...lines].join("\n");
}
