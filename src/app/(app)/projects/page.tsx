"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check,
  Code2,
  Copy,
  Download,
  FileCode2,
  FolderKanban,
  FolderOpen,
  FolderPlus,
  MessageSquare,
  MessageSquarePlus,
  MonitorDown,
  Pencil,
  Trash2,
  X
} from "lucide-react";
import { apiFetch, notifyConversationsChanged } from "@/lib/client-api";
import { syncProjectToDesktop } from "@/lib/desktop";
import { Spinner } from "@/components/ui/spinner";
import { DesktopFeatureNotice, useIsDesktop } from "@/components/ui/desktop-only";
import { cn, formatRelative } from "@/lib/utils";

interface ProjectSummary {
  id: string;
  name: string;
  description?: string | null;
  conversation_id?: string | null;
  created_at: string;
  updated_at: string;
  file_count?: number;
  dir?: string | null;
  folder?: string | null;
}

interface ChatSummary {
  id: string;
  title: string;
  updated_at: string;
  project_id?: string | null;
}

interface ProjectFile {
  path: string;
  content: string | null;
  size: number;
  updated_at?: string | null;
}

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export default function ProjectsPage() {
  const router = useRouter();
  const isDesktop = useIsDesktop();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [chats, setChats] = useState<ChatSummary[]>([]);

  const loadProjects = useCallback(async () => {
    try {
      const res = await apiFetch<{ projects: ProjectSummary[] }>("/api/projects");
      const list = [...(res.projects ?? [])];
      // Desktop app: re-register project folders that live on this PC but are
      // missing from the server (its disk resets on Render restarts/deploys),
      // so the project list matches Documents/Nexus Projects.
      const bridge = typeof window !== "undefined" ? window.nexusDesktop : undefined;
      if (bridge?.listLocalProjects) {
        try {
          const local = await bridge.listLocalProjects();
          const known = new Set(list.map((p) => p.name.trim().toLowerCase()));
          for (const lp of local?.projects ?? []) {
            const key = lp.name.trim().toLowerCase();
            if (!key || known.has(key)) continue;
            const created = await apiFetch<{ project: ProjectSummary }>("/api/projects", {
              method: "POST",
              body: JSON.stringify({ name: lp.name })
            });
            for (const f of lp.files ?? []) {
              await apiFetch(`/api/projects/${created.project.id}/files`, {
                method: "POST",
                body: JSON.stringify(f)
              }).catch(() => {});
            }
            list.unshift({ ...created.project, file_count: lp.files?.length ?? 0 });
            known.add(key);
          }
        } catch {
          // local folder scan is best-effort
        }
      }
      setProjects(list);
      setSelectedId((prev) => prev ?? list[0]?.id ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load projects");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadChats = useCallback(async () => {
    try {
      const res = await apiFetch<{ conversations: ChatSummary[] }>("/api/conversations");
      setChats(res.conversations ?? []);
    } catch {
      // conversation list stays as-is
    }
  }, []);

  useEffect(() => {
    void loadProjects();
    void loadChats();
  }, [loadProjects, loadChats]);

  // Sidebar "New project" link lands here with ?new=1 — jump straight to the name field.
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get("new") === "1") {
        const el = document.getElementById("new-project-name") as HTMLInputElement | null;
        el?.scrollIntoView({ block: "center" });
        el?.focus();
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const handler = () => void loadChats();
    window.addEventListener("nexus:conversations", handler);
    return () => window.removeEventListener("nexus:conversations", handler);
  }, [loadChats]);

  const moveChatToProject = async (chatId: string, projectId: string | null) => {
    const previous = chats;
    setChats((prev) =>
      prev.map((c) => (c.id === chatId ? { ...c, project_id: projectId } : c))
    );
    try {
      const res = await apiFetch(`/api/conversations/${chatId}`, {
        method: "PATCH",
        body: JSON.stringify({ project_id: projectId })
      });
      void res;
      notifyConversationsChanged();
    } catch (e) {
      setChats(previous);
      setError(e instanceof Error ? e.message : "Could not move the chat");
    }
  };

  const loadProject = useCallback(async (id: string) => {
    setFilesLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ project: ProjectSummary; files: ProjectFile[] }>(`/api/projects/${id}`);
      setFiles(res.files ?? []);
      setActivePath((prev) =>
        prev && res.files?.some((f) => f.path === prev) ? prev : (res.files?.[0]?.path ?? null)
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load project");
      setFiles([]);
    } finally {
      setFilesLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedId) void loadProject(selectedId);
    else setFiles([]);
  }, [selectedId, loadProject]);

  const createProject = async () => {
    const name = newName.trim() || "Untitled project";
    setCreating(true);
    setError(null);
    try {
      const res = await apiFetch<{ project: ProjectSummary }>("/api/projects", {
        method: "POST",
        body: JSON.stringify({ name })
      });
      setProjects((prev) => [res.project, ...prev]);
      setSelectedId(res.project.id);
      setFiles([]);
      setActivePath(null);
      setNewName("");
      // Desktop app: create the project's named folder on this PC right away
      // (Documents\\Nexus Projects\\<project name>) so it matches the project.
      if (window.nexusDesktop) {
        const synced = await syncProjectToDesktop(res.project.id, res.project.name, null, false);
        if (synced && synced.ok === false) {
          setError(synced.error || "Project created, but its folder could not be created on this PC.");
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to create project");
    } finally {
      setCreating(false);
    }
  };

  const deleteProject = async (id: string) => {
    setDeletingId(id);
    setError(null);
    try {
      await apiFetch(`/api/projects/${id}`, { method: "DELETE" });
      setProjects((prev) => prev.filter((p) => p.id !== id));
      setChats((prev) => prev.map((c) => (c.project_id === id ? { ...c, project_id: null } : c)));
      if (selectedId === id) {
        const next = projects.find((p) => p.id !== id)?.id ?? null;
        setSelectedId(next);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to delete project");
    } finally {
      setDeletingId(null);
    }
  };

  const deleteFile = async (relPath: string) => {
    if (!selectedId) return;
    setError(null);
    try {
      await apiFetch(`/api/projects/${selectedId}/files?path=${encodeURIComponent(relPath)}`, {
        method: "DELETE"
      });
      setFiles((prev) => prev.filter((f) => f.path !== relPath));
      setActivePath((prev) => (prev === relPath ? null : prev));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to delete file");
    }
  };

  const activeProject = projects.find((p) => p.id === selectedId) ?? null;
  const activeFile = files.find((f) => f.path === activePath) ?? null;
  const activeChats = activeProject
    ? chats.filter((c) => c.project_id === activeProject.id || c.id === activeProject.conversation_id)
    : [];
  const addableChats = activeProject
    ? chats.filter((c) => c.project_id !== activeProject.id && c.id !== activeProject.conversation_id)
    : [];

  const copyActive = async () => {
    if (!activeFile?.content) return;
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard unavailable
    }
  };

  const renameProject = async (id: string) => {
    const next = renameValue.trim();
    if (!next) return;
    setRenaming(true);
    setError(null);
    try {
      const res = await apiFetch<{ project: ProjectSummary }>(`/api/projects/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ name: next })
      });
      setProjects((prev) =>
        prev.map((p) => (p.id === id ? { ...p, name: res.project.name } : p))
      );
      setRenamingId(null);
      // Re-fetch so the folder name (which follows the project name) updates.
      void loadProjects();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not rename project");
    } finally {
      setRenaming(false);
    }
  };

  const openOnComputer = async (project: ProjectSummary, rel: string | null) => {
    if (isDesktop === false) {
      // Website users can't open files on their own PC — send them to the app download.
      router.push("/download");
      return;
    }
    setError(null);
    try {
      // The server route resolves/migrates the current folder name, creates it
      // if missing, and focuses Explorer — so go through it first even in desktop.
      await apiFetch(`/api/projects/${project.id}/open`, {
        method: "POST",
        body: JSON.stringify(rel ? { path: rel } : { folder: true })
      });
    } catch (apiErr) {
      try {
        // Cloud-hosted projects live on the server — download them to this PC
        // first, then open the local copy.
        if (window.nexusDesktop) {
          const synced = await syncProjectToDesktop(project.id, project.name, rel);
          if (!synced || synced.ok === false) {
            throw new Error(synced?.error || "Could not sync the project to this PC");
          }
          return;
        }
        throw apiErr;
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not open the project folder");
      }
    }
  };

  const openProjectFolder = (project: ProjectSummary) => openOnComputer(project, null);
  const openProjectFile = (project: ProjectSummary, rel: string) => openOnComputer(project, rel);

  const downloadActive = () => {
    if (!activeFile?.content) return;
    const blob = new Blob([activeFile.content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = activeFile.path.split("/").pop() || "file.txt";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
      <div className="animate-fade-up">
        <h1 className="flex items-center gap-2.5 text-2xl font-semibold tracking-tight sm:text-3xl">
          <FolderKanban className="h-6 w-6 text-violet-400" />
          Project files
        </h1>
        <p className="mt-1.5 text-sm text-muted">
          Every app or website the AI builds lands here as real files. Attach a project in chat and each
          response saves its code blocks into the folder automatically.
        </p>
      </div>

      {isDesktop === false && (
        <DesktopFeatureNotice
          className="mt-4 animate-fade-up"
          title="Opening folders and files on your computer needs the desktop app"
          text="On the website you can build, edit, copy and download project files. To open a project folder in Explorer, launch files in their default apps, run commands or control your computer, download the Nexus AI Desktop app — sign in with the same account and your projects are already there."
        />
      )}

      {error && (
        <div className="mt-4 flex items-start justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-200">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="mt-6 grid gap-4 lg:grid-cols-[290px_minmax(0,1fr)]">
        {/* Project list */}
        <div className="panel h-fit p-3">
          <div className="flex gap-1.5">
            <input
              id="new-project-name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void createProject();
              }}
              placeholder="New project name…"
              className="min-w-0 flex-1 rounded-lg border border-ink-700 bg-ink-950/70 px-2.5 py-1.5 text-xs outline-none transition focus:border-violet-500/70 focus:ring-2 focus:ring-violet-500/20"
            />
            <button
              type="button"
              onClick={() => void createProject()}
              disabled={creating}
              className="btn-primary px-2.5 py-1.5 text-xs"
              title="Create project"
            >
              {creating ? <Spinner className="h-3.5 w-3.5" /> : <FolderPlus className="h-3.5 w-3.5" />}
            </button>
          </div>

          <div className="mt-2.5 max-h-[70vh] space-y-0.5 overflow-y-auto">
            {loading ? (
              <div className="flex items-center gap-2 px-2 py-3 text-xs text-muted">
                <Spinner className="h-3.5 w-3.5" /> Loading projects…
              </div>
            ) : projects.length === 0 ? (
              <p className="px-2 py-3 text-xs text-muted/70">
                No projects yet. Create one, or attach one from the chat top bar and let the AI build.
              </p>
            ) : (
              projects.map((p) => (
                <div key={p.id} className="group relative">
                  {renamingId === p.id ? (
                    <div className="flex items-center gap-1.5 rounded-lg bg-ink-800/70 px-2 py-1.5">
                      <input
                        autoFocus
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void renameProject(p.id);
                          if (e.key === "Escape") setRenamingId(null);
                        }}
                        placeholder="Project name"
                        className="min-w-0 flex-1 rounded-md border border-ink-700 bg-ink-950/70 px-2 py-1 text-xs outline-none focus:border-violet-500/70"
                      />
                      <button
                        type="button"
                        onClick={() => void renameProject(p.id)}
                        disabled={renaming}
                        className="rounded-md bg-violet-600/25 px-2 py-1 text-[11px] font-medium text-violet-100 hover:bg-violet-600/40"
                      >
                        Save
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setSelectedId(p.id)}
                      className={cn(
                        "flex w-full items-start gap-2 rounded-lg px-2.5 py-2 pr-14 text-left text-[13px] transition",
                        selectedId === p.id
                          ? "bg-violet-600/15 text-violet-100"
                          : "text-muted hover:bg-ink-800 hover:text-fg"
                      )}
                    >
                      <FolderKanban className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{p.name}</span>
                        <span className="block truncate text-[11px] text-muted/60">
                          {p.file_count ?? 0} file{p.file_count === 1 ? "" : "s"}
                          {p.folder ? ` · ${p.folder}` : ""} · {formatRelative(p.updated_at)}
                        </span>
                      </span>
                    </button>
                  )}
                  {renamingId !== p.id && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingId(p.id);
                          setRenameValue(p.name);
                        }}
                        className="absolute right-7 top-2 rounded-md p-1 text-muted/60 opacity-0 transition hover:bg-ink-700 hover:text-fg group-hover:opacity-100"
                        aria-label={`Rename ${p.name}`}
                        title="Rename project (renames its folder too)"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteProject(p.id)}
                        disabled={deletingId === p.id}
                        className="absolute right-1.5 top-2 rounded-md p-1 text-muted/60 opacity-0 transition hover:bg-red-500/15 hover:text-red-300 disabled:opacity-50 group-hover:opacity-100"
                        aria-label={`Delete ${p.name}`}
                        title="Delete project and its files"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        {/* Project detail */}
        <div className="panel min-h-[420px] p-4">
          {!activeProject ? (
            <div className="flex h-full min-h-[360px] flex-col items-center justify-center text-center text-sm text-muted">
              <FolderPlus className="mb-3 h-8 w-8 text-muted/50" />
              <p className="font-medium text-fg">No project selected</p>
              <p className="mt-1 max-w-xs text-xs text-muted/80">
                Create a project on the left, then open a chat and pick it in the project bar.
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-700/70 pb-3">
                <div className="min-w-0">
                  <h2 className="truncate font-display text-lg font-semibold tracking-tight">
                    {activeProject.name}
                  </h2>
                  <p className="text-[11px] text-muted">
                    {files.length} file{files.length === 1 ? "" : "s"} · updated {formatRelative(activeProject.updated_at)}
                    {activeProject.folder ? (
                      <>
                        {" "}· folder <span className="font-mono text-fg/80">projects/{activeProject.folder}</span>
                      </>
                    ) : null}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void openProjectFolder(activeProject)}
                    className="btn-secondary px-3 py-1.5 text-xs"
                    title={
                      isDesktop
                        ? "Open this project's folder in File Explorer"
                        : "Desktop app only — opens the download page"
                    }
                  >
                    <FolderOpen className="h-3.5 w-3.5" /> Open folder
                    {isDesktop === false && (
                      <span className="ml-0.5 inline-flex items-center gap-0.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                        <MonitorDown className="h-3 w-3" /> App only
                      </span>
                    )}
                  </button>
                  <Link href={`/projects/${activeProject.id}`} className="btn-secondary px-3 py-1.5 text-xs">
                    <Code2 className="h-3.5 w-3.5" /> Open workspace
                  </Link>
                  <button
                    type="button"
                    onClick={() => router.push(`/chat?project=${activeProject.id}`)}
                    className="btn-primary px-3 py-1.5 text-xs"
                  >
                    <MessageSquarePlus className="h-3.5 w-3.5" /> Build in chat
                  </button>
                  <Link href="/chat" className="btn-secondary px-3 py-1.5 text-xs">
                    Open chat
                  </Link>
                </div>
              </div>

              <div className="mt-3 rounded-xl border border-ink-700/60 bg-ink-950/40 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-fg">
                    <MessageSquare className="h-3.5 w-3.5 text-violet-300" />
                    Chats in this project
                    <span className="font-normal text-muted/60">({activeChats.length})</span>
                  </p>
                  {addableChats.length > 0 && (
                    <select
                      value=""
                      onChange={(e) => {
                        const chatId = e.target.value;
                        if (chatId) void moveChatToProject(chatId, activeProject.id);
                      }}
                      className="max-w-[230px] rounded-lg border border-ink-700 bg-ink-950/70 px-2 py-1 text-[11px] text-fg outline-none focus:border-violet-500/70"
                      aria-label="Add a chat to this project"
                    >
                      <option value="">Add a chat to this project…</option>
                      {addableChats.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.title}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                {activeChats.length === 0 ? (
                  <p className="mt-2 text-[11px] text-muted/70">
                    No chats in this project yet. Pick a chat above, use the folder button on any chat in the
                    sidebar, or select this project in the chat bar.
                  </p>
                ) : (
                  <ul className="mt-2 space-y-1">
                    {activeChats.map((c) => (
                      <li
                        key={c.id}
                        className="flex items-center gap-2 rounded-lg border border-ink-700/50 bg-ink-900/40 px-2.5 py-1.5 text-xs"
                      >
                        <MessageSquare className="h-3.5 w-3.5 shrink-0 text-violet-300/80" />
                        <Link
                          href={`/chat/${c.id}`}
                          className="min-w-0 flex-1 truncate font-medium text-fg transition hover:text-violet-200"
                        >
                          {c.title}
                        </Link>
                        <span className="shrink-0 text-[10px] text-muted/55">
                          {formatRelative(c.updated_at)}
                        </span>
                        <button
                          type="button"
                          onClick={() => void moveChatToProject(c.id, null)}
                          className="rounded p-0.5 text-muted/50 transition hover:bg-red-500/15 hover:text-red-300"
                          aria-label={`Remove ${c.title} from project`}
                          title="Remove from project"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {filesLoading ? (
                <div className="flex items-center gap-2 py-8 text-sm text-muted">
                  <Spinner /> Loading files…
                </div>
              ) : files.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-14 text-center text-sm text-muted">
                  <FileCode2 className="mb-2.5 h-7 w-7 text-muted/50" />
                  <p className="font-medium text-fg">This project is empty</p>
                  <p className="mt-1 max-w-sm text-xs text-muted/80">
                    Attach it in the chat top bar (click the project chip → pick “{activeProject.name}”) and
                    ask the AI to build something — the generated files get saved right here.
                  </p>
                </div>
              ) : (
                <div className="mt-3 grid gap-3 md:grid-cols-[210px_minmax(0,1fr)]">
                  <ul className="max-h-[56vh] space-y-0.5 overflow-y-auto pr-1">
                    {files.map((f) => (
                      <li key={f.path} className="group relative">
                        <button
                          type="button"
                          onClick={() => setActivePath(f.path)}
                          className={cn(
                            "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 pr-7 text-left text-xs transition",
                            activePath === f.path
                              ? "bg-ink-800 text-fg"
                              : "text-muted hover:bg-ink-800/70 hover:text-fg"
                          )}
                          title={f.path}
                        >
                          <FileCode2 className="h-3.5 w-3.5 shrink-0 text-violet-400" />
                          <span className="min-w-0 flex-1 truncate">{f.path}</span>
                          <span className="text-[10px] text-muted/50">{formatBytes(f.size)}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteFile(f.path)}
                          className="absolute right-1 top-1 rounded p-1 text-muted/50 opacity-0 transition hover:bg-red-500/15 hover:text-red-300 group-hover:opacity-100"
                          aria-label={`Delete ${f.path}`}
                          title="Delete file"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </li>
                    ))}
                  </ul>

                  <div className="min-w-0 rounded-xl border border-ink-700/70 bg-ink-950/70">
                    {activeFile ? (
                      <>
                        <div className="flex items-center justify-between gap-2 border-b border-ink-700/70 px-3 py-2">
                          <span className="truncate text-xs font-medium text-muted">{activeFile.path}</span>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void copyActive()}
                              className="btn-ghost px-2 py-1 text-[11px]"
                            >
                              {copied ? (
                                <Check className="h-3 w-3 text-emerald-400" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                              {copied ? "Copied" : "Copy"}
                            </button>
                            <button
                              type="button"
                              onClick={() => void openProjectFile(activeProject, activeFile.path)}
                              className="btn-ghost px-2 py-1 text-[11px]"
                              title={
                                isDesktop
                                  ? "Open this file in its default app"
                                  : "Desktop app only — opens the download page"
                              }
                            >
                              <FolderOpen className="h-3 w-3" /> Open
                              {isDesktop === false && (
                                <span className="ml-0.5 inline-flex items-center gap-0.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-1 py-0.5 text-[9px] font-semibold text-amber-200">
                                  <MonitorDown className="h-2.5 w-2.5" /> App
                                </span>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={downloadActive}
                              className="btn-ghost px-2 py-1 text-[11px]"
                            >
                              <Download className="h-3 w-3" /> Download
                            </button>
                          </div>
                        </div>
                        {activeFile.content === null ? (
                          <p className="px-3 py-6 text-xs text-muted">
                            File is missing from disk — it may have been removed outside the app.
                          </p>
                        ) : (
                          <pre className="max-h-[52vh] overflow-auto whitespace-pre-wrap break-words p-3 text-xs leading-relaxed text-fg/90">
                            {activeFile.content}
                          </pre>
                        )}
                      </>
                    ) : (
                      <p className="px-3 py-6 text-xs text-muted">Pick a file to view its contents.</p>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
