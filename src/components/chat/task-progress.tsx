"use client";

import { useState } from "react";
import { Check, ChevronDown, ChevronUp, Circle, Loader2, RotateCcw, X } from "lucide-react";
import type { PersistentTask } from "@/lib/desktop";
import { cn } from "@/lib/utils";

interface TaskProgressProps {
  task: PersistentTask | null;
  currentStep?: string | null;
  running?: boolean;
  onCancel?: () => void;
  onResume?: (task: PersistentTask) => void;
}

function statusLabel(task: PersistentTask, running: boolean): string {
  if (running) return "Working";
  if (task.status === "completed") return "Completed";
  if (task.status === "failed") return "Finished with errors";
  if (task.status === "paused") return "Paused";
  return "Active";
}

/**
 * Live task progress card — original objective, completed steps, current
 * action, remaining steps, errors, cancel and resume controls.
 */
export function TaskProgress({ task, currentStep, running = false, onCancel, onResume }: TaskProgressProps) {
  const [expanded, setExpanded] = useState(true);
  if (!task) return null;

  const completed = task.completed ?? [];
  const remaining = task.remaining ?? [];
  const errors = task.errors ?? [];
  const activeStep = running ? currentStep || task.nextPlannedAction : "";
  const status = statusLabel(task, running);
  const canCancel = running && onCancel;
  const canResume =
    !running && onResume && (task.status === "active" || task.status === "paused" || task.status === "failed");

  return (
    <div className="mb-3 overflow-hidden rounded-xl border border-violet-500/25 bg-ink-900/80 shadow-[0_10px_30px_-18px_rgba(0,0,0,0.9)] backdrop-blur">
      <div className="flex items-center gap-2 px-3.5 py-2.5">
        <span
          className={cn(
            "flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border",
            running
              ? "border-violet-500/40 bg-violet-600/20 text-violet-200"
              : task.status === "completed"
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                : task.status === "failed"
                  ? "border-red-500/40 bg-red-500/10 text-red-300"
                  : "border-ink-600 bg-ink-800 text-muted"
          )}
        >
          {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : task.status === "completed" ? <Check className="h-3.5 w-3.5" /> : <Circle className="h-3.5 w-3.5" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold text-fg" title={task.objective || task.originalRequest}>
            {task.objective || task.originalRequest}
          </p>
          <p className="text-[11px] text-muted">
            {status} · {completed.length} done{remaining.length ? ` · ${remaining.length} remaining` : ""}
          </p>
        </div>
        {canCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-1 text-[11px] font-medium text-red-200 transition hover:bg-red-500/20"
          >
            Cancel
          </button>
        )}
        {canResume && (
          <button
            type="button"
            onClick={() => onResume(task)}
            className="inline-flex items-center gap-1 rounded-lg border border-violet-500/40 bg-violet-600/20 px-2.5 py-1 text-[11px] font-medium text-violet-100 transition hover:bg-violet-600/30"
          >
            <RotateCcw className="h-3 w-3" /> Resume
          </button>
        )}
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="rounded-lg p-1 text-muted transition hover:bg-ink-800 hover:text-fg"
          title={expanded ? "Hide details" : "Show details"}
        >
          {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>
      </div>

      {expanded && (
        <div className="max-h-52 space-y-1.5 overflow-y-auto border-t border-ink-700/60 px-3.5 py-2.5 text-[11.5px]">
          {completed.map((s, i) => (
            <div key={`c-${i}`} className="flex items-start gap-2 text-emerald-300/90">
              <Check className="mt-0.5 h-3 w-3 shrink-0" />
              <span className="min-w-0 break-words">{s}</span>
            </div>
          ))}
          {activeStep && (
            <div className="flex items-start gap-2 text-violet-200">
              <Loader2 className="mt-0.5 h-3 w-3 shrink-0 animate-spin" />
              <span className="min-w-0 break-words">{activeStep}</span>
            </div>
          )}
          {remaining.map((s, i) => (
            <div key={`r-${i}`} className="flex items-start gap-2 text-muted">
              <Circle className="mt-0.5 h-3 w-3 shrink-0" />
              <span className="min-w-0 break-words">{s}</span>
            </div>
          ))}
          {errors.length > 0 && (
            <div className="mt-1 space-y-1 border-t border-ink-700/60 pt-1.5">
              {errors.slice(-4).map((e, i) => (
                <div key={`e-${i}`} className="flex items-start gap-2 text-red-300/90">
                  <X className="mt-0.5 h-3 w-3 shrink-0" />
                  <span className="min-w-0 break-words">{e}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface TaskHistoryProps {
  tasks: PersistentTask[];
  onResume?: (task: PersistentTask) => void;
  onClose: () => void;
}

/** Compact task history list — recent tasks with status and resume. */
export function TaskHistory({ tasks, onResume, onClose }: TaskHistoryProps) {
  return (
    <div className="mb-3 overflow-hidden rounded-xl border border-ink-700/70 bg-ink-900/85 backdrop-blur">
      <div className="flex items-center justify-between px-3.5 py-2.5">
        <p className="text-xs font-semibold text-fg">Task history</p>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1 text-muted transition hover:bg-ink-800 hover:text-fg"
          title="Close task history"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="max-h-64 divide-y divide-ink-800 overflow-y-auto border-t border-ink-700/60">
        {tasks.length === 0 && <p className="px-3.5 py-3 text-[11.5px] text-muted">No tasks recorded yet.</p>}
        {tasks.slice(0, 25).map((t) => (
          <div key={t.id} className="flex items-center gap-2 px-3.5 py-2 text-[11.5px]">
            <span
              className={cn(
                "h-1.5 w-1.5 shrink-0 rounded-full",
                t.status === "completed"
                  ? "bg-emerald-400"
                  : t.status === "failed"
                    ? "bg-red-400"
                    : t.status === "paused"
                      ? "bg-amber-400"
                      : "bg-violet-400"
              )}
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-fg" title={t.objective || t.originalRequest}>
                {t.objective || t.originalRequest}
              </p>
              <p className="truncate text-[10.5px] text-muted">
                {t.status} · {t.completed.length} done{t.remaining.length ? ` · ${t.remaining.length} left` : ""}
                {t.updatedAt ? ` · ${new Date(t.updatedAt).toLocaleString()}` : ""}
              </p>
            </div>
            {onResume && (t.status === "active" || t.status === "paused") && t.remaining.length > 0 && (
              <button
                type="button"
                onClick={() => onResume(t)}
                className="rounded-lg border border-violet-500/40 bg-violet-600/20 px-2 py-0.5 text-[10.5px] font-medium text-violet-100 transition hover:bg-violet-600/30"
              >
                Resume
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
