"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronRight,
  FileText,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  Play,
  Search,
  ShieldOff,
  Terminal,
  Wrench
} from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { formatThoughtDuration } from "@/components/chat/thought-block";

export interface ToolActivityState {
  name: string;
  status: "running" | "done" | "error" | "denied";
}

export interface ToolStep {
  tool: ToolActivityState;
  body: string;
}

const TOOL_META: Record<string, { label: string; icon: typeof Wrench }> = {
  read_file: { label: "Read file", icon: FileText },
  write_file: { label: "Write file", icon: FileText },
  list_dir: { label: "List folder", icon: FolderOpen },
  make_dir: { label: "Create folder", icon: FolderOpen },
  run_command: { label: "Run command", icon: Terminal },
  open_app: { label: "Open app", icon: Play },
  install_app: { label: "Install app", icon: Play },
  open_external: { label: "Open website", icon: Globe },
  open_path: { label: "Open path", icon: FolderOpen },
  screenshot: { label: "Take screenshot", icon: Search },
  system_info: { label: "System info", icon: Wrench },
  web_search: { label: "Web search", icon: Search },
  web_fetch: { label: "Fetch page", icon: Globe },
  project_read: { label: "Read project file", icon: FileText },
  project_write: { label: "Write project file", icon: FileText },
  project_list: { label: "List project files", icon: FolderOpen },
  write_project_file: { label: "Write project file", icon: FileText },
  read_project_file: { label: "Read project file", icon: FileText },
  list_project_files: { label: "List project files", icon: FolderOpen },
  delete_project_file: { label: "Delete project file", icon: FileText },
  search_project_files: { label: "Search project files", icon: Search },
  run_project_command: { label: "Run project command", icon: Terminal },
  generate_image: { label: "Generate image", icon: ImageIcon }
};

function meta(name: string) {
  return TOOL_META[name] ?? { label: name.replace(/_/g, " "), icon: Wrench };
}

function tryParse(body: string): { ok: true; value: unknown } | { ok: false } {
  const trimmed = body.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return { ok: false };
  try {
    return { ok: true, value: JSON.parse(trimmed) };
  } catch {
    return { ok: false };
  }
}

/** Turn a raw tool error into one short human-readable sentence. */
function friendlyError(body: string): string {
  const parsed = tryParse(body);
  let raw = "";
  if (parsed.ok && parsed.value && typeof parsed.value === "object") {
    const err = (parsed.value as { error?: unknown }).error;
    if (typeof err === "string") raw = err;
  } else {
    raw = body.trim();
  }
  if (!raw) return "Something went wrong";
  if (/ENOENT/i.test(raw)) {
    if (/scandir|list/i.test(raw)) return "That folder doesn't exist";
    return "File not found";
  }
  if (/EACCES|EPERM/i.test(raw)) return "Permission denied";
  if (/ETIMEDOUT|timed out/i.test(raw)) return "The command timed out";
  if (/fetch failed|ENOTFOUND|getaddrinfo/i.test(raw)) return "Couldn't reach that address";
  return raw.split("\n")[0].slice(0, 140);
}

/** Target preview shown while a step is running (the command / path / query). */
function targetPreview(body: string): string {
  const line = body.trim().split("\n")[0] ?? "";
  return line.length > 120 ? line.slice(0, 120) + "…" : line;
}

/** Pretty-print + colorize a JSON value with muted token colors. */
function JsonValue({ value, depth = 0 }: { value: unknown; depth?: number }) {
  const pad = { paddingLeft: depth ? 14 : 0 };
  if (value === null || value === undefined) return <span className="text-muted/70">null</span>;
  if (typeof value === "string") {
    const s = value.length > 600 ? value.slice(0, 600) + "…" : value;
    return <span className="text-emerald-300/90">&quot;{s}&quot;</span>;
  }
  if (typeof value === "number") return <span className="text-orange-300/90">{String(value)}</span>;
  if (typeof value === "boolean") return <span className="text-sky-300/90">{String(value)}</span>;
  if (Array.isArray(value)) {
    if (value.length === 0) return <span className="text-muted/70">[]</span>;
    return (
      <div>
        <span className="text-muted/70">[</span>
        {value.map((v, i) => (
          <div key={i} style={pad}>
            <JsonValue value={v} depth={depth + 1} />
            {i < value.length - 1 && <span className="text-muted/50">,</span>}
          </div>
        ))}
        <span className="text-muted/70">]</span>
      </div>
    );
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return <span className="text-muted/70">{"{}"}</span>;
    return (
      <div>
        <span className="text-muted/70">{"{"}</span>
        {entries.map(([k, v], i) => (
          <div key={k} style={{ paddingLeft: depth ? 14 : 0 }}>
            <span className="text-violet-300/90">&quot;{k}&quot;</span>
            <span className="text-muted/60">: </span>
            <JsonValue value={v} depth={depth + 1} />
            {i < entries.length - 1 && <span className="text-muted/50">,</span>}
          </div>
        ))}
        <span className="text-muted/70">{"}"}</span>
      </div>
    );
  }
  return <span className="text-muted/80">{String(value)}</span>;
}

function StepIcon({ status, className }: { status: ToolActivityState["status"]; className?: string }) {
  if (status === "running") return <Spinner className={cn("h-3.5 w-3.5 text-violet-300", className)} />;
  if (status === "error") return <AlertTriangle className={cn("h-3.5 w-3.5 text-rose-400", className)} />;
  if (status === "denied") return <ShieldOff className={cn("h-3.5 w-3.5 text-amber-300", className)} />;
  return <Check className={cn("h-3.5 w-3.5 text-emerald-400", className)} />;
}

/**
 * One polished, collapsible activity card for a whole chain of tool calls.
 * Header flips "Thinking" (a tool is running) → "Working" (model is generating
 * the next step) → "Done · N steps". Click to expand the timeline; each step
 * can be expanded again to inspect its colorized output.
 */
export function ToolRun({
  steps,
  working
}: {
  steps: ToolStep[];
  /** True while the following assistant reply is still being generated. */
  working?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [openStep, setOpenStep] = useState<number | null>(null);

  const running = steps.some((s) => s.tool.status === "running");
  const live = running || Boolean(working);

  // Live elapsed timer while the chain runs, frozen duration once it finishes.
  const startRef = useRef<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [frozenMs, setFrozenMs] = useState<number | null>(null);
  useEffect(() => {
    if (live && startRef.current === null) {
      startRef.current = Date.now();
      setNow(Date.now());
    }
  }, [live]);
  useEffect(() => {
    if (!live) return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [live]);
  useEffect(() => {
    if (!live && startRef.current !== null && frozenMs === null) {
      setFrozenMs(Math.max(0, Date.now() - startRef.current));
    }
  }, [live, frozenMs]);
  const durationMs = live
    ? startRef.current
      ? Math.max(0, now - startRef.current)
      : 0
    : (frozenMs ?? 0);
  const durationText = durationMs >= 1000 ? formatThoughtDuration(durationMs) : "";
  const current = running ? steps.find((s) => s.tool.status === "running") : undefined;
  const last = steps[steps.length - 1];
  const activeName = (current ?? last)?.tool.name ?? "";
  const active = meta(activeName);
  const ActiveIcon = active.icon;
  const hasError = steps.some((s) => s.tool.status === "error" || s.tool.status === "denied");
  const count = steps.length;
  const statusWord = running ? "Thinking" : live ? "Working" : hasError ? "Finished with errors" : "Step done";

  return (
    <div className="w-full max-w-[85%] animate-fade-up">
      <div
        className={cn(
          "relative overflow-hidden rounded-2xl border backdrop-blur-sm transition-colors duration-300",
          live
            ? "border-violet-500/35 bg-ink-850/70 shadow-[0_0_32px_-16px_rgba(139,92,246,0.55)]"
            : hasError
              ? "border-rose-500/25 bg-ink-850/60"
              : "border-ink-700/60 bg-ink-850/50"
        )}
      >
        {live && (
          <div className="pointer-events-none absolute inset-x-0 top-0 h-px overflow-hidden">
            <div className="h-full w-1/3 animate-working-bar bg-gradient-to-r from-transparent via-violet-400 to-transparent" />
          </div>
        )}

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left"
          aria-expanded={open}
        >
          <span
            className={cn(
              "grid h-6 w-6 shrink-0 place-items-center rounded-full border transition-colors",
              live
                ? "border-violet-500/40 bg-violet-500/15 text-violet-300"
                : hasError
                  ? "border-rose-500/30 bg-rose-500/10"
                  : "border-emerald-500/25 bg-emerald-500/10"
            )}
          >
            {live ? <Spinner className="h-3.5 w-3.5" /> : <StepIcon status={hasError ? "error" : "done"} />}
          </span>

          <span className="flex min-w-0 flex-1 items-center gap-2">
            <span
              className={cn(
                "text-[13px] font-semibold tracking-tight",
                live ? "text-shimmer" : hasError ? "text-rose-200/90" : "text-fg/90"
              )}
            >
              {statusWord}
            </span>

            {live ? (
              <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-ink-600/60 bg-ink-900/70 px-2 py-0.5 text-[11px] text-muted">
                <ActiveIcon className="h-3 w-3 shrink-0 text-violet-300/80" />
                <span className="truncate">{active.label}</span>
                {current?.body.trim() ? (
                  <span className="truncate font-mono text-[10.5px] text-muted/60">
                    · {targetPreview(current.body)}
                  </span>
                ) : null}
              </span>
            ) : (
              <span className="text-[11.5px] text-muted/70">
                {count} step{count === 1 ? "" : "s"}
                {durationText ? ` · ${durationText}` : ""}
              </span>
            )}
          </span>

          <ChevronRight
            className={cn(
              "h-3.5 w-3.5 shrink-0 text-muted/50 transition-transform duration-200",
              open && "rotate-90"
            )}
          />
        </button>

        {open && (
          <div className="border-t border-ink-700/50 bg-ink-950/30 px-2.5 py-2">
            <ol className="space-y-0.5">
              {steps.map((s, i) => {
                const m = meta(s.tool.name);
                const Icon = m.icon;
                const runningStep = s.tool.status === "running";
                const failed = s.tool.status === "error";
                const denied = s.tool.status === "denied";
                const parsed = tryParse(s.body);
                const isOpen = openStep === i;
                const hasOutput = !runningStep && s.body.trim().length > 0;
                return (
                  <li key={i}>
                    <button
                      type="button"
                      onClick={() => hasOutput && setOpenStep(isOpen ? null : i)}
                      className={cn(
                        "group/step flex w-full items-start gap-2.5 rounded-xl px-2 py-1.5 text-left transition-colors",
                        hasOutput && "hover:bg-ink-800/50"
                      )}
                    >
                      <span className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center">
                        <StepIcon status={s.tool.status} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <Icon className="h-3 w-3 shrink-0 text-muted/60" />
                          <span
                            className={cn(
                              "text-[12.5px] font-medium",
                              failed ? "text-rose-200/90" : "text-fg/85"
                            )}
                          >
                            {m.label}
                          </span>
                          {runningStep && (
                            <span className="text-[11px] text-violet-300/80">running…</span>
                          )}
                        </span>
                        {runningStep && s.body.trim() && (
                          <span className="mt-0.5 block truncate font-mono text-[11px] text-muted/70">
                            {targetPreview(s.body)}
                          </span>
                        )}
                        {failed && (
                          <span className="mt-0.5 block text-[11.5px] text-rose-300/85">
                            {friendlyError(s.body)}
                          </span>
                        )}
                        {denied && (
                          <span className="mt-0.5 block text-[11.5px] text-amber-200/70">
                            You declined this action
                          </span>
                        )}
                      </span>
                      {hasOutput && (
                        <ChevronRight
                          className={cn(
                            "mt-0.5 h-3 w-3 shrink-0 text-muted/40 transition-transform duration-200",
                            isOpen && "rotate-90"
                          )}
                        />
                      )}
                    </button>
                    {isOpen && hasOutput && (
                      <div className="ml-[26px] mr-2 mb-1.5 mt-0.5 max-h-64 overflow-auto rounded-xl border border-ink-700/50 bg-ink-950/70 px-3 py-2 font-mono text-[11px] leading-5 text-muted animate-fade-in">
                        {parsed.ok ? (
                          <JsonValue value={parsed.value} />
                        ) : (
                          <span className="whitespace-pre-wrap break-words text-muted/80">
                            {s.body.trim()}
                          </span>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          </div>
        )}
      </div>
    </div>
  );
}
