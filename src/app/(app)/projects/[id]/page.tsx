"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Code2,
  Eye,
  FileCode2,
  FilePlus2,
  FolderKanban,
  History,
  Maximize2,
  MessageSquare,
  Monitor,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Settings,
  Smartphone,
  SquareTerminal,
  Trash2,
  X,
  ZoomIn,
  ZoomOut
} from "lucide-react";
import { apiFetch } from "@/lib/client-api";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

interface ProjectFile {
  path: string;
  content: string | null;
  size: number;
  updated_at?: string | null;
}

interface ProjectSettings {
  startCommand?: string;
  buildCommand?: string;
  testCommand?: string;
  installCommand?: string;
  previewPath?: string;
  framework?: string;
}

interface Project {
  id: string;
  name: string;
  description?: string | null;
  conversation_id?: string | null;
  settings?: ProjectSettings | null;
  created_at?: string;
  updated_at?: string;
  dir?: string | null;
}

interface RevisionSummary {
  id: string;
  revision: number;
  label: string;
  kind: string;
  created_at: string;
  fileCount?: number;
}

interface SnapshotFile {
  path: string;
  content: string;
  size: number;
}

interface BuildRow {
  id?: string;
  command: string;
  exit_code: number | null;
  ok: boolean;
  stdout: string;
  stderr: string;
  duration_ms: number;
  created_at?: string;
}

type Tab = "code" | "preview" | "terminal" | "revisions" | "settings";
type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function timeAgo(iso?: string | null) {
  if (!iso) return "";
  const d = new Date(iso).getTime();
  if (!Number.isFinite(d)) return "";
  const s = Math.max(0, Math.round((Date.now() - d) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

type DiffRow = { type: "same" | "add" | "del"; text: string };

/** Small LCS line diff; falls back to prefix/suffix diff for very large files. */
function diffLines(before: string, after: string): DiffRow[] {
  const a = before.split("\n");
  const b = after.split("\n");
  if (a.length * b.length > 400_000) {
    const out: DiffRow[] = [];
    let start = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
    let endA = a.length - 1;
    let endB = b.length - 1;
    while (endA >= start && endB >= start && a[endA] === b[endB]) {
      endA -= 1;
      endB -= 1;
    }
    for (let i = 0; i < start; i++) out.push({ type: "same", text: a[i] });
    for (let i = start; i <= endA; i++) out.push({ type: "del", text: a[i] });
    for (let i = start; i <= endB; i++) out.push({ type: "add", text: b[i] });
    for (let i = endA + 1; i < a.length; i++) out.push({ type: "same", text: a[i] });
    return out;
  }
  const n = a.length;
  const m = b.length;
  const dp: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out: DiffRow[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ type: "same", text: a[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ type: "del", text: a[i] });
      i += 1;
    } else {
      out.push({ type: "add", text: b[j] });
      j += 1;
    }
  }
  while (i < n) out.push({ type: "del", text: a[i++] });
  while (j < m) out.push({ type: "add", text: b[j++] });
  return out;
}

export default function ProjectWorkspacePage() {
  const params = useParams<{ id: string }>();
  const projectId = Array.isArray(params?.id) ? params.id[0] : (params?.id ?? "");

  const [project, setProject] = useState<Project | null>(null);
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [activePath, setActivePath] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("code");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveMessage, setSaveMessage] = useState("");
  const [lastRevision, setLastRevision] = useState<number | null>(null);

  const [newFileOpen, setNewFileOpen] = useState(false);
  const [newFilePath, setNewFilePath] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);

  // Preview
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "mobile" | "tablet">("desktop");
  const [previewZoom, setPreviewZoom] = useState(100);
  const [previewKey, setPreviewKey] = useState(0);
  const previewWrapRef = useRef<HTMLDivElement | null>(null);

  // Revisions
  const [revisions, setRevisions] = useState<RevisionSummary[]>([]);
  const [revisionsLoading, setRevisionsLoading] = useState(false);
  const [viewingRev, setViewingRev] = useState<RevisionSummary | null>(null);
  const [viewFiles, setViewFiles] = useState<SnapshotFile[]>([]);
  const [viewLoading, setViewLoading] = useState(false);
  const [comparePath, setComparePath] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);

  // Terminal
  const [cmd, setCmd] = useState("");
  const [cmdRunning, setCmdRunning] = useState(false);
  const [builds, setBuilds] = useState<BuildRow[]>([]);
  const termEndRef = useRef<HTMLDivElement | null>(null);

  // Settings form
  const [settingsName, setSettingsName] = useState("");
  const [settingsDesc, setSettingsDesc] = useState("");
  const [settingsCfg, setSettingsCfg] = useState<ProjectSettings>({});
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsSaved, setSettingsSaved] = useState(false);

  const draftsRef = useRef<Record<string, string>>({});
  const filesRef = useRef<ProjectFile[]>([]);
  const activePathRef = useRef<string | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const revisionsTimerRef = useRef<number | null>(null);
  draftsRef.current = drafts;
  filesRef.current = files;
  activePathRef.current = activePath;

  const loadProject = useCallback(async () => {
    try {
      const res = await apiFetch<{ project: Project; files: ProjectFile[] }>(`/api/projects/${projectId}`);
      setProject(res.project);
      setFiles(res.files ?? []);
      setSettingsName(res.project.name ?? "");
      setSettingsDesc(res.project.description ?? "");
      setSettingsCfg(res.project.settings ?? {});
      setActivePath((prev) => {
        if (prev && res.files?.some((f) => f.path === prev)) return prev;
        const index = res.files?.find((f) => /(^|\/)index\.html?$/i.test(f.path));
        return index?.path ?? res.files?.[0]?.path ?? null;
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load project");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  const loadRevisions = useCallback(async () => {
    setRevisionsLoading(true);
    try {
      const res = await apiFetch<{ revisions: RevisionSummary[] }>(`/api/projects/${projectId}/revisions?limit=80`);
      setRevisions(res.revisions ?? []);
    } catch {
      // keep previous list
    } finally {
      setRevisionsLoading(false);
    }
  }, [projectId]);

  const loadBuilds = useCallback(async () => {
    try {
      const res = await apiFetch<{ builds: BuildRow[] }>(`/api/projects/${projectId}/terminal`);
      setBuilds(res.builds ?? []);
    } catch {
      // history is optional
    }
  }, [projectId]);

  useEffect(() => {
    if (!projectId) return;
    void loadProject();
    void loadBuilds();
    void loadRevisions();
  }, [projectId, loadProject, loadBuilds, loadRevisions]);

  const scheduleRevisionsReload = useCallback(() => {
    if (revisionsTimerRef.current) window.clearTimeout(revisionsTimerRef.current);
    revisionsTimerRef.current = window.setTimeout(() => void loadRevisions(), 700);
  }, [loadRevisions]);

  const saveFile = useCallback(
    async (path: string): Promise<boolean> => {
      const draft = draftsRef.current[path];
      if (draft === undefined) return true;
      const saved = filesRef.current.find((f) => f.path === path)?.content ?? "";
      if (draft === saved) return true;
      setSaveState("saving");
      setSaveMessage("Saving…");
      try {
        const res = await apiFetch<{ file: { path: string; size: number }; revision: number | null }>(
          `/api/projects/${projectId}/files`,
          {
            method: "POST",
            body: JSON.stringify({ path, content: draft, label: `Saved ${path}` })
          }
        );
        setFiles((prev) =>
          prev.map((f) =>
            f.path === path
              ? { ...f, content: draft, size: res.file.size, updated_at: new Date().toISOString() }
              : f
          )
        );
        setDrafts((prev) => {
          if (prev[path] !== draft) return prev;
          const next = { ...prev };
          delete next[path];
          return next;
        });
        setLastRevision(res.revision);
        setSaveState("saved");
        setSaveMessage(res.revision ? `Saved · rev ${res.revision}` : "Saved");
        window.dispatchEvent(new Event("nexus:projects"));
        if (/\.(html?|css|js|mjs|svg)$/i.test(path)) setPreviewKey((k) => k + 1);
        scheduleRevisionsReload();
        return true;
      } catch (e) {
        setSaveState("error");
        setSaveMessage(e instanceof Error ? `Save failed: ${e.message}` : "Save failed");
        return false;
      }
    },
    [projectId, scheduleRevisionsReload]
  );

  // Autosave the active draft one second after the last keystroke.
  useEffect(() => {
    const path = activePath;
    if (!path) return;
    const draft = drafts[path];
    const saved = files.find((f) => f.path === path)?.content ?? "";
    if (draft === undefined || draft === saved) return;
    setSaveState("dirty");
    setSaveMessage("Unsaved changes");
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void saveFile(path);
    }, 1000);
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [drafts, files, activePath, saveFile]);

  // Warn before closing the tab/window with unsaved work.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      const dirty = Object.keys(draftsRef.current).some((p) => {
        const saved = filesRef.current.find((f) => f.path === p)?.content ?? "";
        return draftsRef.current[p] !== saved;
      });
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  const activeFile = useMemo(() => files.find((f) => f.path === activePath) ?? null, [files, activePath]);
  const activeContent = activePath ? (drafts[activePath] ?? activeFile?.content ?? "") : "";
  const dirtyPaths = useMemo(
    () =>
      Object.keys(drafts).filter((p) => {
        const saved = files.find((f) => f.path === p)?.content ?? "";
        return drafts[p] !== saved;
      }),
    [drafts, files]
  );

  const selectFile = async (path: string) => {
    if (path === activePath) return;
    if (activePathRef.current && draftsRef.current[activePathRef.current] !== undefined) {
      void saveFile(activePathRef.current);
    }
    setActivePath(path);
    setTab("code");
  };

  const createFile = async () => {
    const raw = newFilePath.trim().replace(/\\/g, "/").replace(/^\/+/, "");
    if (!raw) return;
    setError(null);
    try {
      const res = await apiFetch<{ file: { path: string; size: number }; revision: number | null }>(
        `/api/projects/${projectId}/files`,
        { method: "POST", body: JSON.stringify({ path: raw, content: "", label: `Created ${raw}` }) }
      );
      setFiles((prev) =>
        [...prev.filter((f) => f.path !== res.file.path), { path: res.file.path, content: "", size: 0, updated_at: new Date().toISOString() }].sort(
          (a, b) => a.path.localeCompare(b.path)
        )
      );
      setActivePath(res.file.path);
      setTab("code");
      setNewFilePath("");
      setNewFileOpen(false);
      scheduleRevisionsReload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create file");
    }
  };

  const deleteFile = async (path: string) => {
    setDeleteConfirm(null);
    setError(null);
    try {
      await apiFetch(`/api/projects/${projectId}/files?path=${encodeURIComponent(path)}`, { method: "DELETE" });
      setFiles((prev) => prev.filter((f) => f.path !== path));
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[path];
        return next;
      });
      if (activePathRef.current === path) {
        const next = filesRef.current.find((f) => f.path !== path)?.path ?? null;
        setActivePath(next);
      }
      scheduleRevisionsReload();
      setPreviewKey((k) => k + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete file");
    }
  };

  const runCommand = async (override?: string) => {
    const command = (override ?? cmd).trim();
    if (!command || cmdRunning) return;
    setCmdRunning(true);
    setError(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        exitCode: number | null;
        stdout: string;
        stderr: string;
        error?: string;
        durationMs?: number;
        revision?: number | null;
      }>(`/api/projects/${projectId}/terminal`, {
        method: "POST",
        body: JSON.stringify({ command })
      });
      setBuilds((prev) => [
        {
          command,
          exit_code: res.exitCode ?? null,
          ok: res.ok,
          stdout: res.stdout ?? "",
          stderr: res.stderr || res.error || "",
          duration_ms: res.durationMs ?? 0,
          created_at: new Date().toISOString()
        },
        ...prev
      ]);
      if (!override) setCmd("");
      if (res.revision) {
        setLastRevision(res.revision);
        scheduleRevisionsReload();
      }
      window.setTimeout(() => termEndRef.current?.scrollIntoView({ block: "end" }), 30);
    } catch (e) {
      setBuilds((prev) => [
        {
          command,
          exit_code: null,
          ok: false,
          stdout: "",
          stderr: e instanceof Error ? e.message : "Command failed to run",
          duration_ms: 0,
          created_at: new Date().toISOString()
        },
        ...prev
      ]);
    } finally {
      setCmdRunning(false);
    }
  };

  const openRevision = async (rev: RevisionSummary) => {
    setViewingRev(rev);
    setViewFiles([]);
    setComparePath(null);
    setViewLoading(true);
    try {
      const res = await apiFetch<{ revision: { snapshot?: { files?: SnapshotFile[] } } }>(
        `/api/projects/${projectId}/revisions/${rev.id}`
      );
      const list = res.revision.snapshot?.files ?? [];
      setViewFiles(list);
      setComparePath(list[0]?.path ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load revision");
    } finally {
      setViewLoading(false);
    }
  };

  const restoreRevision = async (rev: RevisionSummary) => {
    if (restoring) return;
    setRestoring(true);
    setError(null);
    try {
      await apiFetch(`/api/projects/${projectId}/revisions/${rev.id}`, { method: "POST" });
      setDrafts({});
      setViewingRev(null);
      await loadProject();
      await loadRevisions();
      setPreviewKey((k) => k + 1);
      setSaveState("saved");
      setSaveMessage(`Restored rev ${rev.revision}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Restore failed");
    } finally {
      setRestoring(false);
    }
  };

  const saveSettings = async () => {
    if (!project) return;
    setSettingsSaving(true);
    setSettingsSaved(false);
    setError(null);
    try {
      await apiFetch(`/api/projects/${projectId}`, {
        method: "PATCH",
        body: JSON.stringify({ name: settingsName.trim() || project.name, description: settingsDesc, settings: settingsCfg })
      });
      setProject((prev) => (prev ? { ...prev, name: settingsName.trim() || prev.name, description: settingsDesc, settings: settingsCfg } : prev));
      setSettingsSaved(true);
      window.dispatchEvent(new Event("nexus:projects"));
      window.setTimeout(() => setSettingsSaved(false), 1800);
      setPreviewKey((k) => k + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save settings");
    } finally {
      setSettingsSaving(false);
    }
  };

  const previewSrc = `/api/projects/${projectId}/preview/?v=${previewKey}`;
  const presetCommands = useMemo(() => {
    const cfg = project?.settings ?? {};
    const list = [cfg.installCommand, cfg.buildCommand, cfg.testCommand, cfg.startCommand].filter(
      (c): c is string => Boolean(c && c.trim())
    );
    return Array.from(new Set(list));
  }, [project]);

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center bg-[var(--chat-bg)]">
        <Spinner className="h-5 w-5 text-muted" />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-[var(--chat-bg)] p-8 text-center">
        <FolderKanban className="h-8 w-8 text-muted/50" />
        <p className="text-sm text-muted">{error || "Project not found"}</p>
        <Link href="/projects" className="btn-secondary px-3.5 py-2 text-xs">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to projects
        </Link>
      </div>
    );
  }

  const compareOld = comparePath ? viewFiles.find((f) => f.path === comparePath) : null;
  const compareCurrent = comparePath ? (drafts[comparePath] ?? files.find((f) => f.path === comparePath)?.content ?? "") : "";
  const compareMissing = Boolean(comparePath && viewFiles.length > 0 && compareOld && !files.some((f) => f.path === comparePath));
  const diffRows = compareOld ? diffLines(compareOld.content, compareMissing ? "" : compareCurrent) : [];

  const previewFrame = (
    <div
      ref={previewWrapRef}
      className={cn(
        "flex h-full min-h-[420px] flex-col overflow-hidden rounded-2xl border border-ink-700/70 bg-ink-950",
        "preview-fullscreen-target"
      )}
    >
      <div className="flex flex-wrap items-center gap-1.5 border-b border-ink-700/70 bg-ink-900/80 px-2.5 py-2">
        <div className="flex items-center gap-0.5 rounded-lg border border-ink-700/70 bg-ink-950/60 p-0.5">
          {(
            [
              { id: "desktop", label: "Desktop", icon: Monitor },
              { id: "tablet", label: "Tablet", icon: Eye },
              { id: "mobile", label: "Mobile", icon: Smartphone }
            ] as const
          ).map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => setPreviewDevice(d.id)}
              aria-pressed={previewDevice === d.id}
              title={`${d.label} view`}
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition",
                previewDevice === d.id ? "bg-violet-500/20 text-violet-100" : "text-muted hover:text-fg"
              )}
            >
              <d.icon className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{d.label}</span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-0.5 rounded-lg border border-ink-700/70 bg-ink-950/60 p-0.5">
          <button
            type="button"
            onClick={() => setPreviewZoom((z) => Math.max(50, z - 10))}
            className="rounded-md p-1 text-muted transition hover:bg-ink-800 hover:text-fg"
            aria-label="Zoom out"
            title="Zoom out"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="w-10 text-center font-mono text-[11px] text-muted">{previewZoom}%</span>
          <button
            type="button"
            onClick={() => setPreviewZoom((z) => Math.min(150, z + 10))}
            className="rounded-md p-1 text-muted transition hover:bg-ink-800 hover:text-fg"
            aria-label="Zoom in"
            title="Zoom in"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            onClick={() => setPreviewKey((k) => k + 1)}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-muted transition hover:bg-ink-800 hover:text-fg"
            title="Refresh preview"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
          <a
            href={previewSrc}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-muted transition hover:bg-ink-800 hover:text-fg"
            title="Open preview in a new tab/window"
          >
            <Maximize2 className="h-3.5 w-3.5" /> Open
          </a>
          <button
            type="button"
            onClick={() => {
              const el = previewWrapRef.current;
              if (!el) return;
              if (document.fullscreenElement) void document.exitFullscreen();
              else void el.requestFullscreen?.();
            }}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-muted transition hover:bg-ink-800 hover:text-fg"
            title="Full screen preview"
          >
            <Maximize2 className="h-3.5 w-3.5" /> Full screen
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto bg-[#0a0a0f] p-3">
        <div
          className="mx-auto h-full origin-top transition-[width] duration-200"
          style={{
            width: previewDevice === "mobile" ? 390 : previewDevice === "tablet" ? 768 : "100%",
            maxWidth: "100%",
            zoom: previewZoom / 100
          }}
        >
          <iframe
            key={previewKey}
            title={`${project.name} preview`}
            src={previewSrc}
            className="h-full min-h-[520px] w-full rounded-xl border border-ink-700/70 bg-white shadow-2xl"
            sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-downloads"
          />
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--chat-bg)]">
      {/* Workspace header */}
      <header className="flex flex-wrap items-center gap-3 border-b border-ink-700/60 bg-[var(--panel-bg)] px-4 py-2.5">
        <Link
          href="/projects"
          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-muted transition hover:bg-ink-800/60 hover:text-fg"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Projects
        </Link>
        <div className="flex min-w-0 items-center gap-2">
          <FolderKanban className="h-4 w-4 shrink-0 text-violet-300" />
          <h1 className="truncate text-sm font-semibold text-fg">{project.name}</h1>
          {project.settings?.framework && (
            <span className="rounded-full border border-ink-700 px-2 py-0.5 text-[10px] text-muted">{project.settings.framework}</span>
          )}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px]",
              saveState === "error"
                ? "border-red-500/40 bg-red-500/10 text-red-300"
                : saveState === "saving" || saveState === "dirty"
                  ? "border-amber-500/40 bg-amber-500/10 text-amber-200"
                  : "border-ink-700 text-muted"
            )}
            aria-live="polite"
          >
            {saveState === "saving" && <Spinner className="h-3 w-3" />}
            {saveState === "saved" && <Check className="h-3 w-3 text-emerald-400" />}
            {saveMessage || (dirtyPaths.length > 0 ? `${dirtyPaths.length} unsaved` : "All changes saved")}
          </span>
          <Link
            href={`/chat?project=${project.id}`}
            className="btn-secondary px-3 py-1.5 text-xs"
            title="Open a chat attached to this project"
          >
            <MessageSquare className="h-3.5 w-3.5" /> Build with AI
          </Link>
        </div>
      </header>

      {error && (
        <div className="flex items-center justify-between gap-3 border-b border-red-500/30 bg-red-500/10 px-4 py-2 text-xs text-red-200">
          <span className="min-w-0 truncate">{error}</span>
          <button type="button" onClick={() => setError(null)} className="rounded p-0.5 hover:bg-red-500/20" aria-label="Dismiss error">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* File explorer */}
        <aside className="flex max-h-56 w-full shrink-0 flex-col border-b border-ink-700/60 bg-[var(--sidebar-bg)] lg:max-h-none lg:w-64 lg:border-b-0 lg:border-r">
          <div className="flex items-center justify-between px-3 py-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted/70">
              Explorer · {files.length} file{files.length === 1 ? "" : "s"}
            </p>
            <button
              type="button"
              onClick={() => setNewFileOpen((v) => !v)}
              className="rounded-md p-1 text-muted transition hover:bg-ink-800 hover:text-fg"
              title="New file"
              aria-label="New file"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
            </button>
          </div>
          {newFileOpen && (
            <div className="flex items-center gap-1 px-2 pb-2">
              <input
                autoFocus
                value={newFilePath}
                onChange={(e) => setNewFilePath(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void createFile();
                  if (e.key === "Escape") setNewFileOpen(false);
                }}
                placeholder="src/app.js"
                aria-label="New file path"
                className="min-w-0 flex-1 rounded-lg border border-ink-700 bg-ink-950/70 px-2 py-1 text-[12px] text-fg outline-none focus:border-violet-500/60"
              />
              <button type="button" onClick={() => void createFile()} className="rounded-md p-1.5 text-violet-300 hover:bg-ink-800" aria-label="Create file">
                <Check className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
            {files.length === 0 ? (
              <p className="px-2 py-3 text-[12px] text-muted/60">No files yet. Create one or ask the AI to build the app.</p>
            ) : (
              <ul className="space-y-0.5">
                {files.map((f) => {
                  const isActive = f.path === activePath;
                  const dirty = dirtyPaths.includes(f.path);
                  return (
                    <li key={f.path} className="group relative">
                      <button
                        type="button"
                        onClick={() => void selectFile(f.path)}
                        data-active={isActive ? "true" : undefined}
                        className={cn(
                          "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 pr-7 text-left text-[12px] transition",
                          isActive ? "bg-violet-600/15 text-violet-100" : "text-muted hover:bg-ink-800/60 hover:text-fg"
                        )}
                        title={f.path}
                      >
                        <FileCode2 className="h-3.5 w-3.5 shrink-0 opacity-70" />
                        <span className="min-w-0 flex-1 truncate">{f.path}</span>
                        {dirty && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" title="Unsaved changes" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteConfirm(f.path)}
                        className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-1 text-muted/50 opacity-0 transition hover:bg-red-500/15 hover:text-red-300 group-hover:opacity-100 focus:opacity-100"
                        aria-label={`Delete ${f.path}`}
                        title="Delete file"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <div className="hidden border-t border-ink-700/60 px-3 py-2 text-[10.5px] text-muted/60 lg:block">
            {lastRevision ? `Latest revision: #${lastRevision}` : "Revisions save on every update"}
          </div>
        </aside>

        {/* Main */}
        <section className="flex min-h-0 min-w-0 flex-1 flex-col">
          <nav className="flex items-center gap-1 overflow-x-auto border-b border-ink-700/60 bg-[var(--panel-bg)] px-3 py-1.5" aria-label="Workspace tabs">
            {(
              [
                { id: "code", label: "Code", icon: Code2 },
                { id: "preview", label: "Preview", icon: Eye },
                { id: "terminal", label: "Terminal", icon: SquareTerminal },
                { id: "revisions", label: "Revisions", icon: History },
                { id: "settings", label: "Settings", icon: Settings }
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                aria-pressed={tab === t.id}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition",
                  tab === t.id ? "bg-violet-600/20 text-violet-100" : "text-muted hover:bg-ink-800/60 hover:text-fg"
                )}
              >
                <t.icon className="h-3.5 w-3.5" /> {t.label}
              </button>
            ))}
          </nav>

          <div className={cn("min-h-0 flex-1 overflow-hidden", tab === "code" ? "flex flex-col" : "overflow-y-auto")}>
            {tab === "code" && (
              <>
                <div className="flex items-center gap-2 border-b border-ink-700/50 bg-ink-900/40 px-3 py-1.5 text-[11px] text-muted">
                  <span className="truncate font-mono text-fg/80">{activePath ?? "No file selected"}</span>
                  {activeFile && <span className="text-muted/50">{formatBytes(new Blob([activeContent]).size)}</span>}
                  <div className="ml-auto flex items-center gap-2">
                    {dirtyPaths.includes(activePath ?? "") && <span className="text-amber-300">Unsaved</span>}
                    <button
                      type="button"
                      onClick={() => activePath && void saveFile(activePath)}
                      disabled={!activePath || !dirtyPaths.includes(activePath)}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-muted transition hover:bg-ink-800 hover:text-fg disabled:opacity-40"
                      title="Save (Ctrl+S)"
                    >
                      <Save className="h-3 w-3" /> Save
                    </button>
                  </div>
                </div>
                {activePath ? (
                  <textarea
                    value={activeContent}
                    onChange={(e) => {
                      const path = activePath;
                      const value = e.target.value;
                      setDrafts((prev) => ({ ...prev, [path]: value }));
                    }}
                    onKeyDown={(e) => {
                      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
                        e.preventDefault();
                        void saveFile(activePath);
                      }
                      if (e.key === "Tab") {
                        e.preventDefault();
                        const el = e.currentTarget;
                        const start = el.selectionStart;
                        const end = el.selectionEnd;
                        const next = `${activeContent.slice(0, start)}  ${activeContent.slice(end)}`;
                        setDrafts((prev) => ({ ...prev, [activePath]: next }));
                        window.requestAnimationFrame(() => {
                          el.selectionStart = el.selectionEnd = start + 2;
                        });
                      }
                    }}
                    spellCheck={false}
                    autoCapitalize="off"
                    autoCorrect="off"
                    aria-label={`Editing ${activePath}`}
                    className="min-h-0 flex-1 resize-none bg-[#0a0a0f] p-4 font-mono text-[13px] leading-relaxed text-[#e8e6f0] outline-none"
                  />
                ) : (
                  <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-xs text-muted">
                    <FileCode2 className="h-7 w-7 text-muted/40" />
                    Select a file or create a new one.
                  </div>
                )}
              </>
            )}

            {tab === "preview" && <div className="h-full min-h-[460px] p-3">{previewFrame}</div>}

            {tab === "terminal" && (
              <div className="flex h-full min-h-[420px] flex-col p-3">
                <div className="flex flex-wrap items-center gap-1.5 pb-2">
                  {presetCommands.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => void runCommand(c)}
                      disabled={cmdRunning}
                      className="inline-flex items-center gap-1 rounded-lg border border-ink-700 bg-ink-900/60 px-2.5 py-1 text-[11px] text-muted transition hover:border-violet-500/40 hover:text-fg disabled:opacity-40"
                    >
                      <Play className="h-3 w-3" /> {c}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => void loadBuilds()}
                    className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-muted hover:bg-ink-800 hover:text-fg"
                  >
                    <RefreshCw className="h-3 w-3" /> Reload history
                  </button>
                </div>
                <div className="flex items-center gap-2 rounded-xl border border-ink-700/70 bg-ink-950/70 px-3 py-2">
                  <ChevronRight className="h-4 w-4 shrink-0 text-violet-300" />
                  <input
                    value={cmd}
                    onChange={(e) => setCmd(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void runCommand();
                    }}
                    placeholder="npm install && npm run build"
                    aria-label="Terminal command"
                    className="min-w-0 flex-1 bg-transparent font-mono text-[12.5px] text-fg outline-none placeholder:text-muted/40"
                  />
                  <button
                    type="button"
                    onClick={() => void runCommand()}
                    disabled={cmdRunning || !cmd.trim()}
                    className="btn-primary px-3 py-1.5 text-[11px]"
                  >
                    {cmdRunning ? <Spinner className="h-3 w-3" /> : <Play className="h-3 w-3" />} Run
                  </button>
                </div>
                <div className="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto rounded-xl border border-ink-700/60 bg-[#08080c] p-3 font-mono text-[12px]">
                  {builds.length === 0 ? (
                    <p className="text-muted/50">Run build, install or test commands in this project folder. Every run is recorded in build history.</p>
                  ) : (
                    builds.map((b, i) => (
                      <div key={b.id ?? `${b.created_at ?? "run"}-${i}`} className="rounded-lg border border-ink-800 bg-ink-950/60">
                        <div className="flex flex-wrap items-center gap-2 border-b border-ink-800 px-2.5 py-1.5">
                          <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold", b.ok ? "bg-emerald-500/15 text-emerald-300" : "bg-red-500/15 text-red-300")}>
                            {b.ok ? "OK" : `FAIL${b.exit_code !== null && b.exit_code !== undefined ? ` ${b.exit_code}` : ""}`}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-fg/85">$ {b.command}</span>
                          <span className="text-[10px] text-muted/60">{b.duration_ms} ms</span>
                          {b.created_at && <span className="text-[10px] text-muted/50">{timeAgo(b.created_at)}</span>}
                        </div>
                        {(b.stdout || b.stderr) && (
                          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words px-2.5 py-2 text-[11.5px] leading-relaxed">
                            {b.stdout && <span className="text-[#cfd6e4]">{b.stdout}</span>}
                            {b.stderr && <span className="text-red-300">{b.stdout ? "\n" : ""}{b.stderr}</span>}
                          </pre>
                        )}
                      </div>
                    ))
                  )}
                  <div ref={termEndRef} />
                </div>
              </div>
            )}

            {tab === "revisions" && (
              <div className="grid gap-3 p-3 lg:grid-cols-[280px_minmax(0,1fr)]">
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-muted/70">Version history</p>
                    <button
                      type="button"
                      onClick={() => void loadRevisions()}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-muted hover:bg-ink-800 hover:text-fg"
                    >
                      {revisionsLoading ? <Spinner className="h-3 w-3" /> : <RefreshCw className="h-3 w-3" />} Refresh
                    </button>
                  </div>
                  {revisions.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-ink-700/70 p-4 text-xs text-muted/60">
                      No revisions yet. Each file save, AI update and restore creates one automatically.
                    </p>
                  ) : (
                    <ul className="space-y-1.5">
                      {revisions.map((rev) => (
                        <li
                          key={rev.id}
                          className={cn(
                            "rounded-xl border p-2.5 transition",
                            viewingRev?.id === rev.id ? "border-violet-500/60 bg-violet-500/10" : "border-ink-700/70 bg-ink-900/50 hover:border-ink-600"
                          )}
                        >
                          <button type="button" onClick={() => void openRevision(rev)} className="block w-full text-left">
                            <span className="flex items-center gap-2 text-[12.5px] font-medium text-fg">
                              <span className="rounded bg-ink-800 px-1.5 py-0.5 font-mono text-[10.5px] text-violet-200">#{rev.revision}</span>
                              <span className="min-w-0 flex-1 truncate">{rev.label}</span>
                            </span>
                            <span className="mt-1 flex items-center gap-2 text-[10.5px] text-muted/70">
                              <span className="rounded border border-ink-700 px-1.5 py-0.5 uppercase tracking-wide">{rev.kind}</span>
                              <span>{rev.fileCount ?? 0} files</span>
                              <span className="ml-auto">{timeAgo(rev.created_at)}</span>
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void restoreRevision(rev)}
                            disabled={restoring}
                            className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-ink-700 px-2 py-1 text-[11px] text-muted transition hover:border-violet-500/50 hover:text-fg disabled:opacity-40"
                          >
                            {restoring && viewingRev?.id === rev.id ? <Spinner className="h-3 w-3" /> : <RotateCcw className="h-3 w-3" />} Restore this version
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="min-w-0 rounded-2xl border border-ink-700/70 bg-ink-950/50 p-3">
                  {!viewingRev ? (
                    <p className="p-4 text-xs text-muted/60">Select a revision to inspect its files and compare it with your current project.</p>
                  ) : viewLoading ? (
                    <div className="flex h-40 items-center justify-center">
                      <Spinner className="h-4 w-4 text-muted" />
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-fg">
                          Revision #{viewingRev.revision} · {viewingRev.label}
                        </p>
                        <span className="text-[11px] text-muted/60">{new Date(viewingRev.created_at).toLocaleString()}</span>
                      </div>
                      <div className="mt-3 grid gap-3 md:grid-cols-[200px_minmax(0,1fr)]">
                        <ul className="max-h-72 space-y-0.5 overflow-y-auto rounded-lg border border-ink-700/60 p-1.5">
                          {viewFiles.map((f) => (
                            <li key={f.path}>
                              <button
                                type="button"
                                onClick={() => setComparePath(f.path)}
                                data-active={comparePath === f.path ? "true" : undefined}
                                className={cn(
                                  "flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-[11.5px] transition",
                                  comparePath === f.path ? "bg-violet-600/15 text-violet-100" : "text-muted hover:bg-ink-800/60 hover:text-fg"
                                )}
                              >
                                <FileCode2 className="h-3 w-3 shrink-0" />
                                <span className="min-w-0 flex-1 truncate">{f.path}</span>
                              </button>
                            </li>
                          ))}
                        </ul>
                        <div className="min-w-0 rounded-lg border border-ink-700/60">
                          <div className="flex items-center gap-2 border-b border-ink-700/60 px-2.5 py-1.5 text-[11px] text-muted">
                            <span className="truncate font-mono text-fg/80">{comparePath}</span>
                            <span className="ml-auto">old → current</span>
                          </div>
                          <div className="max-h-[420px] overflow-auto p-2 font-mono text-[11.5px] leading-relaxed">
                            {diffRows.length === 0 ? (
                              <p className="text-muted/60">Identical to current file.</p>
                            ) : (
                              diffRows.map((row, i) => (
                                <div
                                  key={i}
                                  className={cn(
                                    "whitespace-pre-wrap break-words rounded px-1.5",
                                    row.type === "add" && "bg-emerald-500/10 text-emerald-200",
                                    row.type === "del" && "bg-red-500/10 text-red-300",
                                    row.type === "same" && "text-muted/70"
                                  )}
                                >
                                  <span className="mr-2 select-none opacity-60">{row.type === "add" ? "+" : row.type === "del" ? "−" : " "}</span>
                                  {row.text || " "}
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}

            {tab === "settings" && (
              <div className="mx-auto max-w-2xl space-y-4 p-4">
                <div>
                  <h2 className="text-sm font-semibold text-fg">Project settings</h2>
                  <p className="mt-0.5 text-xs text-muted">Saved to your account and used by the AI builder, terminal presets and preview.</p>
                </div>
                <label className="block">
                  <span className="label">Project name</span>
                  <input value={settingsName} onChange={(e) => setSettingsName(e.target.value)} className="field w-full" maxLength={80} />
                </label>
                <label className="block">
                  <span className="label">Description</span>
                  <textarea
                    value={settingsDesc}
                    onChange={(e) => setSettingsDesc(e.target.value)}
                    className="field min-h-[72px] w-full resize-y"
                    maxLength={300}
                    placeholder="What this project does"
                  />
                </label>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="label">Framework / type</span>
                    <input
                      value={settingsCfg.framework ?? ""}
                      onChange={(e) => setSettingsCfg((c) => ({ ...c, framework: e.target.value }))}
                      className="field w-full"
                      placeholder="Static web, Node, Vite…"
                    />
                  </label>
                  <label className="block">
                    <span className="label">Preview entry file</span>
                    <input
                      value={settingsCfg.previewPath ?? ""}
                      onChange={(e) => setSettingsCfg((c) => ({ ...c, previewPath: e.target.value }))}
                      className="field w-full font-mono text-xs"
                      placeholder="index.html"
                    />
                  </label>
                  {(
                    [
                      ["installCommand", "Install command", "npm install"],
                      ["buildCommand", "Build command", "npm run build"],
                      ["testCommand", "Test command", "npm test"],
                      ["startCommand", "Start / run command", "npm start"]
                    ] as const
                  ).map(([key, label, placeholder]) => (
                    <label key={key} className="block">
                      <span className="label">{label}</span>
                      <input
                        value={settingsCfg[key] ?? ""}
                        onChange={(e) => setSettingsCfg((c) => ({ ...c, [key]: e.target.value }))}
                        className="field w-full font-mono text-xs"
                        placeholder={placeholder}
                      />
                    </label>
                  ))}
                </div>
                <div className="flex items-center gap-3">
                  <button type="button" onClick={() => void saveSettings()} disabled={settingsSaving} className="btn-primary px-4 py-2 text-xs">
                    {settingsSaving ? <Spinner className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />} Save settings
                  </button>
                  {settingsSaved && (
                    <span className="inline-flex items-center gap-1 text-xs text-emerald-300">
                      <Check className="h-3.5 w-3.5" /> Saved
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-muted/60">
                  Changes are versioned. Use Revisions to restore an earlier state of the project files at any time.
                </p>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Delete file confirm */}
      {deleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-sm rounded-2xl border border-ink-700 bg-ink-900 p-4 shadow-2xl">
            <p className="text-sm font-medium text-fg">Delete {deleteConfirm}?</p>
            <p className="mt-1 text-xs text-muted">The deletion is saved as a new revision, so you can restore the file later.</p>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setDeleteConfirm(null)} className="btn-secondary px-3 py-1.5 text-xs">
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void deleteFile(deleteConfirm)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-red-500"
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
