"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Archive,
  ArchiveRestore,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Cpu,
  FolderKanban,
  Gift,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  MessageSquarePlus,
  Monitor,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Scale,
  Search,
  Server,
  Settings,
  Square,
  SquarePen,
  Trash2,
  X
} from "lucide-react";
import { NexusLogo } from "@/components/ui/logo";
import { ChatView } from "@/components/chat/chat-view";
import { DesktopTitlebar } from "@/components/app/desktop-titlebar";
import { cancelChatSession, useChatSessions, type SessionStatus } from "@/lib/chat-sessions";
import { createClient } from "@/lib/supabase/client";
import { cn, formatRelative } from "@/lib/utils";
import {
  getUiPrefs,
  sanitizeSavedThemes,
  sanitizeThemeTokens,
  saveUiPrefs,
  uiPrefsTouched,
  type UiPrefs
} from "@/lib/ui-prefs";
import { applyTheme, notifyConversationsChanged, themeTouchedThisSession } from "@/lib/client-api";
import { refreshLocalBackup, reconcileBackup } from "@/lib/backup-client";
import { useAppActivity } from "@/lib/use-app-activity";
import { Spinner } from "@/components/ui/spinner";
import type { ConversationRow } from "@/lib/types";
import type { DesktopUpdateStatus } from "@/lib/desktop";

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/activity", label: "Activity", icon: Activity },
  { href: "/models", label: "Models", icon: Cpu },
  { href: "/compare", label: "Compare", icon: Scale },
  { href: "/settings/free", label: "Free Mode", icon: Gift }
];

interface ProjectRow {
  id: string;
  name: string;
  conversation_id?: string | null;
  folder?: string | null;
  updated_at?: string;
}

export function AppShell({
  user,
  children
}: {
  user: { email: string; name: string; avatarUrl?: string | null };
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const onChatRoute = pathname === "/chat" || pathname.startsWith("/chat/");
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [conversations, setConversations] = useState<ConversationRow[]>([]);
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [query, setQuery] = useState("");
  const [showAllProjects, setShowAllProjects] = useState(false);
  const [movingId, setMovingId] = useState<string | null>(null);
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [backupReady, setBackupReady] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [desktopReady, setDesktopReady] = useState(false);
  const [undoDelete, setUndoDelete] = useState<{ convo: ConversationRow } | null>(null);
  const undoDeleteRef = useRef<ConversationRow | null>(null);
  const undoTimer = useRef<number | null>(null);
  const [updateReady, setUpdateReady] = useState(false);
  const [desktopUpdate, setDesktopUpdate] = useState<DesktopUpdateStatus | null>(null);
  const activity = useAppActivity();
  const liveSessions = useChatSessions();
  const workingByConversation = useMemo(() => {
    const map = new Map<string, SessionStatus>();
    for (const s of liveSessions) {
      if (s.conversationId && s.working) map.set(s.conversationId, s);
    }
    return map;
  }, [liveSessions]);

  // The desktop app / browser tab is a long-lived SPA: after a server rebuild the
  // open window would keep running the old bundle. Watch the server's build id
  // and offer a one-click reload instead of silently staying stale.
  useEffect(() => {
    let initial: string | null = null;
    let stopped = false;
    const check = async () => {
      try {
        const res = await fetch("/api/version", { cache: "no-store" });
        if (!res.ok) return;
        const json = await res.json();
        const id = typeof json?.buildId === "string" ? json.buildId : "";
        if (!id || id === "dev") return;
        if (initial === null) {
          initial = id;
          return;
        }
        if (id !== initial && !stopped) setUpdateReady(true);
      } catch {
        // server is restarting — the next tick/focus will retry
      }
    };
    void check();
    const onFocus = () => void check();
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void check();
    }, 20000);
    return () => {
      stopped = true;
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    setDesktopReady(Boolean(window.nexusDesktop?.isDesktop));
    try {
      if (localStorage.getItem("nexus-sidebar-collapsed") === "1") setCollapsed(true);
    } catch {
      // storage unavailable
    }
  }, []);

  // Desktop shell auto-update status. The Electron main process checks the
  // release feed on launch and every 6 h, auto-downloads, and pushes changes.
  useEffect(() => {
    const bridge = typeof window !== "undefined" ? window.nexusDesktop?.updater : undefined;
    if (!bridge) return;
    let stopped = false;
    void bridge
      .status()
      .then((res) => {
        if (!stopped && res?.status) setDesktopUpdate(res.status);
      })
      .catch(() => {});
    const off = bridge.onStatus((status) => {
      if (!stopped && status) setDesktopUpdate(status);
    });
    return () => {
      stopped = true;
      off?.();
    };
  }, []);

  const desktopUpdateBusy =
    desktopUpdate?.state === "checking" ||
    desktopUpdate?.state === "downloading" ||
    desktopUpdate?.state === "installing";
  const desktopUpdateLabel = (() => {
    if (!desktopUpdate) return "Check for app updates";
    switch (desktopUpdate.state) {
      case "unsupported":
        return desktopUpdate.portable ? "App updates: installed build only" : "App updates unavailable";
      case "checking":
        return "Checking for app updates…";
      case "downloading":
        return `Downloading app update${desktopUpdate.availableVersion ? ` ${desktopUpdate.availableVersion}` : ""}${
          typeof desktopUpdate.percent === "number" ? ` · ${desktopUpdate.percent}%` : "…"
        }`;
      case "ready":
        return `Restart to install app update${desktopUpdate.availableVersion ? ` ${desktopUpdate.availableVersion}` : ""}`;
      case "installing":
        return "Installing app update…";
      case "error":
        return "Retry app update check";
      default:
        return "Check for app updates";
    }
  })();
  const desktopUpdateTitle =
    desktopUpdate?.state === "error"
      ? desktopUpdate.error || "Update check failed"
      : desktopUpdate?.state === "unsupported"
        ? desktopUpdate.reason || ""
        : desktopUpdate?.lastCheckedAt
          ? `Last checked ${new Date(desktopUpdate.lastCheckedAt).toLocaleString()}`
          : "Check the release feed for a newer desktop build";
  const handleDesktopUpdateClick = useCallback(() => {
    const bridge = typeof window !== "undefined" ? window.nexusDesktop?.updater : undefined;
    if (!bridge) return;
    if (desktopUpdate?.state === "ready") {
      setProfileMenuOpen(false);
      void bridge
        .install()
        .then((res) => {
          if (res?.status) setDesktopUpdate(res.status);
        })
        .catch(() => {});
      return;
    }
    if (desktopUpdateBusy || desktopUpdate?.state === "unsupported") return;
    void bridge
      .check()
      .then((res) => {
        if (res?.status) setDesktopUpdate(res.status);
      })
      .catch(() => {});
  }, [desktopUpdate?.state, desktopUpdateBusy]);

  const setSidebarCollapsed = useCallback((next: boolean) => {
    setCollapsed(next);
    try {
      localStorage.setItem("nexus-sidebar-collapsed", next ? "1" : "0");
    } catch {
      // storage unavailable
    }
  }, []);

  const loadConversations = useCallback(async () => {
    try {
      const res = await fetch("/api/conversations");
      if (!res.ok) return;
      const json = await res.json();
      setConversations(json.conversations ?? []);
    } catch {
      // ignore transient errors
    }
  }, []);

  const loadProjects = useCallback(async () => {
    try {
      const res = await fetch("/api/projects");
      if (!res.ok) return;
      const json = await res.json();
      setProjects(json.projects ?? []);
    } catch {
      // ignore transient errors
    }
  }, []);

  useEffect(() => {
    void loadConversations();
    void loadProjects();
  }, [loadConversations, loadProjects, pathname]);

  // Durable backup: the free hosted server wipes its disk on deploys/restarts.
  // Before the app renders, compare the live server with the copy on this PC and
  // restore avatars / chats / projects into an empty server automatically.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const result = await reconcileBackup(user.email);
        if (cancelled) return;
        if (result.restored) {
          await Promise.all([loadConversations(), loadProjects()]);
          notifyConversationsChanged();
          window.dispatchEvent(new Event("nexus:projects"));
          router.refresh();
        }
      } catch {
        // network hiccup — backup still exists locally for the next load
      } finally {
        if (!cancelled) setBackupReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the on-disk backup fresh after chats, profile edits, project changes.
  useEffect(() => {
    if (!backupReady) return;
    let timer: number | null = null;
    const sync = () => {
      if (document.visibilityState === "hidden") return;
      void refreshLocalBackup(user.email);
    };
    const schedule = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        sync();
      }, 600);
    };
    const onConversations = () => {
      void loadConversations();
      schedule();
    };
    const onProjects = () => {
      void loadProjects();
      schedule();
    };
    const onProfile = () => {
      router.refresh();
      schedule();
    };
    const onFocus = () => schedule();
    window.addEventListener("nexus:conversations", onConversations);
    window.addEventListener("nexus:projects", onProjects);
    window.addEventListener("nexus:profile-changed", onProfile);
    window.addEventListener("focus", onFocus);
    const interval = window.setInterval(sync, 30000);
    return () => {
      window.removeEventListener("nexus:conversations", onConversations);
      window.removeEventListener("nexus:projects", onProjects);
      window.removeEventListener("nexus:profile-changed", onProfile);
      window.removeEventListener("focus", onFocus);
      window.clearInterval(interval);
      if (timer) window.clearTimeout(timer);
    };
  }, [backupReady, loadConversations, loadProjects, router, user.email]);

  // Hydrate the account's appearance settings: theme (dark/light/system) + Obliterated
  // UI prefs (button finish, dock, accent, font, sounds).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/obliterated");
        if (res.ok) {
          const json = await res.json();
          const s = json?.settings;
          if (!cancelled && s && !uiPrefsTouched()) {
            const local = getUiPrefs();
            const tokens =
              s.theme_tokens && typeof s.theme_tokens === "object"
                ? sanitizeThemeTokens(s.theme_tokens, local.themeTokens)
                : {
                    ...local.themeTokens,
                    primary: s.custom_accent || local.themeTokens.primary,
                    background: s.custom_bg || local.themeTokens.background,
                    panel: s.custom_surface || local.themeTokens.panel,
                    text: s.custom_text || local.themeTokens.text
                  };
            const prefs: UiPrefs = {
              ...local,
              buttonFinish: s.button_finish,
              dockPlacement: s.dock_placement,
              accent: s.accent,
              font: s.font,
              soundsEnabled: s.sounds_enabled,
              soundVolume: s.sound_volume,
              customTheme: Boolean(s.custom_theme),
              customAccent: tokens.primary,
              customBg: tokens.background,
              customSurface: tokens.panel,
              customText: tokens.text,
              themeTokens: sanitizeThemeTokens(tokens, local.themeTokens),
              savedThemes: Array.isArray(s.saved_themes) ? sanitizeSavedThemes(s.saved_themes) : local.savedThemes
            };
            saveUiPrefs(prefs);
          }
        }
      } catch {
        // keep local prefs
      }
      try {
        const prefRes = await fetch("/api/preferences");
        if (prefRes.ok) {
          const json = await prefRes.json();
          const t = json?.preferences?.theme;
          if (!cancelled && !themeTouchedThisSession() && (t === "dark" || t === "light" || t === "system")) applyTheme(t);
        }
      } catch {
        // keep local theme
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setOpen(false);
    setMovingId(null);
    setRenameId(null);
    setProfileMenuOpen(false);
  }, [pathname]);

  // Global shortcuts: Ctrl/⌘+K search · Ctrl/⌘+Shift+O new chat · Ctrl/⌘+, settings
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (e.key === "Escape") {
        setOpen(false);
        setProfileMenuOpen(false);
        setMovingId(null);
        setRenameId(null);
      }
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        const el = document.getElementById("sidebar-chat-search") as HTMLInputElement | null;
        el?.focus();
        el?.select();
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        router.push("/chat");
      } else if (mod && e.key === ",") {
        e.preventDefault();
        router.push("/settings");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);

  const signOut = async () => {
    setSigningOut(true);
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
      router.push("/login");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  };

  const commitDelete = useCallback(async (id: string) => {
    await fetch(`/api/conversations/${id}`, { method: "DELETE" }).catch(() => {});
    notifyConversationsChanged();
  }, []);

  const flushUndoDelete = useCallback(() => {
    if (undoTimer.current) {
      window.clearTimeout(undoTimer.current);
      undoTimer.current = null;
    }
    const pending = undoDeleteRef.current;
    if (pending) {
      undoDeleteRef.current = null;
      void commitDelete(pending.id);
    }
    setUndoDelete(null);
  }, [commitDelete]);

  // Delete is optimistic: the row disappears now, the request only lands after a
  // few seconds so the user can hit Undo if it was a mistake.
  const deleteConversation = (id: string) => {
    const convo = conversations.find((c) => c.id === id);
    if (!convo) return;
    if (undoDeleteRef.current) flushUndoDelete();
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (pathname === `/chat/${id}`) router.push("/chat");
    undoDeleteRef.current = convo;
    setUndoDelete({ convo });
    undoTimer.current = window.setTimeout(() => {
      const pending = undoDeleteRef.current;
      undoDeleteRef.current = null;
      undoTimer.current = null;
      setUndoDelete(null);
      if (pending) void commitDelete(pending.id);
    }, 5000);
  };

  const undoDeleteNow = () => {
    if (undoTimer.current) {
      window.clearTimeout(undoTimer.current);
      undoTimer.current = null;
    }
    const convo = undoDeleteRef.current;
    undoDeleteRef.current = null;
    setUndoDelete(null);
    if (!convo) return;
    setConversations((prev) =>
      [convo, ...prev].sort(
        (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
      )
    );
  };

  const togglePin = async (convo: ConversationRow) => {
    const next = !convo.pinned;
    setConversations((prev) =>
      prev.map((c) => (c.id === convo.id ? { ...c, pinned: next } : c))
    );
    try {
      const res = await fetch(`/api/conversations/${convo.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pinned: next })
      });
      if (!res.ok) throw new Error("pin failed");
    } catch {
      setConversations((prev) =>
        prev.map((c) => (c.id === convo.id ? { ...c, pinned: !next } : c))
      );
    }
  };

  useEffect(() => {
    return () => {
      if (undoTimer.current) window.clearTimeout(undoTimer.current);
      const pending = undoDeleteRef.current;
      if (pending) void commitDelete(pending.id);
    };
  }, [commitDelete]);

  const isActive = (href: string) => {
    if (href === "/settings") return pathname.startsWith("/settings");
    if (href === "/chat") return pathname === "/chat";
    return pathname === href || pathname.startsWith(href + "/");
  };

  const initials = (user.name || user.email || "?").trim().slice(0, 1).toUpperCase();

  const filteredConversations = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => c.title.toLowerCase().includes(q));
  }, [conversations, query]);

  const projectConversations = useCallback(
    (project: ProjectRow): ConversationRow[] => {
      const q = query.trim().toLowerCase();
      const nameMatches = q.length > 0 && project.name.toLowerCase().includes(q);
      return conversations.filter((c) => {
        const belongs = c.project_id === project.id || c.id === project.conversation_id;
        if (!belongs || c.archived) return false;
        if (!q || nameMatches) return true;
        return c.title.toLowerCase().includes(q);
      });
    },
    [conversations, query]
  );

  // Chats filed inside any existing project are shown under that project, not
  // duplicated in the plain chat history below.
  const assignedIds = useMemo(() => {
    const ids = new Set<string>();
    for (const p of projects) {
      for (const c of conversations) {
        if (c.project_id === p.id || c.id === p.conversation_id) ids.add(c.id);
      }
    }
    return ids;
  }, [projects, conversations]);

  const pinned = useMemo(
    () => filteredConversations.filter((c) => c.pinned && !c.archived),
    [filteredConversations]
  );
  const recents = useMemo(
    () =>
      filteredConversations.filter(
        (c) => !c.pinned && !c.archived && !assignedIds.has(c.id)
      ),
    [filteredConversations, assignedIds]
  );
  const archived = useMemo(
    () => filteredConversations.filter((c) => c.archived === true),
    [filteredConversations]
  );

  const renameConversation = async (id: string, title: string) => {
    const next = title.trim().slice(0, 120);
    setRenameId(null);
    if (!next) return;
    const previous = conversations;
    setConversations((prev) => prev.map((c) => (c.id === id ? { ...c, title: next } : c)));
    try {
      const res = await fetch(`/api/conversations/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: next })
      });
      if (!res.ok) throw new Error("rename failed");
    } catch {
      setConversations(previous);
    }
  };

  const setArchived = async (convo: ConversationRow, next: boolean) => {
    setConversations((prev) =>
      prev.map((c) => (c.id === convo.id ? { ...c, archived: next } : c))
    );
    try {
      const res = await fetch(`/api/conversations/${convo.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ archived: next })
      });
      if (!res.ok) throw new Error("archive failed");
      if (next && pathname === `/chat/${convo.id}`) router.push("/chat");
    } catch {
      setConversations((prev) =>
        prev.map((c) => (c.id === convo.id ? { ...c, archived: !next } : c))
      );
    }
  };

  const filteredProjects = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        conversations.some(
          (c) => (c.project_id === p.id || c.id === p.conversation_id) && c.title.toLowerCase().includes(q)
        )
    );
  }, [projects, conversations, query]);

  const visibleProjects = showAllProjects ? filteredProjects : filteredProjects.slice(0, 3);

  const currentProjectFor = useCallback(
    (c: ConversationRow): string | null =>
      c.project_id ?? projects.find((p) => p.conversation_id === c.id)?.id ?? null,
    [projects]
  );

  const assignConversation = async (convoId: string, projectId: string | null) => {
    const previous = conversations;
    setMovingId(null);
    setConversations((prev) =>
      prev.map((c) => (c.id === convoId ? { ...c, project_id: projectId } : c))
    );
    try {
      const res = await fetch(`/api/conversations/${convoId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ project_id: projectId })
      });
      if (!res.ok) throw new Error("move failed");
      notifyConversationsChanged();
    } catch {
      setConversations(previous);
    }
  };

  const renderConversation = (c: ConversationRow, index: number, nested = false) => {
    const currentProject = currentProjectFor(c);
    const live = workingByConversation.get(c.id);
    const isWorking = Boolean(live?.working);
    const isCurrent = pathname === `/chat/${c.id}`;
    return (
      <li
        key={c.id}
        className={cn("list-enter group relative", nested && "ml-3")}
        style={{ animationDelay: `${Math.min(index, 10) * 28}ms` }}
      >
        {renameId === c.id ? (
          <div className="flex items-center rounded-xl bg-ink-800/70 px-2.5 py-1.5">
            <input
              autoFocus
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              onBlur={() => void renameConversation(c.id, renameDraft)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void renameConversation(c.id, renameDraft);
                } else if (e.key === "Escape") {
                  setRenameId(null);
                }
              }}
              maxLength={120}
              aria-label="Rename conversation"
              className="w-full rounded-lg border border-violet-500/50 bg-ink-950/70 px-2 py-1 text-[12.5px] text-fg outline-none"
            />
          </div>
        ) : (
          <Link
            href={`/chat/${c.id}`}
            data-active={isCurrent ? "true" : undefined}
            data-working={isWorking ? "true" : undefined}
            className={cn(
              "flex items-start gap-2 rounded-xl px-2.5 py-2 pr-[104px] text-[13px] transition-all duration-200",
              nested && "py-1.5 pr-[92px] text-[12px]",
              isCurrent
                ? "bg-violet-600/15 text-violet-100"
                : "text-muted hover:bg-ink-800/70 hover:text-fg"
            )}
          >
            {isWorking ? (
              <Spinner className="mt-0.5 h-3.5 w-3.5 shrink-0 text-violet-300" />
            ) : (
              <MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-70" />
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate">{c.title}</span>
              {isWorking ? (
                <span className="flex items-center gap-1.5 truncate text-[11px] font-medium text-violet-300">
                  <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-violet-400" />
                  <span className="truncate">{live?.label || "Working…"}</span>
                </span>
              ) : (
                <span className="block text-[11px] text-muted/55">{formatRelative(c.updated_at)}</span>
              )}
            </span>
          </Link>
        )}
        <div
          className={cn(
            "absolute right-1.5 top-1.5 flex items-center gap-0.5 rounded-lg bg-ink-900/85 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100",
            (movingId === c.id || renameId === c.id || isWorking) && "opacity-100"
          )}
        >
          {isWorking && (
            <button
              type="button"
              onClick={() => cancelChatSession(c.id)}
              className="rounded-md p-1 text-violet-200 transition hover:bg-violet-500/20 hover:text-white"
              aria-label={`Stop ${c.title}`}
              title="Stop this task"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
            </button>
          )}
          {!c.archived && (
            <button
              type="button"
              onClick={() => setMovingId((v) => (v === c.id ? null : c.id))}
              className="rounded-md p-1 text-muted/60 transition hover:bg-ink-700 hover:text-violet-300"
              aria-label={`Put ${c.title} in a project`}
              title={currentProject ? "Move to another project" : "Put in project"}
            >
              <FolderKanban className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setRenameDraft(c.title);
              setRenameId(c.id);
            }}
            className="rounded-md p-1 text-muted/60 transition hover:bg-ink-700 hover:text-fg"
            aria-label={`Rename ${c.title}`}
            title="Rename"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          {c.archived ? (
            <button
              type="button"
              onClick={() => void setArchived(c, false)}
              className="rounded-md p-1 text-muted/60 transition hover:bg-ink-700 hover:text-emerald-300"
              aria-label={`Restore ${c.title}`}
              title="Restore from archive"
            >
              <ArchiveRestore className="h-3.5 w-3.5" />
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void togglePin(c)}
                className="rounded-md p-1 text-muted/60 transition hover:bg-ink-700 hover:text-violet-300"
                aria-label={c.pinned ? `Unpin ${c.title}` : `Pin ${c.title}`}
                title={c.pinned ? "Unpin" : "Pin to top"}
              >
                {c.pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => void setArchived(c, true)}
                className="rounded-md p-1 text-muted/60 transition hover:bg-ink-700 hover:text-fg"
                aria-label={`Archive ${c.title}`}
                title="Archive chat"
              >
                <Archive className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => void deleteConversation(c.id)}
            className="rounded-md p-1 text-muted/60 transition hover:bg-red-500/15 hover:text-red-300"
            aria-label={`Delete ${c.title}`}
            title="Delete chat"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
        {movingId === c.id && (
          <>
            <button
              type="button"
              className="fixed inset-0 z-30 cursor-default"
              aria-label="Close project menu"
              onClick={() => setMovingId(null)}
            />
            <div className="absolute right-1.5 top-8 z-40 w-48 rounded-xl border border-ink-700 bg-ink-900 p-1 shadow-2xl">
              <p className="px-2 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted/60">
                Put chat in project
              </p>
              <div className="max-h-52 overflow-y-auto">
                {projects.length === 0 && (
                  <Link
                    href="/projects"
                    onClick={() => setMovingId(null)}
                    className="block rounded-lg px-2 py-1.5 text-[12px] text-violet-300 hover:bg-ink-800"
                  >
                    Create a project first
                  </Link>
                )}
                {projects.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => void assignConversation(c.id, p.id)}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] text-muted transition hover:bg-ink-800 hover:text-fg"
                  >
                    <FolderKanban className="h-3.5 w-3.5 shrink-0 text-violet-400/80" />
                    <span className="min-w-0 flex-1 truncate">{p.name}</span>
                    {currentProject === p.id && <Check className="h-3 w-3 shrink-0 text-violet-300" />}
                  </button>
                ))}
              </div>
              {currentProject && (
                <button
                  type="button"
                  onClick={() => void assignConversation(c.id, null)}
                  className="mt-1 flex w-full items-center gap-2 rounded-lg border-t border-ink-700/70 px-2 py-1.5 text-left text-[12px] text-muted transition hover:bg-red-500/10 hover:text-red-300"
                >
                  <X className="h-3.5 w-3.5" /> Remove from project
                </button>
              )}
            </div>
          </>
        )}
      </li>
    );
  };

  if (!backupReady) {
    return (
      <div className="flex h-screen items-center justify-center bg-black">
        <div className="flex flex-col items-center gap-3 text-muted">
          <Spinner className="h-5 w-5" />
          <p className="text-xs">Loading your workspace…</p>
        </div>
      </div>
    );
  }

  const sidebar = (
    <div className="app-sidebar flex h-full w-[280px] flex-col border-r border-ink-700/50 bg-[var(--sidebar-bg)]">
      {/* Brand + collapse */}
      <div className="flex items-center justify-between px-4 pb-2 pt-4">
        <Link href="/dashboard" aria-label="Nexus AI dashboard" className="min-w-0">
          <NexusLogo />
        </Link>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setSidebarCollapsed(true)}
            className="hidden h-8 w-8 items-center justify-center rounded-lg text-muted transition hover:bg-ink-800/70 hover:text-fg lg:inline-flex"
            aria-label="Collapse sidebar"
            title="Collapse sidebar"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
          <button
            type="button"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted transition hover:bg-ink-800/70 hover:text-fg lg:hidden"
            onClick={() => setOpen(false)}
            aria-label="Close sidebar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Chat + project search — always available */}
      <div className="px-3 pb-1 pt-1">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted/60" />
          <input
            id="sidebar-chat-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search chats and projects… (Ctrl K)"
            aria-label="Search chats and projects"
            className="w-full rounded-xl border border-ink-700/80 bg-ink-950/60 py-2 pl-8 pr-8 text-xs text-fg outline-none transition focus:border-violet-500/60 focus:ring-2 focus:ring-violet-500/20"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted hover:text-fg"
              aria-label="Clear search"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* New chat */}
      <div className="px-3 pt-2">
        <Link
          href="/chat"
          className="group flex w-full items-center gap-2.5 rounded-xl border border-ink-700/70 bg-ink-800/70 px-3 py-2.5 text-[13px] font-medium text-fg shadow-[0_10px_30px_-18px_rgba(0,0,0,0.9)] transition hover:border-violet-500/40 hover:bg-violet-600/15 active:scale-[0.985]"
        >
          <SquarePen className="h-4 w-4 text-violet-300 transition group-hover:rotate-[-8deg]" />
          New chat
          <kbd className="ml-auto rounded-md border border-ink-700/80 px-1.5 py-0.5 font-sans text-[10px] font-normal text-muted/60">
            Ctrl ⇧ O
          </kbd>
        </Link>
      </div>

      {/* Workspace nav */}
      <nav className="mt-3 px-3">
        <p className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted/60">
          Workspace
        </p>
        <ul className="space-y-0.5">
          {NAV.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                className={cn(
                  "group flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] font-medium transition-all duration-200",
                  isActive(item.href)
                    ? "bg-violet-600/15 text-violet-100"
                    : "text-muted hover:bg-ink-800/60 hover:text-fg"
                )}
              >
                <item.icon
                  className={cn(
                    "h-4 w-4 transition-transform duration-200 group-hover:scale-110",
                    isActive(item.href) && "text-violet-300"
                  )}
                />
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <div className="mx-4 my-2 h-px bg-ink-700/60" />

      {/* Scrollable sections */}
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {pinned.length > 0 && (
          <section className="mb-3">
            <p className="flex items-center gap-1.5 px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted/60">
              <Pin className="h-3 w-3" /> Pinned
            </p>
            <ul className="space-y-0.5">{pinned.map((c, i) => renderConversation(c, i))}</ul>
          </section>
        )}

        <section className="mb-3">
          <p className="flex items-center justify-between px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted/60">
            <span className="flex items-center gap-1.5">
              <FolderKanban className="h-3 w-3" /> Projects
            </span>
            <span className="flex items-center gap-2 normal-case tracking-normal">
              <Link
                href="/projects?new=1"
                className="inline-flex items-center gap-0.5 text-[10px] font-medium text-violet-300/90 hover:text-violet-200"
              >
                <Plus className="h-3 w-3" /> New project
              </Link>
              <Link href="/projects" className="text-[10px] font-medium text-muted/70 hover:text-fg">
                View all
              </Link>
            </span>
          </p>
          {visibleProjects.length === 0 ? (
            <Link
              href="/projects"
              className="mx-1 flex items-center gap-2 rounded-xl border border-dashed border-ink-700/70 px-2.5 py-2 text-[12px] text-muted/70 transition hover:border-violet-500/40 hover:text-fg"
            >
              <FolderKanban className="h-3.5 w-3.5" />
              Create your first project
            </Link>
          ) : (
            <ul className="space-y-0.5">
              {visibleProjects.map((p) => {
                const chats = projectConversations(p);
                return (
                  <li key={p.id} className="group/project relative">
                    <Link
                      href={`/chat?project=${p.id}`}
                      data-active={pathname === `/projects/${p.id}` ? "true" : undefined}
                      className="flex items-center gap-2 rounded-xl px-2.5 py-2 pr-8 text-[12.5px] text-muted transition hover:bg-ink-800/60 hover:text-fg"
                    >
                      <FolderKanban className="h-3.5 w-3.5 shrink-0 text-violet-400/80" />
                      <span className="min-w-0 flex-1 truncate">{p.name}</span>
                      {p.folder && (
                        <span className="hidden max-w-[90px] truncate text-[10px] text-muted/45 group-hover/project:hidden">
                          {p.folder}
                        </span>
                      )}
                    </Link>
                    <Link
                      href={`/projects/${p.id}`}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-muted/60 opacity-0 transition hover:bg-ink-700 hover:text-violet-200 group-hover/project:opacity-100 focus:opacity-100"
                      aria-label={`Open ${p.name} workspace`}
                      title="Open project workspace"
                    >
                      <Code2 className="h-3.5 w-3.5" />
                    </Link>
                    {chats.length > 0 && (
                      <ul className="space-y-0.5 border-l border-ink-700/50 ml-4 pl-0.5">
                        {chats.map((c, i) => renderConversation(c, i, true))}
                      </ul>
                    )}
                  </li>
                );
              })}
              {filteredProjects.length > 3 && (
                <button
                  type="button"
                  onClick={() => setShowAllProjects((v) => !v)}
                  className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-muted/70 transition hover:bg-ink-800/60 hover:text-fg"
                >
                  {showAllProjects ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                  {showAllProjects ? "Show less" : `Show ${filteredProjects.length - 3} more`}
                </button>
              )}
            </ul>
          )}
        </section>

        <section>
          <p className="flex items-center justify-between px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted/60">
            <span>Recent chats</span>
            {conversations.length > 0 && (
              <span className="font-medium normal-case tracking-normal text-muted/45">
                {conversations.length} chat{conversations.length === 1 ? "" : "s"}
              </span>
            )}
          </p>
          {conversations.length === 0 ? (
            <p className="px-2 py-2 text-xs text-muted/60">No conversations yet.</p>
          ) : recents.length === 0 && pinned.length === 0 ? (
            filteredProjects.length === 0 && archived.length === 0 ? (
              <p className="px-2 py-2 text-xs text-muted/60">No matches for “{query}”.</p>
            ) : archived.length > 0 && recents.length === 0 && pinned.length === 0 ? (
              <p className="px-2 py-2 text-xs text-muted/60">
                No active chats{query.trim() ? ` for “${query.trim()}”` : ""}. Check Archived below.
              </p>
            ) : (
              <p className="px-2 py-2 text-xs text-muted/60">
                {query.trim() ? "All matching chats are inside projects above." : "All chats are filed inside projects above."}
              </p>
            )
          ) : (
            <ul className="space-y-0.5">
              {recents.map((c, i) => renderConversation(c, i))}
            </ul>
          )}
        </section>

        {archived.length > 0 && (
          <section className="mt-4">
            <button
              type="button"
              onClick={() => setShowArchived((v) => !v)}
              className="flex w-full items-center justify-between rounded-lg px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted/60 transition hover:text-fg"
              aria-expanded={showArchived}
            >
              <span className="flex items-center gap-1.5">
                {showArchived ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                Archived
              </span>
              <span className="font-medium normal-case tracking-normal text-muted/45">{archived.length}</span>
            </button>
            {showArchived && (
              <ul className="space-y-0.5">
                {archived.map((c, i) => renderConversation(c, i))}
              </ul>
            )}
          </section>
        )}
      </div>

      {/* Footer profile */}
      <div className="relative border-t border-ink-700/50 p-3">
        {profileMenuOpen && (
          <>
            <button
              type="button"
              className="fixed inset-0 z-30 cursor-default"
              aria-label="Close profile menu"
              onClick={() => setProfileMenuOpen(false)}
            />
            <div className="origin-pop absolute inset-x-3 bottom-full z-40 mb-2 rounded-2xl border border-ink-700 bg-ink-900 p-1.5 shadow-2xl" role="menu">
              <div className="border-b border-ink-700/60 px-2.5 pb-2 pt-1.5">
                <p className="truncate text-[12.5px] font-semibold text-fg">{user.name || "Account"}</p>
                <p className="truncate text-[11px] text-muted/70">Account settings</p>
              </div>
              <Link
                href="/settings"
                onClick={() => setProfileMenuOpen(false)}
                className="mt-1 flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-muted transition hover:bg-ink-800 hover:text-fg"
                role="menuitem"
              >
                <Settings className="h-3.5 w-3.5" /> Settings
                <kbd className="ml-auto rounded border border-ink-700/70 px-1 text-[10px] text-muted/50">Ctrl ,</kbd>
              </Link>
              <Link
                href="/settings/appearance"
                onClick={() => setProfileMenuOpen(false)}
                className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-muted transition hover:bg-ink-800 hover:text-fg"
                role="menuitem"
              >
                <Pencil className="h-3.5 w-3.5" /> Appearance
              </Link>
              <Link
                href="/settings/shortcuts"
                onClick={() => setProfileMenuOpen(false)}
                className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-muted transition hover:bg-ink-800 hover:text-fg"
                role="menuitem"
              >
                <SquarePen className="h-3.5 w-3.5" /> Keyboard shortcuts
              </Link>
              {desktopReady && (
                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    void window.nexusDesktop?.openSetup?.();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-muted transition hover:bg-ink-800 hover:text-fg"
                  role="menuitem"
                >
                  <Server className="h-3.5 w-3.5" /> Server settings
                </button>
              )}
              {desktopReady && (
                <div
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] text-muted/60"
                  title="Installed Nexus AI Desktop version"
                >
                  <span>Nexus AI Desktop</span>
                  <span className="font-mono text-muted/85">
                    {desktopUpdate?.currentVersion ? `v${desktopUpdate.currentVersion}` : "version unavailable"}
                  </span>
                </div>
              )}
              {desktopReady && (
                <button
                  type="button"
                  onClick={handleDesktopUpdateClick}
                  disabled={desktopUpdateBusy || desktopUpdate?.state === "unsupported"}
                  title={desktopUpdateTitle}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-muted transition hover:bg-ink-800 hover:text-fg disabled:cursor-default disabled:opacity-60 disabled:hover:bg-transparent disabled:hover:text-muted"
                  role="menuitem"
                >
                  <RefreshCw className={cn("h-3.5 w-3.5 shrink-0", (desktopUpdate?.state === "checking" || desktopUpdate?.state === "downloading") && "animate-spin")} />
                  <span className="min-w-0 flex-1 truncate">{desktopUpdateLabel}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void signOut()}
                disabled={signingOut}
                className="mt-1 flex w-full items-center gap-2 rounded-lg border-t border-ink-700/60 px-2.5 py-2 text-left text-xs text-muted transition hover:bg-red-500/10 hover:text-red-300 disabled:opacity-50"
                role="menuitem"
              >
                <LogOut className="h-3.5 w-3.5" /> {signingOut ? "Signing out…" : "Sign out"}
              </button>
            </div>
          </>
        )}
        <button
          type="button"
          onClick={() => setProfileMenuOpen((v) => !v)}
          className="flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left transition hover:bg-ink-800/50"
          aria-haspopup="menu"
          aria-expanded={profileMenuOpen}
          title="Account menu"
        >
          {user.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={user.avatarUrl.slice(0, 64)}
              src={user.avatarUrl}
              alt=""
              referrerPolicy="no-referrer"
              className="h-8 w-8 shrink-0 rounded-full border border-ink-700/60 object-cover"
            />
          ) : (
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-500/40 to-fuchsia-500/25 text-xs font-semibold text-violet-100">
              {initials}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12.5px] font-medium">{user.name || "Account"}</p>
            <p className="truncate text-[11px] text-muted/60">
              {liveSessions.filter((s) => s.working).length > 0
                ? `${liveSessions.filter((s) => s.working).length} task${liveSessions.filter((s) => s.working).length === 1 ? "" : "s"} running`
                : "Account settings"}
            </p>
          </div>
          <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 text-muted/60 transition", profileMenuOpen && "rotate-180")} />
        </button>
      </div>
    </div>
  );

  const rail = (
    <div className="app-sidebar hidden h-full w-[56px] flex-col items-center gap-2 border-r border-ink-700/50 bg-[var(--sidebar-bg)] py-4 lg:flex">
      <button
        type="button"
        onClick={() => setSidebarCollapsed(false)}
        className="flex h-9 w-9 items-center justify-center rounded-xl text-muted transition hover:bg-ink-800 hover:text-fg"
        aria-label="Expand sidebar"
        title="Expand sidebar"
      >
        <PanelLeftOpen className="h-4 w-4" />
      </button>
      <Link
        href="/chat"
        className="flex h-9 w-9 items-center justify-center rounded-xl border border-ink-700/70 bg-ink-800/70 text-violet-200 transition hover:border-violet-500/40 hover:bg-violet-600/20"
        aria-label="New chat"
        title="New chat"
      >
        <MessageSquarePlus className="h-4 w-4" />
      </Link>
      <div className="my-1 h-px w-6 bg-ink-700/60" />
      {NAV.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          className={cn(
            "flex h-9 w-9 items-center justify-center rounded-xl transition",
            isActive(item.href)
              ? "bg-violet-600/20 text-violet-200"
              : "text-muted hover:bg-ink-800 hover:text-fg"
          )}
          aria-label={item.label}
          title={item.label}
        >
          <item.icon className="h-4 w-4" />
        </Link>
      ))}
    </div>
  );

  return (
    <div className="relative flex h-screen flex-col overflow-hidden bg-[var(--app-bg)]">
      <DesktopTitlebar />
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
      <aside className="relative z-10 hidden lg:block">{collapsed ? rail : sidebar}</aside>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm animate-fade-in" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 animate-slide-in">{sidebar}</div>
        </div>
      )}

      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        {activity.working && (
          <>
            {/* Slim animated progress line across the top of the app while the AI works */}
            <div className="pointer-events-none fixed inset-x-0 top-0 z-40 h-[3px] overflow-hidden bg-violet-500/10">
              <div className="h-full w-1/4 rounded-full bg-gradient-to-r from-violet-400 via-fuchsia-400 to-violet-400 shadow-[0_0_12px_rgba(167,139,250,0.9)] animate-working-bar" />
            </div>
            {/* Chat pages already show a working pill in their own header — no duplicate. */}
            {!pathname.startsWith("/chat") && (
              <div
                role="status"
                aria-live="polite"
                className="pointer-events-none fixed right-4 top-5 z-30 flex items-center gap-2 rounded-full border border-violet-500/40 bg-ink-900/95 px-3.5 py-1.5 text-xs font-medium text-violet-100 shadow-[0_10px_30px_-10px_rgba(0,0,0,0.85)] backdrop-blur animate-fade-in"
              >
                <Spinner className="h-3.5 w-3.5" />
                <span className="relative flex h-1.5 w-1.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-violet-400 opacity-75" />
                  <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-violet-300" />
                </span>
                {activity.label}
              </div>
            )}
          </>
        )}
        <header className="app-topbar relative z-10 flex items-center gap-3 border-b border-ink-700/50 bg-[var(--panel-bg)] px-4 py-3 lg:hidden">
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="btn-ghost p-2"
            aria-label="Open sidebar"
          >
            <Menu className="h-5 w-5" />
          </button>
          <Link href="/dashboard">
            <NexusLogo size="sm" />
          </Link>
        </header>

        <main
          id="main-content"
          className={cn(
            "relative min-h-0 flex-1",
            onChatRoute ? "overflow-hidden" : "overflow-y-auto"
          )}
        >
          {/* The chat stays mounted across navigation so a response keeps
              building while you browse other pages. */}
          <div className={cn("h-full", !onChatRoute && "hidden")}>
            <Suspense fallback={null}>
              <ChatView />
            </Suspense>
          </div>
          <div className={cn(onChatRoute && "hidden")}>{children}</div>
        </main>
      </div>

      {(updateReady || desktopUpdate?.state === "ready") && (
        <div className="fixed bottom-5 right-5 z-50 flex flex-col items-end gap-2 animate-fade-in">
          {desktopUpdate?.state === "ready" && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-3 rounded-full border border-violet-500/50 bg-ink-900/95 px-4 py-2 text-sm shadow-[0_20px_50px_-20px_rgba(0,0,0,0.9)] backdrop-blur"
            >
              <span className="text-fg/90">
                App update{desktopUpdate.availableVersion ? ` ${desktopUpdate.availableVersion}` : ""} ready
              </span>
              <button
                type="button"
                onClick={() => {
                  void window.nexusDesktop?.updater
                    ?.install()
                    .then((res) => {
                      if (res?.status) setDesktopUpdate(res.status);
                    })
                    .catch(() => {});
                }}
                className="inline-flex min-h-[36px] items-center rounded-full bg-violet-600 px-3.5 text-[13px] font-medium text-white transition hover:bg-violet-500"
              >
                Restart &amp; install
              </button>
            </div>
          )}
          {updateReady && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-3 rounded-full border border-violet-500/50 bg-ink-900/95 px-4 py-2 text-sm shadow-[0_20px_50px_-20px_rgba(0,0,0,0.9)] backdrop-blur"
            >
              <span className="text-fg/90">New version ready</span>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex min-h-[36px] items-center rounded-full bg-violet-600 px-3.5 text-[13px] font-medium text-white transition hover:bg-violet-500"
              >
                Reload
              </button>
            </div>
          )}
        </div>
      )}

      {undoDelete && (
        <div className="pointer-events-none fixed inset-x-0 bottom-5 z-50 flex justify-center px-4">
          <div
            role="status"
            aria-live="polite"
            className="undo-bar pointer-events-auto flex items-center gap-3 rounded-full border border-ink-600/80 bg-ink-900/95 px-4 py-2 text-sm shadow-[0_20px_50px_-20px_rgba(0,0,0,0.9)] backdrop-blur"
          >
            <span className="max-w-[220px] truncate text-muted">
              Deleted “{undoDelete.convo.title}”
            </span>
            <button
              type="button"
              onClick={undoDeleteNow}
              className="inline-flex min-h-[36px] items-center rounded-full bg-violet-600/25 px-3.5 text-[13px] font-medium text-violet-100 transition hover:bg-violet-600/40"
            >
              Undo
            </button>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
