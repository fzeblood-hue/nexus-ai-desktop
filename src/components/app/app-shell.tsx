"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LayoutDashboard,
  MessageSquarePlus,
  Scale,
  Settings,
  LogOut,
  Menu,
  X,
  MessageSquare,
  Trash2,
  Server,
  Monitor,
  FolderKanban,
  Search,
  Pin,
  PinOff,
  Library,
  PanelLeftClose,
  PanelLeftOpen,
  SquarePen,
  ChevronDown,
  ChevronRight
} from "lucide-react";
import { NexusLogo } from "@/components/ui/logo";
import { ChatView } from "@/components/chat/chat-view";
import { createClient } from "@/lib/supabase/client";
import { cn, formatRelative } from "@/lib/utils";
import { saveUiPrefs, uiPrefsTouched, type UiPrefs } from "@/lib/ui-prefs";
import { applyTheme, notifyConversationsChanged, themeTouchedThisSession } from "@/lib/client-api";
import { useAppActivity } from "@/lib/use-app-activity";
import { Spinner } from "@/components/ui/spinner";
import type { ConversationRow } from "@/lib/types";

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/models", label: "Library", icon: Library },
  { href: "/projects", label: "Projects", icon: FolderKanban },
  { href: "/compare", label: "Compare", icon: Scale },
  { href: "/settings", label: "Settings", icon: Settings }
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
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [showAllProjects, setShowAllProjects] = useState(false);
  const [showAllRecents, setShowAllRecents] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [desktopReady, setDesktopReady] = useState(false);
  const [undoDelete, setUndoDelete] = useState<{ convo: ConversationRow } | null>(null);
  const undoDeleteRef = useRef<ConversationRow | null>(null);
  const undoTimer = useRef<number | null>(null);
  const [updateReady, setUpdateReady] = useState(false);
  const activity = useAppActivity();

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
            const prefs: UiPrefs = {
              buttonFinish: s.button_finish,
              dockPlacement: s.dock_placement,
              accent: s.accent,
              font: s.font,
              soundsEnabled: s.sounds_enabled,
              soundVolume: s.sound_volume,
              customTheme: Boolean(s.custom_theme),
              customAccent: s.custom_accent || "#8b5cf6",
              customBg: s.custom_bg || "#07060b",
              customSurface: s.custom_surface || "#0f0e17",
              customText: s.custom_text || "#eceae5"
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
    const handler = () => void loadConversations();
    window.addEventListener("nexus:conversations", handler);
    return () => window.removeEventListener("nexus:conversations", handler);
  }, [loadConversations]);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  // Close the mobile drawer / search with Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        setSearchOpen(false);
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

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

  const pinned = useMemo(
    () => filteredConversations.filter((c) => c.pinned),
    [filteredConversations]
  );
  const recents = useMemo(
    () => filteredConversations.filter((c) => !c.pinned),
    [filteredConversations]
  );

  const filteredProjects = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter((p) => p.name.toLowerCase().includes(q));
  }, [projects, query]);

  const visibleProjects = showAllProjects ? filteredProjects : filteredProjects.slice(0, 3);
  const visibleRecents = showAllRecents ? recents : recents.slice(0, 12);

  const renderConversation = (c: ConversationRow, index: number) => (
    <li
      key={c.id}
      className="list-enter group relative"
      style={{ animationDelay: `${Math.min(index, 10) * 28}ms` }}
    >
      <Link
        href={`/chat/${c.id}`}
        className={cn(
          "flex items-start gap-2 rounded-xl px-2.5 py-2 pr-14 text-[13px] transition-all duration-200",
          pathname === `/chat/${c.id}`
            ? "bg-violet-600/15 text-violet-100"
            : "text-muted hover:bg-ink-800/70 hover:text-fg"
        )}
      >
        <MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-70" />
        <span className="min-w-0 flex-1">
          <span className="block truncate">{c.title}</span>
          <span className="block text-[11px] text-muted/55">{formatRelative(c.updated_at)}</span>
        </span>
      </Link>
      <div className="absolute right-1.5 top-1.5 flex items-center gap-0.5 opacity-0 transition group-hover:opacity-100">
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
          onClick={() => void deleteConversation(c.id)}
          className="rounded-md p-1 text-muted/60 transition hover:bg-red-500/15 hover:text-red-300"
          aria-label={`Delete ${c.title}`}
          title="Delete chat"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </li>
  );

  const sidebar = (
    <div className="flex h-full w-[280px] flex-col border-r border-ink-700/50 bg-black">
      {/* Brand + actions */}
      <div className="flex items-center justify-between px-4 pb-2 pt-4">
        <Link href="/dashboard" aria-label="Nexus AI dashboard" className="min-w-0">
          <NexusLogo />
        </Link>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setSearchOpen((v) => !v)}
            className={cn(
              "inline-flex h-8 w-8 items-center justify-center rounded-lg transition",
              searchOpen
                ? "bg-ink-800 text-fg"
                : "text-muted hover:bg-ink-800/70 hover:text-fg"
            )}
            aria-label="Search chats and projects"
            title="Search chats and projects"
          >
            <Search className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setCollapsed(true)}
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

      {searchOpen && (
        <div className="px-3 pb-1 pt-1 animate-fade-in">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted/60" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search chats and projects…"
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
      )}

      {/* New chat */}
      <div className="px-3 pt-2">
        <Link
          href="/chat"
          className="group flex w-full items-center gap-2.5 rounded-xl border border-ink-700/70 bg-ink-800/70 px-3 py-2.5 text-[13px] font-medium text-fg shadow-[0_10px_30px_-18px_rgba(0,0,0,0.9)] transition hover:border-violet-500/40 hover:bg-violet-600/15 active:scale-[0.985]"
        >
          <SquarePen className="h-4 w-4 text-violet-300 transition group-hover:rotate-[-8deg]" />
          New chat
          <span className="ml-auto inline-flex items-center gap-1 rounded-md border border-ink-700/80 px-1.5 py-0.5 text-[10px] text-muted/70">
            <span className="hidden sm:inline">Ctrl K search</span>
          </span>
        </Link>
      </div>

      {/* Primary nav */}
      <nav className="mt-2 px-3">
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
            <ul className="space-y-0.5">{pinned.map(renderConversation)}</ul>
          </section>
        )}

        <section className="mb-3">
          <p className="flex items-center justify-between px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted/60">
            <span className="flex items-center gap-1.5">
              <FolderKanban className="h-3 w-3" /> Projects
            </span>
            <Link href="/projects" className="text-[10px] font-medium normal-case tracking-normal text-violet-300/80 hover:text-violet-200">
              View all
            </Link>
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
                const convo = p.conversation_id
                  ? conversations.find((c) => c.id === p.conversation_id)
                  : undefined;
                return (
                  <li key={p.id} className="group/project">
                    <Link
                      href={`/chat?project=${p.id}`}
                      className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-[12.5px] text-muted transition hover:bg-ink-800/60 hover:text-fg"
                    >
                      <FolderKanban className="h-3.5 w-3.5 shrink-0 text-violet-400/80" />
                      <span className="min-w-0 flex-1 truncate">{p.name}</span>
                      {p.folder && (
                        <span className="hidden max-w-[90px] truncate text-[10px] text-muted/45 group-hover/project:inline">
                          {p.folder}
                        </span>
                      )}
                    </Link>
                    {convo && (
                      <Link
                        href={`/chat/${convo.id}`}
                        className="ml-5 flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11.5px] text-muted/70 transition hover:bg-ink-800/60 hover:text-fg"
                      >
                        <MessageSquare className="h-3 w-3 shrink-0" />
                        <span className="min-w-0 flex-1 truncate">{convo.title}</span>
                      </Link>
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
          <p className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted/60">
            Recents
          </p>
          {conversations.length === 0 ? (
            <p className="px-2 py-2 text-xs text-muted/60">No conversations yet.</p>
          ) : recents.length === 0 && pinned.length === 0 ? (
            <p className="px-2 py-2 text-xs text-muted/60">No matches for “{query}”.</p>
          ) : (
            <ul className="space-y-0.5">
              {visibleRecents.map((c, i) => renderConversation(c, i))}
              {recents.length > 12 && (
                <button
                  type="button"
                  onClick={() => setShowAllRecents((v) => !v)}
                  className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-muted/70 transition hover:bg-ink-800/60 hover:text-fg"
                >
                  {showAllRecents ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                  {showAllRecents ? "Show less" : `Show ${recents.length - 12} more`}
                </button>
              )}
            </ul>
          )}
        </section>
      </div>

      {/* Footer profile */}
      <div className="border-t border-ink-700/50 p-3">
        {desktopReady && (
          <button
            type="button"
            onClick={() => void window.nexusDesktop?.openSetup?.()}
            className="mb-2 flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-[12px] text-muted transition hover:bg-ink-800/70 hover:text-fg"
            title="Change the Nexus server this app connects to"
          >
            <Server className="h-3.5 w-3.5" /> Server settings
            <span className="ml-auto inline-flex items-center gap-1 rounded-md border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
              <Monitor className="h-3 w-3" /> Desktop
            </span>
          </button>
        )}
        <div className="flex items-center gap-2.5 rounded-xl px-2 py-2 transition hover:bg-ink-800/50">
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
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            disabled={signingOut}
            className="rounded-lg p-2 text-muted transition hover:bg-ink-800 hover:text-fg disabled:opacity-50"
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );

  const rail = (
    <div className="hidden h-full w-[56px] flex-col items-center gap-2 border-r border-ink-700/50 bg-black py-4 lg:flex">
      <button
        type="button"
        onClick={() => setCollapsed(false)}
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
    <div className="relative flex h-screen overflow-hidden bg-black">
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
        <header className="relative z-10 flex items-center gap-3 border-b border-ink-700/50 bg-black px-4 py-3 lg:hidden">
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

      {updateReady && (
        <div className="fixed bottom-5 right-5 z-50 animate-fade-in">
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
  );
}
