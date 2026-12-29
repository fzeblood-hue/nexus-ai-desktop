"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  AudioLines,
  Check,
  Copy,
  Download,
  FileCode2,
  FolderKanban,
  FolderOpen,
  FolderPlus,
  MessageSquarePlus,
  Mic,
  MonitorDown,
  ShieldAlert,
  Paperclip,
  Pencil,
  Plus,
  RefreshCw,
  RotateCw,
  Square,
  ThumbsDown,
  ThumbsUp,
  Volume2,
  X
} from "lucide-react";
import { apiFetch, notifyConversationsChanged, setAppActivity } from "@/lib/client-api";
import type { ChatMessage, MessageRow, PreferencesRow, PublicModel } from "@/lib/types";
import { ArtifactPreview, RichMessage } from "@/components/chat/artifact";
import { Spinner } from "@/components/ui/spinner";
import { Skeleton, SoundWave, TabPill } from "@/components/ui/motion-kit";
import SignalOrb, { type SignalOrbState } from "@/components/ui/signal-orb";
import ElectricBorder from "@/components/ui/electric-border";
import { ToolRun, type ToolStep } from "@/components/chat/tool-activity";
import { ThoughtBlock } from "@/components/chat/thought-block";
import { ReplyStatus } from "@/components/chat/reply-status";
import { AutoJbModal, type AutoJbPreset } from "@/components/chat/auto-jb-modal";
import { ModelPicker, ThinkMenu, THINK_VALUES, type ThinkValue } from "@/components/chat/model-picker";
import { renderClipFromFrames } from "@/lib/video/render-clip";
import { useUiPrefs } from "@/lib/use-ui-prefs";
import { playSound } from "@/lib/sound";
import { looksLikeRefusal } from "@/lib/jailbreak";
import {
  describeToolCall,
  executeDesktopTool,
  isBuiltinTool,
  parseDirectDesktopCommand,
  parseNexusToolCall,
  stripToolBlocks,
  summarizeDesktopResult,
  syncProjectToDesktop,
  type NexusToolCall,
  type ProjectContext
} from "@/lib/desktop";
import { cn } from "@/lib/utils";
import {
  CONTROL_EVENT,
  getControlEnabled,
  isAutoApproveEnabled,
  setAutoApproveEnabled
} from "@/lib/control-settings";
import {
  createRecognizer,
  createSpeechStream,
  recorderSupported,
  speakText,
  type SpeechStream,
  speechInputSupported,
  speechOutputSupported,
  startMicLevel,
  startWavRecording,
  transcribeAudio,
  type SpeechRecognizer,
  type WavRecorder
} from "@/lib/voice";
import { compressImageFile } from "@/lib/image";
import { takePendingChat, type PendingAttachment } from "@/lib/pending-chat";

interface Attachment {
  id: string;
  kind: "image" | "text" | "other";
  name: string;
  dataUrl?: string;
  text?: string;
}

interface IncomingMessage {
  role: "user" | "assistant";
  content: string;
  images?: string[];
}

type BuilderMode = "build" | "plan";
type MediaKind = "chat" | "image" | "video";

const ORB_COLORS: Record<SignalOrbState, { color: string; highlight: string }> = {
  idle: { color: "#2852f5", highlight: "#7ec9ff" },
  listening: { color: "#10b981", highlight: "#6ee7b7" },
  thinking: { color: "#8b5cf6", highlight: "#c4b5fd" },
  speaking: { color: "#f43f5e", highlight: "#ff7e7e" }
};

const SUGGESTIONS = [
  "Build a sleek landing page for a coffee subscription",
  "Explain quantum computing like I'm five",
  "Write a Python script that renames files in bulk",
  "Compare React and Vue for a new dashboard"
];

/** Human summary of what a tool call is about to do (shown while it runs). */
/** True when an open_path call targets the attached project (folder, file, or relative path). */
function isProjectOpenPath(rawPath: unknown, rel: unknown, dir?: string | null): boolean {
  if (!dir) return false;
  if (typeof rel === "string" && rel) return true;
  const p = typeof rawPath === "string" ? rawPath.trim() : "";
  if (!p) return true; // no path → the project folder
  const norm = (s: string) => s.replace(/\\/g, "/").replace(/\/+$/g, "").toLowerCase();
  const root = norm(dir);
  const target = norm(p);
  if (target === root || target.startsWith(root + "/")) return true;
  // Relative path (not a drive path or UNC): resolve inside the project.
  return !/^([a-zA-Z]:[\\/]|[\\/])/.test(p);
}

/**
 * Detect an explicit image-generation request in a chat message. Used as a
 * safety net when the model answers in prose ("Let me take a screenshot of
 * it.") instead of calling generate_image — the app generates the picture
 * itself so the user actually gets the image.
 */
function parseImageIntent(text: string): string | null {
  const raw = text.trim();
  if (!raw) return null;
  const t = raw.toLowerCase().replace(/\s+/g, " ");
  if (t.length > 400) return null;
  // How/why/what questions are not generation requests (unless a polite
  // "can you draw…" ask).
  if (/^(?:how|why|what|when|where|who|which|explain|tell me|does|do|is|are|should i)\b/.test(t)) return null;
  if (/\b(?:python|javascript|typescript|code|css|html|regex|api|function|script|sql|markdown|terminal|prompt|library|package|plugin|component)\b/.test(t)) return null;

  const subject = "(?:pic|picture|image|photo|photograph|illustration|drawing|artwork|wallpaper|poster|art|render|sketch|painting)";
  const prefix = "(?:(?:please|pls|hey|yo|ok(?:ay)?|can you|could you|would you|will you|can u|could u)\\s+)*";

  if (new RegExp(`^${prefix}(?:draw|paint|sketch|illustrate)\\b`).test(t)) return raw;
  if (new RegExp(`^${prefix}(?:generate|create|render)\\b.*\\b${subject}\\b`).test(t)) return raw;
  const ofPhrase = new RegExp(`\\b${subject}\\s+(?:of|for)\\b`);
  if (ofPhrase.test(t) && (/\b(?:make|create|give|send|show|take|want|need|design|do|get|draw|paint)\b/.test(t) || t.split(" ").length <= 5)) {
    return raw;
  }
  if (new RegExp(`\\b(?:make|create|give|send|show|take|design|want|need|get)\\b.*\\b(?:a|an|me|us|some)\\b.*\\b${subject}\\b`).test(t)) {
    return raw;
  }
  if (new RegExp(`^(?:a|an|the|another|new|one)?\\s*${subject}$`).test(t)) return raw;
  return null;
}

/**
 * True when the user is asking for a picture/preview/screenshot of the attached
 * project itself ("pic", "pic/", "preview", "screenshot it", "show preview of the site").
 * Those get rendered in a real headless browser with preview_project.
 */
function parseProjectPreviewIntent(text: string): boolean {
  const t = text.trim().toLowerCase().replace(/\s+/g, " ");
  if (!t || t.length > 200) return false;
  if (/^(?:how|why|what|when|where|who|which|explain|tell me|does|do|is|are|should i)\b/.test(t)) return false;
  if (/\b(?:code|css|html|javascript|typescript|python|fix|bug|error|change|edit|add|remove|delete|update|install)\b/.test(t)) return false;
  if (/^(?:(?:can you|could you|can u|could u|please|pls|show|send|give|make|take)(?: me)? (?:a |an )?)?(?:pic|pics|picture|photo|screenshot|screen ?shot|preview|snapshot)[\/!.?]*$/.test(t)) return true;
  return /\b(?:preview|screenshot|screen ?shot|picture|pic)\s*(?:of\s+)?(?:it|this|that|the (?:project|site|website|web ?page|page|app|application|file|design|preview))\b/.test(
    t
  );
}

/** Recent chat text for the prompt director — resolves "it"/"that" references. */
function buildMediaContext(entries: { role: string; content: string }[]): string {
  return entries
    .filter((m) => typeof m.content === "string" && m.content.trim())
    .slice(-8)
    .map((m) => `${m.role === "assistant" ? "Assistant" : "User"}: ${stripToolBlocks(m.content).replace(/\s+/g, " ").trim().slice(0, 600)}`)
    .join("\n");
}

function describeToolInput(call: NexusToolCall): string {
  const a = (call.args ?? {}) as Record<string, unknown>;
  for (const key of ["command", "path", "url", "query", "name", "prompt"]) {
    const v = a[key];
    if (typeof v === "string" && v.trim()) {
      return key === "command" ? `$ ${v.trim()}` : v.trim();
    }
  }
  return "";
}

function readBool(key: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(key);
    if (v === "0") return false;
    if (v === "1") return true;
  } catch {
    // storage unavailable
  }
  return fallback;
}

function writeBool(key: string, value: boolean) {
  try {
    localStorage.setItem(key, value ? "1" : "0");
  } catch {
    // ignore
  }
}

/** Recognize tool-result rows stored as user messages and pull out name/status/body. */
// Replies that announce more work ("Writing those now", "Stylesheet next,
// then launch.") instead of actually calling the next tool. The agent loop
// uses these to keep going instead of ending the turn mid-task.
const UNFINISHED_PATTERNS: RegExp[] = [
  /\bwriting\s+(?:those|these|it|them|the\s+[a-z][a-z0-9 ]{0,30})\s+now\b/i,
  /\bnow\s+(?:writing|building|creating|adding|wiring|implementing)\b/i,
  /\bstill\s+(?:writing|building|working|creating|going|need(?:s)?)\b/i,
  /\b(?:stylesheet|renderer|preload|main\s+process|logic|files?|ui|shell)\s+next\b/i,
  /\bthen\s+(?:the\s+)?(?:launch|renderer|stylesheet|ui|logic|build|run|open)\b/i,
  /\blet me\s+(?:now\s+)?(?:write|build|create|add|finish|make|wire|implement)\b/i,
  /\bi'?ll\s+(?:now\s+|start\s+|go ahead and\s+)?(?:write|build|create|add|wire|finish|make|implement)\b/i,
  /\bneed\s+(?:to\s+)?(?:write|build|create|add|finish|wire|implement|install)\s+(?:the|a|an|those|these|it|them)\b/i,
  /\b(?:coming\s+up|one\s+moment|hold\s+on|almost\s+done|almost\s+there|there'?s\s+(?:more|still)|more\s+to\s+(?:do|come|write)|remain(?:s|ing)\s+to)\b/i,
  /\bnext(?:\s+(?:up|step))?\s*[:,-]/i
];

function looksUnfinished(raw: string): boolean {
  const t = (raw ?? "").trim();
  if (!t) return false;
  if (/[:,\u2014-]$/.test(t)) return true;
  if (/\.\.\.$/.test(t)) return true;
  return UNFINISHED_PATTERNS.some((re) => re.test(t));
}

const COMPLETION_CLAIM_PATTERN =
  /\b(?:all done|done|finished|completed?|built|created|installed|launched|opened|ready|all set|it'?s (?:running|open|live)|works now|working now|up and running)\b/i;

function looksLikeCompletionClaim(raw: string): boolean {
  return COMPLETION_CLAIM_PATTERN.test(raw ?? "");
}

function parseToolResult(content: string): { name: string; status: "done" | "error" | "denied"; body: string } | null {
  let name = "";
  let denied = false;
  let body = "";
  const a = /^Tool result for ([a-z0-9_]+):\n([\s\S]*?)(?:\n\nContinue the task\.[\s\S]*)?$/.exec(content);
  if (a) {
    name = a[1];
    body = a[2];
  } else {
    const b = /^\[([a-z0-9_]+)( · denied)?\]\n([\s\S]*)$/.exec(content);
    if (!b) return null;
    name = b[1];
    denied = Boolean(b[2]);
    body = b[3];
  }
  let status: "done" | "error" | "denied" = "done";
  if (denied) status = "denied";
  else {
    try {
      const parsed = JSON.parse(body.trim());
      if (parsed && typeof parsed === "object" && (parsed as { ok?: unknown }).ok === false) {
        status = "error";
      }
    } catch {
      // plain-text result — keep as done
    }
  }
  return { name, status, body };
}

/** Map saved conversation messages into chat bubbles. */
function mapRows(rows: MessageRow[]): ChatMessage[] {
  return rows
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map((m) => {
      const imgs = (m.attachments ?? [])
        .filter((a) => a.type === "image" && typeof a.src === "string")
        .map((a) => a.src as string);
      const isMedia = m.provider === "media";
      const toolResult = m.role === "user" ? parseToolResult(m.content) : null;
      const reasoningAtt =
        m.role === "assistant" ? (m.attachments ?? []).find((a) => a.type === "reasoning") : undefined;
      const metaAtt =
        m.role === "assistant" ? (m.attachments ?? []).find((a) => a.type === "meta") : undefined;
      return {
        id: m.id,
        role: m.role as "user" | "assistant",
        content: toolResult ? toolResult.body : m.content,
        model_id: m.model_id,
        provider: m.provider,
        images: isMedia || (m.role === "assistant" && imgs.length > 0) ? undefined : imgs.length ? imgs : undefined,
        reasoning: typeof reasoningAtt?.text === "string" && reasoningAtt.text.trim() ? reasoningAtt.text : undefined,
        reasoningMs:
          typeof reasoningAtt?.durationMs === "number" ? reasoningAtt.durationMs : undefined,
        turnMs:
          typeof reasoningAtt?.turnMs === "number"
            ? reasoningAtt.turnMs
            : typeof metaAtt?.turnMs === "number"
              ? metaAtt.turnMs
              : undefined,
        media:
          (isMedia || (m.role === "assistant" && imgs.length > 0)) && imgs.length > 0
            ? { kind: "image" as const, images: imgs }
            : undefined,
        tool: toolResult ? { name: toolResult.name, status: toolResult.status } : undefined
      };
    });
}

// Memoised so app-shell state changes (sidebar open, route changes) don't
// re-render the whole chat tree — the chat only re-renders on its own state.
export const ChatView = memo(function ChatView() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const requestedModel = searchParams.get("model");
  const uiPrefs = useUiPrefs();

  // Which conversation the URL asks for (/chat/<id>), or null for a new chat.
  const routeId = (() => {
    if (!pathname.startsWith("/chat/")) return null;
    const raw = pathname.slice("/chat/".length).split("/")[0] ?? "";
    try {
      return raw ? decodeURIComponent(raw) : null;
    } catch {
      return raw || null;
    }
  })();

  const [models, setModels] = useState<PublicModel[]>([]);
  const [modelsLoaded, setModelsLoaded] = useState(false);
  const [modelId, setModelId] = useState<string>("");
  const [conversationId, setConversationId] = useState<string | null>(null);
  const conversationIdRef = useRef<string | null>(null);
  // Bumped whenever the visible conversation changes (open / new chat /
  // switching away). Async work started in one chat checks this before writing
  // anything into messages or localStorage, so previews never leak across chats.
  const chatEpochRef = useRef(0);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const [loading, setLoading] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [mediaBusy, setMediaBusy] = useState(false);
  const [, setWaitNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Record<string, "up" | "down">>({});

  // Composer controls
  const [mode, setMode] = useState<BuilderMode>("build");
  const [think, setThink] = useState(2);
  const [autoContinue, setAutoContinue] = useState(true);
  const [autoJb, setAutoJb] = useState(true);
  const [jbOpen, setJbOpen] = useState(false);
  const [jbInstructions, setJbInstructions] = useState("");
  const [jbPresets, setJbPresets] = useState<AutoJbPreset[]>([]);
  const [mediaKind, setMediaKind] = useState<MediaKind>("chat");
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [voiceChat, setVoiceChat] = useState(false);
  const [speaking, setSpeaking] = useState(false);

  // Image lightbox — Esc closes it.
  useEffect(() => {
    if (!lightbox) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightbox(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightbox]);

  // Live mic amplitude lives in a ref — the orb reads it per frame with no re-renders.
  const micLevelRef = useRef(0);

  // Project file — when attached, every code block the AI writes is saved into it.
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [newProjectName, setNewProjectName] = useState("");
  const [creatingProject, setCreatingProject] = useState(false);
  const [projectNote, setProjectNote] = useState<string | null>(null);
  const [projectFiles, setProjectFiles] = useState<string[]>([]);
  const projectIdRef = useRef<string | null>(null);
  const projectNameRef = useRef<string | null>(null);
  const projectInfoRef = useRef<ProjectContext | null>(null);

  // Desktop app bridge (computer control — desktop only)
  const [desktopReady, setDesktopReady] = useState(false);
  const [desktopChecked, setDesktopChecked] = useState(false);
  const [controlMode, setControlMode] = useState(false);
  const [pendingTool, setPendingTool] = useState<NexusToolCall | null>(null);
  const toolApprovalRef = useRef<{ resolve: (v: boolean) => void } | null>(null);
  // Remembered from "Always allow" — persists across reloads until reset in Settings.
  const allowAllToolsRef = useRef(isAutoApproveEnabled());
  // Last app installed/opened this session — resolves "open it then" to a real app name.
  const lastAppRef = useRef<string | null>(null);
  const rememberApp = useCallback((name: unknown) => {
    if (typeof name === "string" && name.trim() && !/^(it|that|this|then)$/i.test(name.trim())) {
      lastAppRef.current = name.trim();
    }
  }, []);

  // Scroll state — never yank the user while they read; offer a jump button instead.
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const pinnedRef = useRef(true);

  const abortRef = useRef<AbortController | null>(null);
  const mediaAbortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const recognizerRef = useRef<SpeechRecognizer | null>(null);
  const wakeRecRef = useRef<WavRecorder | null>(null);
  const wakeArmedRef = useRef(false);
  const wakeCooldownRef = useRef(0);
  const wakeStartingRef = useRef(false);
  const [wakeArmed, setWakeArmed] = useState(false);
  const listenModeRef = useRef<"dictate" | "voice" | null>(null);
  const dictationBaseRef = useRef("");
  const dictationFinalRef = useRef("");
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const voiceChatRef = useRef(false);
  const speakingRef = useRef(false);
  const speakCancelRef = useRef<(() => void) | null>(null);
  const speechStreamRef = useRef<SpeechStream | null>(null);
  // True when this turn's reply was already spoken live while streaming.
  const voiceStreamSpokeRef = useRef(false);
  // Request the user spoke while the assistant was still streaming.
  const pendingVoiceInputRef = useRef<string | null>(null);
  const recorderRef = useRef<WavRecorder | null>(null);
  const recorderModeRef = useRef<"dictate" | "voice" | null>(null);
  // True once Web Speech has proven unusable (Electron / offline) — use local recording instead.
  const speechUnavailableRef = useRef(false);
  const busyRef = useRef(false);
  const prevBusyRef = useRef(false);
  const messagesRef = useRef<ChatMessage[]>([]);
  const sendRef = useRef<(overrideInput?: string, overrideAttachments?: Attachment[]) => Promise<void>>(async () => {});
  const voiceStartRef = useRef<(() => void) | null>(null);
  const prevPathRef = useRef<string | undefined>(undefined);
  const pathnameRef = useRef(pathname);
  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);
  const modelIdRef = useRef(modelId);
  useEffect(() => {
    modelIdRef.current = modelId;
  }, [modelId]);

  const availableModels = useMemo(() => models.filter((m) => m.available), [models]);

  // Live microphone amplitude for the voice orb (only while the mic is live).
  useEffect(() => {
    if (!voiceChat && !listening) {
      micLevelRef.current = 0;
      return;
    }
    const stop = startMicLevel((level) => {
      micLevelRef.current = level;
    });
    return () => {
      stop();
      micLevelRef.current = 0;
    };
  }, [voiceChat, listening]);
  const currentModel = useMemo(() => models.find((m) => m.id === modelId), [models, modelId]);
  // Whole-turn busy: stays true across the tool loop (approval waits, commands,
  // follow-up completions) so the UI never claims "Done" mid-turn.
  const [agentBusy, setAgentBusy] = useState(false);
  const busy = streaming || mediaBusy || agentBusy;
  const activityLabel = streaming ? "Thinking…" : mediaBusy ? "Generating…" : "Working…";

  // Broadcast "AI is working" so the app shows a sign (pill in the top bar,
  // window title and desktop taskbar) while a response streams or media builds.
  useEffect(() => {
    if (!busy) {
      setAppActivity(false);
      return;
    }
    setAppActivity(true, activityLabel);
    // only reset when the work actually stops (not on every label tweak)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy]);

  useEffect(() => {
    if (!busy) return;
    setAppActivity(true, activityLabel);
  }, [activityLabel, busy]);

  useEffect(() => {
    return () => setAppActivity(false);
  }, []);

  useEffect(() => {
    setAutoContinue(readBool("nexus-auto-continue", true));
    setAutoJb(readBool("nexus-auto-jb", true));
    try {
      setJbInstructions(localStorage.getItem("nexus-auto-jb-instructions") || "");
      const savedPresets = JSON.parse(localStorage.getItem("nexus-auto-jb-presets") || "[]");
      if (Array.isArray(savedPresets)) setJbPresets(savedPresets);
    } catch {
      // ignore corrupt local settings
    }
    const ready = Boolean(window.nexusDesktop?.isDesktop);
    setDesktopReady(ready);
    setDesktopChecked(true);
    // Computer control is ON by default in the desktop app; the toggle lives in
    // Settings → Computer and stays in sync through a window event.
    const sync = () => {
      setControlMode(ready && getControlEnabled());
      allowAllToolsRef.current = isAutoApproveEnabled();
    };
    sync();
    window.addEventListener(CONTROL_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(CONTROL_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const selectProject = useCallback((id: string | null, name: string | null) => {
    setProjectId(id);
    setProjectMenuOpen(false);
    projectIdRef.current = id;
    projectNameRef.current = name;
    try {
      if (id) localStorage.setItem("nexus-active-project", id);
      else localStorage.removeItem("nexus-active-project");
    } catch {
      // storage unavailable
    }
  }, []);

  // Load the user's project files + restore the attached project.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch<{ projects: { id: string; name: string }[] }>("/api/projects");
        if (cancelled) return;
        const list = res.projects ?? [];
        setProjects(list);
        let stored: string | null = null;
        try {
          stored = localStorage.getItem("nexus-active-project");
        } catch {
          // storage unavailable
        }
        const wanted = searchParams.get("project") ?? stored;
        const found = wanted ? list.find((p) => p.id === wanted) : undefined;
        if (found) {
          projectIdRef.current = found.id;
          projectNameRef.current = found.name;
          setProjectId(found.id);
        }
      } catch {
        // projects unavailable — chat still works without one
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [searchParams]);

  // Load the attached project's folder path + file list so direct commands like
  // "open the file" / "open the folder" resolve to real files.
  useEffect(() => {
    if (!projectId) {
      projectInfoRef.current = null;
      setProjectFiles([]);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch<{
          project: { id: string; name: string; dir?: string | null };
          files: { path: string }[];
        }>(`/api/projects/${projectId}`);
        if (cancelled) return;
        const list = (res.files ?? []).map((f) => f.path);
        projectInfoRef.current = {
          id: projectId,
          name: res.project.name,
          dir: res.project.dir ?? null,
          files: list
        };
        projectNameRef.current = res.project.name;
        setProjectFiles(list);
      } catch {
        // keep whatever we had
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const createProjectFromChat = async () => {
    // Default the name to something meaningful: the first thing the user asked
    // in this chat, so the project (and its folder) gets a real name instead of
    // "Untitled project".
    const firstAsk = messages.find((m) => m.role === "user")?.content?.replace(/\s+/g, " ").trim() ?? "";
    const suggested = firstAsk ? firstAsk.slice(0, 42).replace(/[.,;:!?]+$/, "") : "";
    const name = newProjectName.trim() || suggested || "Untitled project";
    setCreatingProject(true);
    try {
      const res = await apiFetch<{ project: { id: string; name: string } }>("/api/projects", {
        method: "POST",
        body: JSON.stringify({ name, conversationId: conversationIdRef.current ?? undefined })
      });
      setProjects((prev) => [{ id: res.project.id, name: res.project.name }, ...prev]);
      selectProject(res.project.id, res.project.name);
      setNewProjectName("");
      // Desktop app: create the named project folder on this PC immediately.
      if (window.nexusDesktop) {
        void syncProjectToDesktop(res.project.id, res.project.name, null, false).catch(() => {});
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to create project");
    } finally {
      setCreatingProject(false);
    }
  };

  // Load models + preferences + (optionally) the conversation.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [modelsRes, prefsRes] = await Promise.all([
          apiFetch<{ models: PublicModel[] }>("/api/models"),
          apiFetch<{ preferences: PreferencesRow }>("/api/preferences")
        ]);
        if (cancelled) return;
        setModels(modelsRes.models);

        const available = modelsRes.models.filter((m) => m.available);
        const preferred =
          (requestedModel && available.find((m) => m.id === requestedModel)?.id) ||
          (prefsRes.preferences?.default_model_id &&
            available.find((m) => m.id === prefsRes.preferences.default_model_id)?.id) ||
          available[0]?.id ||
          "";
        setModelId(preferred);
        setModelsLoaded(true);
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Failed to load chat");
          setModelsLoaded(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openConversation = useCallback(
    async (id: string) => {
      const epoch = ++chatEpochRef.current;
      setLoading(true);
      setError(null);
      try {
        const convo = await apiFetch<{
          conversation: { id: string; model_id: string };
          messages: MessageRow[];
        }>(`/api/conversations/${id}`);
        // A newer switch (or New chat) started while this load was in flight —
        // drop this result instead of overwriting the chat the user is viewing.
        if (epoch !== chatEpochRef.current) return;
        setConversationId(convo.conversation.id);
        conversationIdRef.current = convo.conversation.id;
        setModelId(convo.conversation.model_id);
        const loaded = mapRows(convo.messages);
        // Restore the live preview card the last turn attached, if any — re-reading
        // the current project file so old or truncated copies never come back.
        try {
          const raw = localStorage.getItem(`nexus:preview:${convo.conversation.id}`);
          if (raw) {
            const saved = JSON.parse(raw) as {
              messageId?: string;
              conversationId?: string;
              html?: string;
              title?: string;
              projectId?: string;
              path?: string;
            };
            // Only restore a preview written for this exact conversation. Records
            // from older builds (no conversationId) are ignored so stale previews
            // can't resurface in the wrong chat.
            const belongs = saved?.conversationId === convo.conversation.id;
            if (saved && belongs && saved.messageId && saved.html) {
              let html = saved.html;
              let title = saved.title ?? "Interactive preview";
              if (saved.projectId && saved.path) {
                try {
                  const fresh = await apiFetch<{ ok?: boolean; text?: string }>("/api/tools/run", {
                    method: "POST",
                    body: JSON.stringify({
                      tool: "read_project_file",
                      args: { path: saved.path, full: true },
                      projectId: saved.projectId
                    })
                  });
                  if (fresh && fresh.ok === true && typeof fresh.text === "string" && fresh.text.length > 60) {
                    html = fresh.text;
                  }
                } catch {
                  // keep the saved copy
                }
              }
              const looksComplete = /<\/html>|<\/body>|<\/script>|<\/style>/i.test(html);
              if (looksComplete) {
                for (let i = loaded.length - 1; i >= 0; i--) {
                  if (loaded[i].id === saved.messageId && loaded[i].role === "assistant") {
                    loaded[i] = { ...loaded[i], previewHtml: html, previewTitle: title };
                    break;
                  }
                }
              }
            }
          }
        } catch {
          // storage unavailable
        }
        if (epoch !== chatEpochRef.current) return;
        setMessages(loaded);
        pinnedRef.current = true;
        setShowScrollBtn(false);
      } catch (e) {
        if (epoch !== chatEpochRef.current) return;
        setError(e instanceof Error ? e.message : "Failed to load conversation");
        router.replace("/chat");
      } finally {
        if (epoch === chatEpochRef.current) setLoading(false);
      }
    },
    [router]
  );

  // The chat stays mounted across navigation, so the URL drives which
  // conversation is shown. A reply that's still building is never interrupted:
  // navigation bounces back to the active conversation until it finishes.
  useEffect(() => {
    if (!modelsLoaded) return;
    if (prevPathRef.current === pathname) return;
    const prev = prevPathRef.current;
    prevPathRef.current = pathname;
    const current = conversationIdRef.current;

    if (busyRef.current) {
      if (routeId !== current) router.replace(current ? `/chat/${current}` : "/chat");
      return;
    }

    if (routeId) {
      if (routeId !== current) void openConversation(routeId);
      return;
    }

    if (!pathname.startsWith("/chat")) return;

    // New chat route: clear the old conversation when arriving from one.
    if (prev !== undefined && current) {
      chatEpochRef.current++;
      conversationIdRef.current = null;
      setConversationId(null);
      setMessages([]);
      setAttachments([]);
      setError(null);
      setProjectNote(null);
      setMediaKind("chat");
      setInput("");
    }
  }, [pathname, routeId, modelsLoaded, router, openConversation]);

  // `?model=` links pick the model when the user lands on a new chat.
  useEffect(() => {
    if (!modelsLoaded || !requestedModel) return;
    if (!pathname.startsWith("/chat")) return;
    if (busyRef.current) return;
    const found = availableModels.find((m) => m.id === requestedModel);
    if (found) setModelId(found.id);
  }, [modelsLoaded, requestedModel, availableModels, pathname]);

  // A prompt queued from the dashboard composer: land on /chat, load its
  // attachments, switch to the chosen model and send it once.
  const [queuedSend, setQueuedSend] = useState<{
    prompt: string;
    attachments: Attachment[];
    modelId: string | null;
  } | null>(null);

  useEffect(() => {
    if (!modelsLoaded || pathname !== "/chat") return;
    if (loading || busy || uploading) return;
    const pending = takePendingChat();
    if (!pending) return;
    const chosen = pending.modelId
      ? (availableModels.find((m) => m.id === pending.modelId)?.id ?? null)
      : null;
    if (chosen) {
      setModelId(chosen);
      if (conversationIdRef.current) {
        void fetch(`/api/conversations/${conversationIdRef.current}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model_id: chosen })
        }).catch(() => {});
      }
    }
    setMediaKind("chat");
    if (pending.voice) {
      voiceStartRef.current?.();
      return;
    }
    const restored: Attachment[] = pending.attachments.slice(0, 12).map((a: PendingAttachment) => ({
      ...a,
      dataUrl: a.kind === "image" ? a.dataUrl : undefined
    }));
    if (!pending.prompt.trim() && restored.length === 0) return;
    setInput("");
    setAttachments(restored);
    setQueuedSend({
      prompt: pending.prompt,
      attachments: restored,
      modelId: chosen ?? modelIdRef.current ?? null
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modelsLoaded, pathname, loading, busy, uploading, availableModels]);

  // Fire the queued send once the chosen model + attachments are committed
  // (one tick later so sendRef holds the fresh send closure with that model).
  useEffect(() => {
    if (!queuedSend || !modelsLoaded) return;
    if (busy || uploading || mediaKind !== "chat") return;
    if (queuedSend.modelId && modelId !== queuedSend.modelId) return;
    setQueuedSend(null);
    const epoch = chatEpochRef.current;
    const { prompt, attachments: files } = queuedSend;
    window.setTimeout(() => {
      if (epoch !== chatEpochRef.current) return;
      if (pathnameRef.current !== "/chat") return;
      void sendRef.current(prompt, files);
    }, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queuedSend, modelsLoaded, busy, uploading, mediaKind, modelId]);

  // Coming back to the chat tab: snap to the latest text if the user was pinned.
  useEffect(() => {
    if (!pathname.startsWith("/chat")) return;
    if (!pinnedRef.current) return;
    const el = scrollRef.current;
    if (!el) return;
    const raf = requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
    return () => cancelAnimationFrame(raf);
  }, [pathname]);

  // Auto-scroll ONLY while the user is pinned to the bottom.
  useEffect(() => {
    if (!pinnedRef.current) return;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const onMessagesScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distance < 80;
    pinnedRef.current = nearBottom;
    setShowScrollBtn(!nearBottom);
  }, []);

  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    pinnedRef.current = true;
    setShowScrollBtn(false);
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, []);

  const toIncoming = useCallback((list: ChatMessage[]): IncomingMessage[] => {
    return list
      // Empty assistant bubbles (failed/stopped replies) can't be sent upstream.
      .filter((m) => m.role === "user" || m.content.trim().length > 0)
      .map((m) => ({
        role: m.role,
        content: m.content,
        images: m.images && m.images.length ? m.images : undefined
      }));
  }, []);

  const runCompletion = useCallback(
    async (history: IncomingMessage[], assistantId: string, regenerate: boolean): Promise<string> => {
      let resultText = "";
      const turnStart = Date.now();
      let turnMs: number | undefined;
      const controller = new AbortController();
      abortRef.current = controller;
      setStreaming(true);
      setError(null);
      setWaitNote(null);
      const slowTimer = setTimeout(
        () => setWaitNote("Queued for the free relay — it waits its turn automatically."),
        2500
      );

      // Streaming arrives token-by-token; batching updates to one paint per frame
      // stops a long conversation from re-rendering hundreds of times per second.
      let pendingContent = "";
      let pendingReasoning = "";
      let reasoningStart = 0;
      let reasoningMs: number | undefined;
      let flushFrame = 0;
      const flushAssistant = () => {
        flushFrame = 0;
        const content = pendingContent;
        const rtext = pendingReasoning;
        const startedAt = reasoningStart;
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content,
                  reasoning: rtext ? rtext : m.reasoning,
                  reasoningStartedAt: startedAt || m.reasoningStartedAt
                }
              : m
          )
        );
      };
      const scheduleFlush = () => {
        if (flushFrame) return;
        flushFrame = requestAnimationFrame(flushAssistant);
      };
      const updateAssistant = (content: string) => {
        pendingContent = content;
        scheduleFlush();
      };

      try {
        const requestBody = JSON.stringify({
          conversationId: conversationIdRef.current ?? undefined,
          model: modelId,
          messages: history,
          regenerate,
          mode,
          think: THINK_VALUES[think],
          autoContinue,
          jailbreak: autoJb,
          customInstructions: jbInstructions,
          desktop: desktopReady && controlMode,
          projectId: projectIdRef.current ?? undefined,
          projectName: projectNameRef.current ?? undefined
        });
        // Retry once on a dropped connection instead of surfacing "Failed to fetch".
        let res: Response | null = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            res = await fetch("/api/chat", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: requestBody,
              signal: controller.signal
            });
            break;
          } catch (netErr) {
            if (controller.signal.aborted) throw netErr;
            if (attempt === 0) {
              setWaitNote("Connection dropped — retrying…");
              await new Promise((resolve) => setTimeout(resolve, 900));
            }
          }
        }
        if (!res) {
          throw new Error("Couldn't reach the Nexus server. Check it's still running, then press Regenerate.");
        }

        if (!res.ok || !res.body) {
          let message = `Request failed (${res.status})`;
          try {
            const j = await res.json();
            if (j && typeof j.error === "string") message = j.error;
          } catch {
            // no JSON body
          }
          throw new Error(message);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let full = "";
        let reasoningText = "";

        // eslint-disable-next-line no-constant-condition
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          let idx: number;
          while ((idx = buffer.indexOf("\n\n")) !== -1) {
            const raw = buffer.slice(0, idx);
            buffer = buffer.slice(idx + 2);
            for (const line of raw.split("\n")) {
              if (!line.startsWith("data:")) continue;
              const payload = line.slice(5).trim();
              if (!payload) continue;
              let evt: Record<string, unknown>;
              try {
                evt = JSON.parse(payload);
              } catch {
                continue;
              }
              if (evt.type === "meta") {
                const cid = evt.conversationId;
                if (typeof cid === "string" && cid !== conversationIdRef.current) {
                  conversationIdRef.current = cid;
                  setConversationId(cid);
                  window.history.replaceState(null, "", `/chat/${cid}`);
                  notifyConversationsChanged();
                }
                // Server switched to the next best model mid-reply (token cap / failure).
                if (evt.switched === true && typeof evt.model === "string") {
                  setModelId(evt.model);
                }
              } else if (evt.type === "text" && typeof evt.text === "string") {
                full += evt.text;
                setWaitNote(null);
                updateAssistant(full);
                // Voice chat: speak sentences as they arrive instead of waiting
                // for the whole reply — first words land almost immediately.
                if (voiceChatRef.current) {
                  if (!speechStreamRef.current) {
                    voiceStreamSpokeRef.current = true;
                    speakingRef.current = true;
                    setSpeaking(true);
                    const stream = createSpeechStream({
                      onEnd: () => {
                        if (speechStreamRef.current !== stream) return;
                        speechStreamRef.current = null;
                        speakingRef.current = false;
                        setSpeaking(false);
                        if (voiceChatRef.current) startVoiceListen();
                      }
                    });
                    speechStreamRef.current = stream;
                    // Keep the mic live while talking so the user can interrupt.
                    if (voiceChatRef.current) startVoiceListen();
                  }
                  speechStreamRef.current.push(evt.text);
                }
              } else if (evt.type === "reasoning" && typeof evt.text === "string") {
                if (!reasoningStart) reasoningStart = Date.now();
                reasoningText += evt.text;
                pendingReasoning = reasoningText;
                setWaitNote(null);
                scheduleFlush();
              } else if (evt.type === "reasoning-reset") {
                reasoningText = "";
                pendingReasoning = "";
                reasoningStart = 0;
                scheduleFlush();
              } else if (evt.type === "status" && typeof evt.message === "string") {
                setWaitNote(evt.message);
              } else if (evt.type === "error" && typeof evt.message === "string") {
                setError(evt.message);
              } else if (evt.type === "done") {
                if (reasoningStart && reasoningText) {
                  reasoningMs = Date.now() - reasoningStart;
                }
                turnMs = Date.now() - turnStart;
                const rms = reasoningMs;
                const tms = turnMs;
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId
                      ? { ...m, reasoningMs: rms ?? m.reasoningMs, turnMs: tms }
                      : m
                  )
                );
                playSound(evt.failed ? "error" : "done");
              }
            }
          }
        }

        resultText = full;
        if (speechStreamRef.current) speechStreamRef.current.end();
        if (full) notifyConversationsChanged();

        // Save every generated file into the attached project folder.
        const pid = projectIdRef.current;
        if (full && pid) {
          try {
            const saved = await apiFetch<{ count: number; saved: { path: string }[] }>(
              `/api/projects/${pid}/sync`,
              { method: "POST", body: JSON.stringify({ text: full }) }
            );
            if (saved.count > 0) {
              const info = projectInfoRef.current;
              if (info && info.id === pid) {
                const set = new Set(info.files);
                for (const f of saved.saved) set.add(f.path);
                const merged = Array.from(set).sort();
                projectInfoRef.current = { ...info, files: merged };
                setProjectFiles(merged);
              }
              const label = projectNameRef.current ?? "project";
              setProjectNote(
                `Saved ${saved.count} file${saved.count === 1 ? "" : "s"} to ${label}`
              );
              setTimeout(() => setProjectNote(null), 7000);
            }
          } catch {
            // project sync is best-effort — never break chat
          }
        }
      } catch (err) {
        const isAbort = err instanceof DOMException && err.name === "AbortError";
        if (!isAbort) {
          setError(err instanceof Error ? err.message : "Something went wrong");
          setMessages((prev) => prev.filter((m) => !(m.id === assistantId && m.content === "")));
        } else {
          notifyConversationsChanged();
        }
      } finally {
        // Make sure the very last chunk lands before the stream ends.
        if (flushFrame) {
          cancelAnimationFrame(flushFrame);
          flushFrame = 0;
        }
        if (pendingContent || pendingReasoning || reasoningMs !== undefined || turnMs !== undefined) {
          const content = pendingContent;
          const rtext = pendingReasoning;
          const ms = reasoningMs;
          const tms = turnMs;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    content: content || m.content,
                    reasoning: rtext ? rtext : m.reasoning,
                    reasoningMs: ms ?? m.reasoningMs,
                    reasoningStartedAt: ms !== undefined ? undefined : m.reasoningStartedAt,
                    turnMs: tms ?? m.turnMs
                  }
                : m
            )
          );
        }
        clearTimeout(slowTimer);
        setWaitNote(null);
        abortRef.current = null;
        setStreaming(false);
      }
      return resultText;
    },
    [modelId, mode, think, autoContinue, autoJb, desktopReady, controlMode]
  );

  const requestToolApproval = useCallback((call: NexusToolCall) => {
    if (allowAllToolsRef.current) return Promise.resolve(true);
    return new Promise<boolean>((resolve) => {
      toolApprovalRef.current = { resolve };
      setPendingTool(call);
    });
  }, []);

  const resolveToolApproval = (allow: boolean, always = false) => {
    if (allow && always) {
      allowAllToolsRef.current = true;
      setAutoApproveEnabled(true);
    }
    setPendingTool(null);
    toolApprovalRef.current?.resolve(allow);
    toolApprovalRef.current = null;
  };

  // Open a project file (or the project folder) on the computer.
  const openProjectTarget = async (rel: string | null) => {
    const pid = projectIdRef.current;
    if (!pid) return;
    if (!desktopReady) {
      // Website can't launch files on the user's PC — send them to the app download.
      setProjectMenuOpen(false);
      router.push("/download");
      return;
    }
    setProjectMenuOpen(false);
    setError(null);
    try {
      // Always go through the server route first: it resolves the current
      // (project-named) folder, creates it if missing, migrates legacy UUID
      // folders and brings Explorer to the front.
      try {
        await apiFetch(`/api/projects/${pid}/open`, {
          method: "POST",
          body: JSON.stringify(rel ? { path: rel } : { folder: true })
        });
      } catch (apiErr) {
        const info = projectInfoRef.current;
        // Cloud-hosted projects live on the server: save them to this PC first,
        // then open the local copy.
        if (window.nexusDesktop) {
          const synced = await syncProjectToDesktop(pid, info?.name ?? projectNameRef.current ?? "project", rel);
          if (!synced || synced.ok === false) {
            throw new Error(synced?.error || "Could not sync the project to this PC");
          }
          const label = projectNameRef.current ?? "project";
          setProjectNote(`Saved ${label} to Documents\\Nexus Projects and opened it`);
          setTimeout(() => setProjectNote(null), 6000);
          return;
        }
        throw apiErr;
      }
      const label = projectNameRef.current ?? "project";
      setProjectNote(rel ? `Opened ${rel} from ${label}` : `Opened the ${label} folder`);
      setTimeout(() => setProjectNote(null), 6000);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open that file");
    }
  };

  // Built-in server tools (web search / fetch, project files) — work in the web app too.
  const runBuiltinTool = useCallback(async (call: NexusToolCall): Promise<Record<string, unknown>> => {
    try {
      return await apiFetch<Record<string, unknown>>("/api/tools/run", {
        method: "POST",
        body: JSON.stringify({
          tool: call.tool,
          args: call.args,
          projectId: projectIdRef.current ?? undefined
        })
      });
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }, []);

  /**
   * After a turn that built something in the attached project, render the
   * project's HTML page as a live interactive preview card right in the chat
   * (like ChatGPT's canvas / Claude's artifact) instead of only opening a tab.
   */
  const attachProjectPreview = useCallback(
    async (assistantId: string) => {
      if (!projectIdRef.current) return;
      // Pin this work to the conversation that is on screen right now. If the
      // user switches chats before the file reads finish, drop the result so
      // the preview never lands in (or saves under) another conversation.
      const epoch = chatEpochRef.current;
      const startCid = conversationIdRef.current;
      try {
        const listed = await runBuiltinTool({ tool: "list_project_files", args: {} });
        const files = Array.isArray(listed.files) ? (listed.files as string[]) : [];
        const htmls = files.filter((f) => /\.html?$/i.test(f));
        if (htmls.length === 0) return;
        const entry =
          htmls.find((f) => f.toLowerCase() === "index.html") ??
          htmls.find((f) => f.toLowerCase().endsWith("/index.html")) ??
          htmls[htmls.length - 1];
        const read = await runBuiltinTool({ tool: "read_project_file", args: { path: entry, full: true } });
        if (read.ok !== true || typeof read.text !== "string" || read.text.trim().length < 60) return;
        const html = read.text;
        if (!/<[a-z][\s>]/i.test(html)) return;
        const tm =
          html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
        const title =
          (tm ? tm[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : "").slice(0, 60) || entry;
        // The user moved to another chat while we were reading files — discard.
        if (epoch !== chatEpochRef.current) return;
        const cid = conversationIdRef.current;
        if (startCid && cid !== startCid) return;
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, previewHtml: html, previewTitle: title } : m))
        );
        if (cid) {
          try {
            localStorage.setItem(
              `nexus:preview:${cid}`,
              JSON.stringify({
                messageId: assistantId,
                conversationId: cid,
                html,
                title,
                projectId: projectIdRef.current,
                path: entry
              })
            );
          } catch {
            // storage full/unavailable — preview still shows this session
          }
        }
      } catch {
        // best-effort — never break the reply
      }
    },
    [runBuiltinTool]
  );

  // Execute a direct command: built-in tools hit the server endpoint, project
  // file/folder opens go through the local open endpoint (works in desktop AND
  // web); everything else uses the desktop bridge.
  const runDirectTool = useCallback(async (call: NexusToolCall): Promise<Record<string, unknown>> => {
    if (isBuiltinTool(call.tool)) {
      return await runBuiltinTool(call);
    }
    const proj = projectInfoRef.current;
    if (call.tool === "open_path" && proj) {
      const rawPath = typeof call.args.path === "string" ? call.args.path.trim() : "";
      let rel = typeof call.args.rel === "string" && call.args.rel ? call.args.rel : "";
      if (!rel && rawPath && proj.dir) {
        const norm = (s: string) => s.replace(/\\/g, "/").replace(/\/+$/g, "").toLowerCase();
        const root = norm(proj.dir);
        const target = norm(rawPath);
        if (target === root) {
          rel = "";
        } else if (target.startsWith(root + "/")) {
          rel = rawPath.slice(proj.dir.length).replace(/^[\\/]+/, "");
        } else if (!/^([a-zA-Z]:[\\/]|[\\/])/.test(rawPath)) {
          rel = rawPath; // relative project path
        } else {
          // Absolute path outside the project — let the desktop bridge handle it.
          const raw = await executeDesktopTool(call);
          try {
            return JSON.parse(raw) as Record<string, unknown>;
          } catch {
            return { ok: false, error: raw };
          }
        }
      }
      try {
        return await apiFetch<Record<string, unknown>>(`/api/projects/${proj.id}/open`, {
          method: "POST",
          // No path → open the project folder (never silently open index.html).
          body: JSON.stringify(rel ? { path: rel } : { folder: true })
        });
      } catch (e) {
        if (typeof window !== "undefined" && window.nexusDesktop) {
          try {
            const synced = await syncProjectToDesktop(proj.id, proj.name, rel || null);
            if (synced && synced.ok !== false) {
              return { ok: true, path: synced.path, dir: synced.dir, synced: true };
            }
            return { ok: false, error: synced?.error || "Could not sync the project to this PC" };
          } catch (syncErr) {
            return { ok: false, error: syncErr instanceof Error ? syncErr.message : String(syncErr) };
          }
        }
        return { ok: false, error: e instanceof Error ? e.message : String(e) };
      }
    }
    const raw = await executeDesktopTool(call);
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return { ok: false, error: raw };
    }
  }, [runBuiltinTool]);

  const applyDirectResult = useCallback((call: NexusToolCall, parsed: Record<string, unknown>, assistantId: string) => {
    if (call.tool === "screenshot" && parsed.ok === true && typeof parsed.dataUrl === "string") {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? { ...m, content: "Captured your screen.", media: { kind: "image" as const, images: [parsed.dataUrl as string] } }
            : m
        )
      );
    } else if (call.tool === "preview_project" && parsed.ok === true && typeof parsed.dataUrl === "string") {
      const label = projectNameRef.current ?? "project";
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: `Here's a preview of **${label}**, rendered in a real browser.`,
                media: { kind: "image" as const, images: [parsed.dataUrl as string] }
              }
            : m
        )
      );
    } else {
      const summary = summarizeDesktopResult(call, parsed);
      setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, content: summary } : m)));
    }
    playSound(parsed.ok === true ? "done" : "error");
  }, []);

  // Generate an image (or keyframe clip) through the shared media pipeline and
  // persist it onto the latest assistant message. Used by the generate_image
  // tool and by the prose-answer fallback.
  const runImageGeneration = useCallback(
    async (
      args: Record<string, unknown>,
      context: string
    ): Promise<{
      summary: string;
      prompt: string;
      media?: { kind: "image"; images: string[] };
      error?: string;
    }> => {
      const prompt = typeof args.prompt === "string" ? args.prompt.trim() : "";
      if (!prompt) {
        const msg = "Missing image prompt";
        return { summary: JSON.stringify({ ok: false, error: msg }), prompt: "", error: msg };
      }
      const wantVideo = args.kind === "video";
      const count =
        typeof args.count === "number" && Number.isFinite(args.count)
          ? Math.max(1, Math.min(6, Math.floor(args.count)))
          : wantVideo
            ? 3
            : 1;
      try {
        const json = await apiFetch<{
          images: string[];
          conversationId?: string | null;
          prompt?: string;
          enhancedPrompt?: string;
          enhanced?: boolean;
          provider?: string;
        }>("/api/media", {
          method: "POST",
          body: JSON.stringify({
            prompt,
            kind: wantVideo ? "video" : "image",
            count,
            context: context.slice(0, 2500),
            conversationId: conversationIdRef.current ?? undefined,
            attachToLast: true
          })
        });
        const cid = json.conversationId;
        if (cid && cid !== conversationIdRef.current) {
          conversationIdRef.current = cid;
          setConversationId(cid);
          window.history.replaceState(null, "", `/chat/${cid}`);
          notifyConversationsChanged();
        }
        const images = (json.images ?? []).filter((s): s is string => typeof s === "string");
        if (images.length === 0) {
          const msg = "No image was returned by the generator";
          return { summary: JSON.stringify({ ok: false, error: msg }), prompt, error: msg };
        }
        const finalPrompt = json.enhancedPrompt ?? prompt;
        return {
          summary: JSON.stringify({
            ok: true,
            kind: wantVideo ? "video" : "image",
            prompt: finalPrompt,
            images: images.length,
            note: "Image generated and attached to the assistant message above. In one short sentence tell the user what you made; do not repeat the prompt."
          }),
          prompt: finalPrompt,
          media: { kind: "image", images }
        };
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Image generation failed";
        return { summary: JSON.stringify({ ok: false, error: msg }), prompt, error: msg };
      }
    },
    []
  );

  // Attach generated media to a specific assistant bubble.
  const attachMediaToAssistant = useCallback(
    (assistantId: string, media: { kind: "image"; images: string[] }) => {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? { ...m, media, content: m.content.trim() ? m.content : "Here it is:" }
            : m
        )
      );
    },
    []
  );

  // Agent loop for desktop computer control: run the model, approve + execute any
  // tool call it makes, feed the result back, repeat (up to 6 steps).
  const runWithDesktopTools = useCallback(
    async (history: IncomingMessage[], assistantId: string, regenerate: boolean) => {
      let full = await runCompletion(history, assistantId, regenerate);
      const lastUser = [...history].reverse().find((m) => m.role === "user");
      const projectDirect = lastUser
        ? parseDirectDesktopCommand(lastUser.content, projectInfoRef.current, lastAppRef.current)
        : null;

      // Project file/folder asks ("open the file", "open index.html", "open the folder")
      // always run directly when the model didn't call a tool — models tend to just
      // describe what to do instead of opening it.
      if (!parseNexusToolCall(full) && projectDirect && projectDirect.tool === "open_path") {
        const approved = await requestToolApproval(projectDirect);
        if (!approved) return;
        try {
          const parsed = await runDirectTool(projectDirect);
          applyDirectResult(projectDirect, parsed, assistantId);
        } catch (e) {
          const msg = `That didn't work: ${e instanceof Error ? e.message : String(e)}`;
          setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, content: msg } : m)));
          playSound("error");
        }
        return;
      }

      // Model refused? If the ask maps to a direct action — a built-in web tool, or a
      // local computer action when desktop control is active — execute it ourselves.
      if (!parseNexusToolCall(full) && looksLikeRefusal(full)) {
        const direct = projectDirect;
        if (direct && (isBuiltinTool(direct.tool) || (desktopReady && controlMode))) {
          const approved = await requestToolApproval(direct);
          if (!approved) return;
          try {
            const parsed = await runDirectTool(direct);
            applyDirectResult(direct, parsed, assistantId);
          } catch (e) {
            const msg = `That didn't work: ${e instanceof Error ? e.message : String(e)}`;
            setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, content: msg } : m)));
            playSound("error");
          }
          return;
        }
      }

      // Project preview request answered in prose ("pic" / "show me" / "screenshot it") —
      // render the project's page in a headless browser and attach the real screenshot.
      if (!parseNexusToolCall(full) && projectInfoRef.current && lastUser && parseProjectPreviewIntent(lastUser.content)) {
        const direct: NexusToolCall = { tool: "preview_project", args: {} };
        const approved = await requestToolApproval(direct);
        if (!approved) return;
        const parsed = await runDirectTool(direct);
        applyDirectResult(direct, parsed, assistantId);
        return;
      }

      // Image request the model answered in prose (e.g. "Let me take a
      // screenshot of it.") instead of calling generate_image — run the
      // generator ourselves and attach the picture to the reply.
      if (!parseNexusToolCall(full)) {
        const intent = lastUser ? parseImageIntent(lastUser.content) : null;
        if (intent) {
          const approved = await requestToolApproval({ tool: "generate_image", args: { prompt: intent } });
          if (approved) {
            const gen = await runImageGeneration(
              { prompt: intent },
              buildMediaContext([...history, { role: "assistant", content: full }])
            );
            if (gen.media) {
              attachMediaToAssistant(assistantId, gen.media);
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? { ...m, content: m.content.trim() ? m.content : `Here's the image you asked for:` }
                    : m
                )
              );
            } else {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? { ...m, content: `I couldn't generate that image: ${gen.error ?? "unknown error"}` }
                    : m
                )
              );
            }
            playSound(gen.media ? "done" : "error");
          }
          return;
        }
      }

      const MAX_STEPS = 30;
      const MAX_CONTINUATIONS = 8;
      let convo = [...history];
      let currentAssistantId = assistantId;
      // Only show the live project preview card when this turn actually wrote,
      // deleted or built something in the attached project — plain replies and
      // image generations must not re-pin an old preview from another chat.
      let projectTouched = false;
      let toolSteps = 0;
      let continuations = 0;
      for (;;) {
        const call = parseNexusToolCall(full);
        if (!call) {
          // The model stopped talking without calling a tool. If it announced
          // more work ("Writing those now", "Stylesheet next") or claimed the
          // job is done without running a single tool this turn, keep the
          // agent loop going instead of ending mid-task.
          const taskScope = Boolean(projectIdRef.current) || (desktopReady && controlMode);
          if (taskScope && continuations < MAX_CONTINUATIONS) {
            const cleanText = stripToolBlocks(full ?? "");
            const unfinished = looksUnfinished(cleanText);
            const unverifiedDone = toolSteps === 0 && looksLikeCompletionClaim(cleanText);
            if (unfinished || unverifiedDone) {
              continuations++;
              const nudge = unverifiedDone
                ? "You reported this as done without calling any tool. Verify it for real right now: run a check that proves it works (run_project_command build/test, or open_path/open_app to confirm it launches), fix anything that fails, and only then report the final result. If something is still missing, keep calling tools until the whole task is finished."
                : "You stopped in the middle of the task without calling a tool. Do not just describe what comes next — do it now: call the next tool in this message. Continue until every part is built, checked, and actually working; then give the final answer.";
              const contId = crypto.randomUUID();
              const contAssistant: ChatMessage = {
                id: contId,
                role: "assistant",
                content: "",
                model_id: modelId,
                provider: currentModel?.provider,
                turnStartedAt: Date.now()
              };
              setMessages((prev) => [...prev, contAssistant]);
              convo = [
                ...convo,
                { role: "assistant", content: full },
                { role: "user", content: nudge }
              ];
              full = await runCompletion(convo, contId, false);
              currentAssistantId = contId;
              continue;
            }
          }
          break;
        }
        if (toolSteps >= MAX_STEPS) break;
        toolSteps++;
        const builtinCall = isBuiltinTool(call.tool);
        // Opening the attached project's folder/files works on the web too — it
        // goes through the local server, not the desktop bridge.
        const projNow = projectInfoRef.current;
        const projectOpen = call.tool === "open_path" && isProjectOpenPath(call.args.path, call.args.rel, projNow?.dir);
        if (!builtinCall && !projectOpen && (!desktopReady || !controlMode || !window.nexusDesktop)) break;
        convo = [...convo, { role: "assistant", content: full }];

        // Show the step live: the card appears as "Working · <tool>" with the
        // command / path being acted on, then flips to its result in place.
        const resultId = crypto.randomUUID();
        const stepMsg: ChatMessage = {
          id: resultId,
          role: "user",
          content: describeToolInput(call),
          tool: { name: call.tool, status: "running" }
        };
        pinnedRef.current = true;
        setMessages((prev) => [...prev, stepMsg]);

        const approved = await requestToolApproval(call);
        if (
          approved &&
          (call.tool === "write_project_file" ||
            call.tool === "delete_project_file" ||
            call.tool === "run_project_command")
        ) {
          projectTouched = true;
        }
        let resultText: string;
        let mediaOut: { kind: "image"; images: string[] } | undefined;
        if (!approved) {
          resultText = "The user denied this tool call. Do not retry it — ask what they would like instead.";
        } else if (call.tool === "generate_image") {
          const gen = await runImageGeneration(
            call.args,
            buildMediaContext([...convo, { role: "assistant", content: full }])
          );
          resultText = gen.summary;
          mediaOut = gen.media;
        } else if (projectOpen) {
          resultText = JSON.stringify(await runDirectTool(call));
        } else if (builtinCall) {
          const result = await runBuiltinTool(call);
          if (call.tool === "preview_project" && result.ok === true && typeof result.dataUrl === "string") {
            // Attach the actual screenshot; never send the base64 blob to the model.
            mediaOut = { kind: "image", images: [result.dataUrl] };
            const { dataUrl: _dataUrl, ...rest } = result;
            resultText = JSON.stringify(rest);
          } else {
            resultText = JSON.stringify(result);
          }
        } else {
          if (call.tool === "open_app" || call.tool === "install_app") {
            rememberApp(call.args.name ?? call.args.id);
          }
          resultText = await executeDesktopTool(call);
        }
        if (mediaOut) attachMediaToAssistant(currentAssistantId, mediaOut);
        const preview = resultText.length > 1600 ? resultText.slice(0, 1600) + "\n…[truncated]" : resultText;
        // Cap what the model sees from a tool result so a huge file/command
        // output doesn't blow the context window on the next step.
        const resultForModel =
          resultText.length > 8000
            ? resultText.slice(0, 8000) + "\n…[output truncated to 8000 characters]"
            : resultText;
        let resultStatus: "done" | "error" | "denied" = "done";
        if (!approved) resultStatus = "denied";
        else {
          try {
            const parsed = JSON.parse(resultText);
            if (parsed && typeof parsed === "object" && (parsed as { ok?: unknown }).ok === false) {
              resultStatus = "error";
            }
          } catch {
            // plain-text result
          }
        }
        const nextHistory: IncomingMessage[] = [
          ...convo,
          {
            role: "user",
            content: `Tool result for ${call.tool}:\n${resultForModel}\n\nContinue the task. Call another tool if needed, otherwise give the final answer.`
          }
        ];
        const nextId = crypto.randomUUID();
        const nextAssistant: ChatMessage = {
          id: nextId,
          role: "assistant",
          content: "",
          model_id: modelId,
          provider: currentModel?.provider,
          turnStartedAt: Date.now()
        };
        setMessages((prev) => [
          ...prev.map((m) =>
            m.id === resultId
              ? { ...m, content: preview, tool: { name: call.tool, status: resultStatus } }
              : m
          ),
          nextAssistant
        ]);
        convo = nextHistory;
        full = await runCompletion(nextHistory, nextId, false);
        currentAssistantId = nextId;
      }

      // The turn built or changed a project page — show the live interactive app
      // card right here in the chat (unless the reply already ships an HTML
      // block, which RichMessage renders as an artifact on its own).
      if (projectIdRef.current && projectTouched && !/```(?:html|htm)\b/i.test(full ?? "")) {
        await attachProjectPreview(currentAssistantId);
      }
    },
    [
      runCompletion,
      desktopReady,
      controlMode,
      requestToolApproval,
      runBuiltinTool,
      runDirectTool,
      runImageGeneration,
      attachMediaToAssistant,
      attachProjectPreview,
      rememberApp,
      modelId,
      currentModel
    ]
  );

  const buildUserContent = (text: string, files: Attachment[]): string => {
    let content = text.trim();
    for (const f of files) {
      if (f.kind === "text" && f.text) {
        content += `\n\n--- Attached file: ${f.name} ---\n${f.text}\n--- End of ${f.name} ---`;
      } else if (f.kind === "other") {
        content += `\n\n[Attached file: ${f.name}]`;
      } else if (f.kind === "image") {
        content += content ? "\n\n[Image attached]" : "[Image attached]";
      }
    }
    return content;
  };

  const generateMedia = async (kind: "image" | "video") => {
    const prompt = input.trim();
    if (!prompt || mediaBusy) return;
    const kindLabel = kind === "video" ? "Video" : "Image";
    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: `[${kindLabel}] ${prompt}`
    };
    const assistantId = crypto.randomUUID();
    const assistantMsg: ChatMessage = {
      id: assistantId,
      role: "assistant",
      content: kind === "video" ? "Generating frames for your clip…" : "Painting your image…",
      model_id: "nexus-media",
      provider: "media",
      turnStartedAt: Date.now()
    };

    pinnedRef.current = true;
    playSound("send");
    setMessages((prev) => [...prev, userMsg, assistantMsg]);
    setInput("");
    setAttachments([]);
    if (textareaRef.current) textareaRef.current.style.height = "auto";
    setError(null);
    setMediaBusy(true);

    const controller = new AbortController();
    mediaAbortRef.current = controller;

    const updateAssistant = (patch: Partial<ChatMessage>) => {
      setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, ...patch } : m)));
    };

    try {
      if (kind === "video") updateAssistant({ content: "Generating cinematic keyframes…" });
      const res = await fetch("/api/media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt,
          kind,
          count: kind === "video" ? 3 : 1,
          context: buildMediaContext(messages.slice(-6)),
          conversationId: conversationIdRef.current ?? undefined
        }),
        signal: controller.signal
      });
      const json = await res.json();
      if (!res.ok) throw new Error(typeof json?.error === "string" ? json.error : `Generation failed (${res.status})`);

      const cid = json.conversationId as string | null;
      if (cid && cid !== conversationIdRef.current) {
        conversationIdRef.current = cid;
        setConversationId(cid);
        window.history.replaceState(null, "", `/chat/${cid}`);
        notifyConversationsChanged();
      }

      const images = json.images as string[];
      if (kind === "video") {
        updateAssistant({
          content: `Rendering motion clip for: **${prompt}**`,
          media: { kind: "video", images }
        });
        setWaitNote("Rendering video clip in your browser…");
        let videoUrl: string | undefined;
        let renderError: string | null = null;
        try {
          videoUrl = await renderClipFromFrames(images, {
            width: 896,
            height: 504,
            secondsPerFrame: images.length === 1 ? 6 : 2.4
          });
        } catch (e) {
          renderError = e instanceof Error ? e.message : "Video render failed";
        }
        updateAssistant({
          content: renderError
            ? `Could not render the clip (${renderError}) — showing the generated keyframes instead.`
            : `Generated a cinematic clip for: **${prompt}**`,
          media: { kind: "video", images, videoUrl }
        });
        setWaitNote(null);
      } else {
        updateAssistant({
          content: `Generated image for: **${prompt}**`,
          media: { kind: "image", images }
        });
      }
      playSound("done");
      notifyConversationsChanged();
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === "AbortError";
      if (isAbort) {
        updateAssistant({ content: "Generation stopped." });
      } else {
        setError(err instanceof Error ? err.message : "Generation failed");
        setMessages((prev) => prev.filter((m) => m.id !== assistantId));
      }
    } finally {
      mediaAbortRef.current = null;
      setMediaBusy(false);
      updateAssistant({
        turnMs: Date.now() - (assistantMsg.turnStartedAt ?? Date.now())
      });
    }
  };

  // Freeze the whole-turn duration on the last assistant message when a turn ends
  // (covers multi-step agent runs, not just the final completion).
  const stampTurnEnd = () => {
    setMessages((prev) => {
      if (prev.length === 0) return prev;
      const i = prev.length - 1;
      const m = prev[i];
      if (m.role !== "assistant" || !m.turnStartedAt) return prev;
      const next = [...prev];
      next[i] = { ...m, turnMs: Math.max(0, Date.now() - m.turnStartedAt) };
      return next;
    });
  };

  const send = async (overrideInput?: string, overrideAttachments?: Attachment[]) => {
    if (busy || uploading) return;
    if (mediaKind !== "chat") {
      void generateMedia(mediaKind);
      return;
    }
    if (!modelId) {
      setError("No AI provider is configured on the server yet.");
      return;
    }
    stopDictation();
    const activeAttachments = overrideAttachments ?? attachments;
    const rawInput = overrideInput ?? input;
    const images = activeAttachments.filter((a) => a.kind === "image" && a.dataUrl).map((a) => a.dataUrl as string);
    const content = buildUserContent(rawInput, activeAttachments);
    if (!content.trim() && images.length === 0) return;

    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content,
      images: images.length ? images : undefined
    };
    const assistantId = crypto.randomUUID();
    const assistantMsg: ChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      model_id: modelId,
      provider: currentModel?.provider,
      turnStartedAt: Date.now()
    };

    const history = [...messages, userMsg];
    pinnedRef.current = true;
    playSound("send");
    setShowScrollBtn(false);
    setMessages([...history, assistantMsg]);
    setInput("");
    setAttachments([]);
    if (textareaRef.current) textareaRef.current.style.height = "auto";

    // Direct commands ("open google", "take a screenshot", "run ...", and project
    // asks like "open the file" / "open the folder") run locally without asking a
    // model that might refuse or just describe the action.
    const directCandidate =
      images.length === 0 && attachments.length === 0
        ? parseDirectDesktopCommand(rawInput, projectInfoRef.current, lastAppRef.current)
        : null;
    const direct =
      directCandidate &&
      (isBuiltinTool(directCandidate.tool) ||
        (desktopReady && controlMode) ||
        directCandidate.tool === "open_path")
        ? directCandidate
        : null;
    if (direct) {
      const updateAssistant = (patch: Partial<ChatMessage>) => {
        setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, ...patch } : m)));
      };
      const directStarted = assistantMsg.turnStartedAt ?? Date.now();
      updateAssistant({ content: "Working on it…" });
      const approved = await requestToolApproval(direct);
      if (!approved) {
        updateAssistant({ content: "Okay — I didn't run that action.", turnMs: Date.now() - directStarted });
        if (voiceChatRef.current) speakAssistant("Okay, I didn't run that action.");
        return;
      }
      let replyText = "";
      try {
        if (direct.tool === "open_app" || direct.tool === "install_app") {
          rememberApp(direct.args.name);
        }
        const parsed = await runDirectTool(direct);
        if (direct.tool === "screenshot" && parsed.ok === true && typeof parsed.dataUrl === "string") {
          replyText = "Captured your screen.";
          updateAssistant({
            content: replyText,
            media: { kind: "image", images: [parsed.dataUrl] },
            turnMs: Date.now() - directStarted
          });
        } else if (direct.tool === "preview_project" && parsed.ok === true && typeof parsed.dataUrl === "string") {
          const label = projectNameRef.current ?? "project";
          replyText = `Here's a preview of **${label}**, rendered in a real browser.`;
          updateAssistant({
            content: replyText,
            media: { kind: "image", images: [parsed.dataUrl] },
            turnMs: Date.now() - directStarted
          });
        } else {
          replyText = summarizeDesktopResult(direct, parsed);
          updateAssistant({ content: replyText, turnMs: Date.now() - directStarted });
        }
        playSound(parsed.ok === true ? "done" : "error");
      } catch (e) {
        replyText = `That didn't work: ${e instanceof Error ? e.message : String(e)}`;
        updateAssistant({ content: replyText, turnMs: Date.now() - directStarted });
        playSound("error");
      }
      if (voiceChatRef.current) speakAssistant(replyText);
      return;
    }

    setAgentBusy(true);
    try {
      await runWithDesktopTools(toIncoming(history), assistantId, false);
    } finally {
      setAgentBusy(false);
      stampTurnEnd();
    }
  };

  const stop = () => {
    abortRef.current?.abort();
    mediaAbortRef.current?.abort();
  };

  const regenerate = async () => {
    if (busy) return;
    if (mediaKind !== "chat") {
      // Re-run the last generation prompt
      let last = "";
      for (let i = messages.length - 1; i >= 0; i--) {
        if (messages[i].role === "user") {
          last = messages[i].content.replace(/^\[(Image|Video)\]\s*/, "");
          break;
        }
      }
      if (last) {
        setInput(last);
        setMediaKind(messages[messages.length - 1]?.media?.kind === "video" ? "video" : "image");
      }
      return;
    }
    if (!modelId) return;
    let lastUser = -1;
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "user") {
        lastUser = i;
        break;
      }
    }
    if (lastUser === -1) return;
    const history = messages.slice(0, lastUser + 1);
    const assistantId = crypto.randomUUID();
    pinnedRef.current = true;
    setMessages([
      ...history,
      {
        id: assistantId,
        role: "assistant",
        content: "",
        model_id: modelId,
        provider: currentModel?.provider,
        turnStartedAt: Date.now()
      }
    ]);
    setError(null);
    setAgentBusy(true);
    try {
      await runWithDesktopTools(toIncoming(history), assistantId, true);
    } finally {
      setAgentBusy(false);
      stampTurnEnd();
    }
  };

  const changeModel = (next: string) => {
    setModelId(next);
    if (conversationId) {
      void fetch(`/api/conversations/${conversationId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model_id: next })
      }).catch(() => {});
    }
  };

  const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
  const MAX_IMAGES = 6;

  const handleFiles = async (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    setUploading(true);
    let imageCount = attachments.filter((a) => a.kind === "image").length;
    try {
      for (const file of Array.from(files)) {
        // Images (screenshots, photos, pasted clipboard images) are read locally
        // into data URLs — no server round-trip needed.
        if (file.type.startsWith("image/")) {
          if (file.size > MAX_IMAGE_BYTES) {
            setError(`${file.name || "Image"} is too large (max 15 MB).`);
            continue;
          }
          if (imageCount >= MAX_IMAGES) {
            setError(`Up to ${MAX_IMAGES} images per message.`);
            continue;
          }
          let dataUrl: string;
          try {
            dataUrl = await compressImageFile(file);
          } catch (e) {
            setError(e instanceof Error ? e.message : "Could not read image");
            continue;
          }
          const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
          const pastedDefault = !file.name || file.name === "image.png" || file.name === "image.jpg";
          const name = pastedDefault ? `screenshot-${stamp}.png` : file.name;
          imageCount += 1;
          setAttachments((prev) => [
            ...prev,
            { id: crypto.randomUUID(), kind: "image", name, dataUrl }
          ]);
          continue;
        }

        const form = new FormData();
        form.append("file", file);
        if (conversationId) form.append("conversationId", conversationId);
        const res = await apiFetch<{
          file: { id: string; filename: string; mime_type: string };
          text: string | null;
          dataUrl: string | null;
        }>("/api/upload", { method: "POST", body: form });

        if (res.dataUrl) {
          if (imageCount >= MAX_IMAGES) {
            setError(`Up to ${MAX_IMAGES} images per message.`);
          } else {
            imageCount += 1;
            setAttachments((prev) => [
              ...prev,
              { id: res.file.id, kind: "image", name: res.file.filename, dataUrl: res.dataUrl ?? undefined }
            ]);
          }
        } else if (res.text !== null) {
          setAttachments((prev) => [
            ...prev,
            {
              id: res.file.id,
              kind: "text",
              name: res.file.filename,
              text: res.text ?? undefined
            }
          ]);
        } else {
          setAttachments((prev) => [...prev, { id: res.file.id, kind: "other", name: res.file.filename }]);
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const copyMessage = async (m: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(m.role === "assistant" ? stripToolBlocks(m.content) : m.content);
      setCopiedId(m.id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // clipboard unavailable
    }
  };

  // Read a reply aloud / stop reading (the speaker icon under an answer).
  const speakMessage = (m: ChatMessage) => {
    const text = m.role === "assistant" ? stripToolBlocks(m.content) : m.content;
    if (!text.trim()) return;
    if (speakingRef.current) {
      stopSpeaking();
      return;
    }
    if (!speechOutputSupported()) return;
    speakingRef.current = true;
    setSpeaking(true);
    speakCancelRef.current = speakText(text, {
      onEnd: () => {
        speakCancelRef.current = null;
        speakingRef.current = false;
        setSpeaking(false);
      }
    });
  };

  // ---- Voice: dictation (speech → text box) and hands-free voice chat ----

  function stopDictation() {
    listenModeRef.current = null;
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    const rec = recognizerRef.current;
    recognizerRef.current = null;
    try {
      rec?.stop();
    } catch {
      // ignore
    }
    const wav = recorderRef.current;
    recorderRef.current = null;
    recorderModeRef.current = null;
    try {
      wav?.cancel();
    } catch {
      // ignore
    }
    setListening(false);
  }

  function stopSpeaking() {
    const cancel = speakCancelRef.current;
    speakCancelRef.current = null;
    const stream = speechStreamRef.current;
    speechStreamRef.current = null;
    speakingRef.current = false;
    setSpeaking(false);
    try {
      cancel?.();
    } catch {
      // ignore
    }
    try {
      stream?.cancel();
    } catch {
      // ignore
    }
    try {
      window.speechSynthesis?.cancel();
    } catch {
      // ignore
    }
  }

  /** User talked over the assistant: cut it off and take the new request. */
  function interruptSpeaking() {
    stopSpeaking();
    if (voiceChatRef.current) startVoiceListen();
  }

  function failVoice(message: string) {
    stopDictation();
    stopSpeaking();
    setTranscribing(false);
    voiceChatRef.current = false;
    setVoiceChat(false);
    setError(message);
  }

  /** Local recording fallback — records a WAV and transcribes it via /api/stt. */
  async function beginRecording(mode: "dictate" | "voice") {
    stopDictation();
    if (!recorderSupported()) {
      failVoice("Voice input isn't supported in this browser. Use Chrome or Edge, or type instead.");
      return;
    }
    listenModeRef.current = mode;
    recorderModeRef.current = mode;
    setError(null);
    setListening(true);
    try {
      if (mode === "dictate") dictationBaseRef.current = input.trim();
      const rec = await startWavRecording(
        mode === "voice"
          ? {
              autoStop: true,
              maxMs: 20000,
              silenceMs: 1200,
              onAutoStop: (blob) => void finishRecording(blob, mode)
            }
          : {}
      );
      if (recorderModeRef.current !== mode) {
        rec.cancel();
        return;
      }
      recorderRef.current = rec;
    } catch (e) {
      recorderModeRef.current = null;
      listenModeRef.current = null;
      const name = e instanceof DOMException ? e.name : "";
      failVoice(
        name === "NotAllowedError" || name === "SecurityError"
          ? "Microphone access was blocked — allow the mic in your browser or site settings."
          : name === "NotFoundError"
            ? "No microphone was found — plug one in or type instead."
            : "Couldn't start recording — check your microphone and try again."
      );
    }
  }

  /** Stop the active local recording, transcribe it, and fill the box / send it. */
  function finishActiveRecording() {
    const rec = recorderRef.current;
    const mode = recorderModeRef.current;
    if (!rec || !mode) return;
    recorderRef.current = null;
    void rec.stop().then((blob) => void finishRecording(blob, mode));
  }

  async function finishRecording(blob: Blob, mode: "dictate" | "voice") {
    if (recorderModeRef.current !== mode) return;
    recorderRef.current = null;
    recorderModeRef.current = null;
    listenModeRef.current = null;
    setListening(false);
    setTranscribing(true);
    let keepListening = false;
    try {
      const res = await transcribeAudio(blob);
      if (res.error || !res.text) {
        setError(res.error || "Didn't catch any words — try again.");
        keepListening = voiceChatRef.current && mode === "voice";
        return;
      }
      setError(null);
      if (mode === "dictate") {
        const merged = [dictationBaseRef.current, res.text].filter(Boolean).join(" ");
        setInput(merged);
        requestAnimationFrame(autoGrow);
      } else if (voiceChatRef.current) {
        // Let the stream finish before sending; send() clears listening state itself.
        void sendRef.current(res.text);
      }
    } finally {
      setTranscribing(false);
      if (keepListening && !busyRef.current && !speakingRef.current) startVoiceListen();
    }
  }

  function beginRecognition(mode: "dictate" | "voice") {
    if (speechUnavailableRef.current) {
      void beginRecording(mode);
      return;
    }
    const rec = createRecognizer();
    if (!rec) {
      speechUnavailableRef.current = true;
      void beginRecording(mode);
      return;
    }
    recognizerRef.current = rec;
    listenModeRef.current = mode;
    rec.lang = "en-US";
    rec.continuous = mode === "dictate";
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    const finish = () => {
      if (recognizerRef.current !== rec) return;
      recognizerRef.current = null;
      if (mode === "dictate" && dictationFinalRef.current) {
        dictationBaseRef.current = [dictationBaseRef.current, dictationFinalRef.current]
          .filter(Boolean)
          .join(" ");
        dictationFinalRef.current = "";
      }
      if (listenModeRef.current && (!busyRef.current || speakingRef.current)) {
        // Chrome stops recognition after a pause — keep listening while the mode
        // is on, even while the assistant is speaking (so you can interrupt it).
        restartTimerRef.current = setTimeout(() => {
          restartTimerRef.current = null;
          if (listenModeRef.current && (!busyRef.current || speakingRef.current)) {
            beginRecognition(listenModeRef.current);
          }
        }, 250);
      }
    };

    rec.onstart = () => setListening(true);

    rec.onresult = (ev) => {
      if (mode === "voice") {
        let finalChunk = "";
        for (let i = 0; i < ev.results.length; i++) {
          const res = ev.results[i];
          if (res.isFinal) finalChunk += res[0]?.transcript ?? "";
        }
        const text = finalChunk.trim();
        if (text && (!busyRef.current || speakingRef.current)) {
          // Talking over the assistant interrupts it mid-sentence.
          if (speakingRef.current) stopSpeaking();
          recognizerRef.current = null;
          listenModeRef.current = null;
          try {
            rec.stop();
          } catch {
            // ignore
          }
          setListening(false);
          if (busyRef.current) {
            // Reply still streaming — abort it and queue the new request for
            // the moment the turn settles (send() refuses while busy).
            pendingVoiceInputRef.current = text;
            try {
              abortRef.current?.abort();
            } catch {
              // ignore
            }
          } else {
            void sendRef.current(text);
          }
        }
        return;
      }
      let finals = "";
      let interim = "";
      for (let i = 0; i < ev.results.length; i++) {
        const res = ev.results[i];
        const txt = res[0]?.transcript ?? "";
        if (res.isFinal) finals += txt;
        else interim += txt;
      }
      dictationFinalRef.current = finals.trim();
      const merged = [dictationBaseRef.current, dictationFinalRef.current, interim.trim()]
        .filter(Boolean)
        .join(" ");
      setInput(merged);
      requestAnimationFrame(autoGrow);
    };

    rec.onerror = (ev) => {
      const err = ev.error ?? "";
      if (err === "network" || err === "language-not-supported" || err === "service-not-allowed") {
        // Web Speech service unavailable (Electron, offline, blocked) — switch to
        // local recording + /api/stt transcription instead of giving up.
        speechUnavailableRef.current = true;
        recognizerRef.current = null;
        if (listenModeRef.current === mode) {
          void beginRecording(mode);
        }
        return;
      }
      if (err === "not-allowed") {
        failVoice("Microphone access was blocked — allow the mic in your browser or site settings.");
      } else if (err === "audio-capture") {
        failVoice("No microphone was found — plug one in or type instead.");
      }
      // "no-speech" / "aborted": let onend restart listening.
    };

    rec.onend = finish;

    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
      recognizerRef.current = null;
    }
  }

  function startVoiceListen() {
    if (!voiceChatRef.current) return;
    // Busy streaming without speech is fine to ignore; if we're speaking we keep
    // the mic open so the user can interrupt at any moment.
    if (busyRef.current && !speakingRef.current) return;
    if (recognizerRef.current || listenModeRef.current === "voice") return;
    stopDictation();
    beginRecognition("voice");
  }

  function speakAssistant(text: string) {
    if (!voiceChatRef.current) return;
    if (!speechOutputSupported() || !text.trim()) {
      startVoiceListen();
      return;
    }
    // Drop any live stream and start a fresh utterance.
    speechStreamRef.current?.cancel();
    speechStreamRef.current = null;
    stopDictation();
    speakingRef.current = true;
    setSpeaking(true);
    speakCancelRef.current = speakText(text, {
      onEnd: () => {
        speakCancelRef.current = null;
        if (!speakingRef.current) return;
        speakingRef.current = false;
        setSpeaking(false);
        if (voiceChatRef.current) startVoiceListen();
      }
    });
    // Keep the microphone listening while speaking so you can talk over it.
    startVoiceListen();
  }

  /** "Hey Nexus" wake word — local WAV chunks transcribed by /api/stt (works offline in Electron).
   *  No button: arms on first gesture, listens in short chunks, activates voice chat on the phrase. */
  function stopWakeListener() {
    wakeArmedRef.current = false;
    wakeStartingRef.current = false;
    setWakeArmed(false);
    const rec = wakeRecRef.current;
    wakeRecRef.current = null;
    try {
      rec?.cancel();
    } catch {
      // ignore
    }
  }

  function wakeTriggered(command: string) {
    const now = Date.now();
    if (now - wakeCooldownRef.current < 2000) return;
    wakeCooldownRef.current = now;
    const rec = wakeRecRef.current;
    wakeRecRef.current = null;
    try { rec?.cancel(); } catch { /* ignore */ }
    stopSpeaking();
    if (!voiceChatRef.current) {
      voiceChatRef.current = true;
      voiceStreamSpokeRef.current = false;
      setVoiceChat(true);
    }
    if (command) void sendRef.current(command);
    else startVoiceListen();
  }

  async function wakeLoop() {
    if (!wakeArmedRef.current || wakeStartingRef.current) return;
    wakeStartingRef.current = true;
    try {
      const rec = await startWavRecording({
        autoStop: true,
        maxMs: 3200,
        silenceMs: 900,
        onAutoStop: (blob) => {
          if (wakeArmedRef.current) void handleWakeChunk(blob);
        }
      });
      if (!wakeArmedRef.current) {
        rec.cancel();
        return;
      }
      wakeRecRef.current = rec;
    } catch {
      wakeArmedRef.current = false;
      setWakeArmed(false);
      return;
    } finally {
      wakeStartingRef.current = false;
    }
  }

  async function handleWakeChunk(blob: Blob) {
    wakeRecRef.current = null;
    if (!wakeArmedRef.current) return;
    const res = await transcribeAudio(blob).catch(() => ({ text: "" }));
    const txt = String(res.text || "").trim();
    if (txt) {
      const m = txt.match(/\b(?:hey|hi)\s+(?:nexus|nexus\s+ai)\b/i);
      if (m) {
        const command = txt.slice((m.index ?? 0) + m[0].length).replace(/^[\s,.:;!-]+/, "").trim();
        wakeTriggered(command);
      }
    }
    // Re-arm after the voice turn settles.
    if (wakeArmedRef.current) {
      const delay = voiceChatRef.current ? 4000 : 250;
      setTimeout(() => {
        if (wakeArmedRef.current && !wakeRecRef.current && !voiceChatRef.current) void wakeLoop();
      }, delay);
    }
  }

  function startWakeListener() {
    if (wakeRecRef.current) return;
    if (!recorderSupported()) return;
    wakeArmedRef.current = true;
    setWakeArmed(true);
    void wakeLoop();
  }

  const toggleVoiceChat = () => {
    if (voiceChat) {
      voiceChatRef.current = false;
      setVoiceChat(false);
      stopDictation();
      stopSpeaking();
      setTranscribing(false);
      voiceStreamSpokeRef.current = false;
      if (wakeArmedRef.current && !wakeRecRef.current) startWakeListener();
      return;
    }
    if (!speechInputSupported() && !recorderSupported()) {
      setError("Voice chat isn't supported in this browser. Use Chrome or Edge, or type instead.");
      return;
    }
    setError(null);
    setMediaKind("chat");
    voiceChatRef.current = true;
    voiceStreamSpokeRef.current = false;
    setVoiceChat(true);
    if (!busyRef.current) startVoiceListen();
  };

  const toggleMic = () => {
    if (voiceChat) return;
    if (listening && listenModeRef.current === "dictate") {
      // Local recorder fallback: stop and transcribe; Web Speech: stop directly.
      if (recorderRef.current) finishActiveRecording();
      else stopDictation();
      return;
    }
    if (!speechInputSupported() && !recorderSupported()) {
      setError("Voice input isn't supported in this browser. Use Chrome or Edge, or type instead.");
      return;
    }
    setError(null);
    dictationBaseRef.current = input.trim();
    dictationFinalRef.current = "";
    beginRecognition("dictate");
  };

  // What the voice orb is showing right now.
  const orbState: SignalOrbState = speaking
    ? "speaking"
    : transcribing || (voiceChat && busy)
      ? "thinking"
      : listening || voiceChat
        ? "listening"
        : "idle";
  const orbLabel = transcribing
    ? "Transcribing"
    : speaking
      ? "Speaking"
      : voiceChat && busy
        ? "Thinking"
        : listening
          ? "Listening"
          : "Idle";

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  };

  const autoGrow = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  };

  const newChat = () => {
    if (conversationId && !busy) {
      router.push("/chat");
    } else if (!busy) {
      chatEpochRef.current++;
      conversationIdRef.current = null;
      setConversationId(null);
      setMessages([]);
      setInput("");
      setAttachments([]);
      setError(null);
      setMediaKind("chat");
    }
  };

  // Keep the latest send function + message list reachable from voice callbacks.
  useEffect(() => {
    sendRef.current = send;
    voiceStartRef.current = () => {
      if (!voiceChatRef.current) toggleVoiceChat();
    };
  });

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  // Voice chat loop: when a reply finishes streaming, speak it; then listen again.
  useEffect(() => {
    busyRef.current = busy;
    const wasBusy = prevBusyRef.current;
    prevBusyRef.current = busy;
    if (!voiceChatRef.current) return;
    if (wasBusy && !busy) {
      const pending = pendingVoiceInputRef.current;
      if (pending) {
        pendingVoiceInputRef.current = null;
        voiceStreamSpokeRef.current = false;
        setTimeout(() => void sendRef.current(pending), 0);
        return;
      }
      const last = [...messagesRef.current].reverse().find((m) => m.role === "assistant");
      const text = last?.content ?? "";
      if (voiceStreamSpokeRef.current) {
        // Already spoken live while streaming — just make sure we're listening.
        voiceStreamSpokeRef.current = false;
        if (!speakingRef.current && !speechStreamRef.current && voiceChatRef.current) startVoiceListen();
      } else if (text && !last?.media) speakAssistant(text);
      else if (voiceChatRef.current) startVoiceListen();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy]);

  // Clean up microphone + speech synthesis when leaving the app.
  useEffect(() => {
    return () => {
      if (restartTimerRef.current) clearTimeout(restartTimerRef.current);
      try {
        recognizerRef.current?.stop();
      } catch {
        // ignore
      }
      try {
        recorderRef.current?.cancel();
      } catch {
        // ignore
      }
      try {
        speechStreamRef.current?.cancel();
      } catch {
        // ignore
      }
      try {
        window.speechSynthesis?.cancel();
      } catch {
        // ignore
      }
    };
  }, []);

  const lastAssistantId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "assistant") return messages[i].id;
    }
    return null;
  }, [messages]);

  // Collapse consecutive tool results into one "Thinking → Working → Done" card,
  // hiding the tool-only assistant replies and folding the empty placeholder that
  // follows a tool step into the card's Working state.
  type RenderItem =
    | { kind: "message"; m: ChatMessage }
    | { kind: "toolrun"; id: string; steps: ToolStep[]; working: boolean };

  const renderItems = useMemo<RenderItem[]>(() => {
    const out: RenderItem[] = [];
    for (const m of messages) {
      const shown = m.role === "assistant" ? stripToolBlocks(m.content) : m.content;
      if (m.role === "user" && m.tool) {
        const prev = out[out.length - 1];
        if (prev && prev.kind === "toolrun") {
          prev.steps.push({ tool: m.tool, body: m.content });
        } else {
          out.push({
            kind: "toolrun",
            id: `run-${m.id}`,
            steps: [{ tool: m.tool, body: m.content }],
            working: false
          });
        }
        continue;
      }
      // Tool-call-only assistant reply — the activity card already represents it
      // (unless it carries a generated image, which must still be shown).
      if (m.role === "assistant" && m.content.trim().length > 0 && !shown && !(m.media && m.media.images.length > 0)) continue;
      // Empty assistant placeholder waiting on a reply right after a tool step.
      if (m.role === "assistant" && !shown && busy && m.id === lastAssistantId) {
        const prev = out[out.length - 1];
        if (prev && prev.kind === "toolrun") {
          prev.working = true;
          continue;
        }
      }
      out.push({ kind: "message", m });
    }
    // While the turn is still running, the newest activity card is never "Done":
    // the model may be thinking, calling another tool, or waiting on approval.
    if (busy) {
      const lastItem = out[out.length - 1];
      if (lastItem && lastItem.kind === "toolrun") lastItem.working = true;
    }
    return out;
  }, [messages, busy, lastAssistantId]);

  if (loading) {
    return (
      <div className="mx-auto flex h-full w-full max-w-3xl flex-col gap-4 px-4 py-10" aria-busy="true">
        <div className="ml-auto flex w-2/3 flex-col items-end gap-2">
          <Skeleton className="h-12 w-full rounded-2xl" />
        </div>
        <div className="flex flex-col gap-2.5">
          <Skeleton className="h-4 w-11/12" />
          <Skeleton className="h-4 w-10/12" />
          <Skeleton className="h-4 w-8/12" />
          <Skeleton className="mt-2 h-4 w-9/12" />
          <Skeleton className="h-4 w-6/12" />
        </div>
        <span className="sr-only">Loading conversation…</span>
      </div>
    );
  }

  return (
    <div
      className="relative flex h-full min-h-0 flex-col"
      onPaste={(e) => {
        if (e.defaultPrevented) return; // already handled by the textarea's onPaste
        if (mediaKind !== "chat") return;
        const files = e.clipboardData?.files;
        if (files && files.length > 0) {
          const imgs = Array.from(files).filter((f) => f.type.startsWith("image/"));
          if (imgs.length > 0) {
            e.preventDefault();
            void handleFiles(imgs);
          }
        }
      }}
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes("Files")) {
          e.preventDefault();
          setDragActive(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragActive(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragActive(false);
        if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
          void handleFiles(e.dataTransfer.files);
        }
      }}
    >
      {dragActive && (
        <div className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center bg-ink-950/80 backdrop-blur-sm">
          <div className="rounded-2xl border-2 border-dashed border-violet-500/60 bg-ink-900/90 px-8 py-5 text-center text-sm font-medium text-violet-200">
            Drop images or files to attach
          </div>
        </div>
      )}
      {/* Top bar */}
      <div className="relative z-20 border-b border-ink-700/70 bg-ink-900/65 backdrop-blur-xl">
        {/* Centered Chat / Work mode pill (like the new workspace layout) */}
        <div className="pointer-events-none absolute inset-x-0 top-1/2 z-10 hidden -translate-y-1/2 justify-center md:flex">
          <div className="pointer-events-auto">
            <TabPill<"chat" | "work">
              tabs={[
                { id: "chat", label: "Chat" },
                { id: "work", label: "Work" }
              ]}
              value={mode === "build" ? "work" : "chat"}
              onChange={(id) => {
                if (!busy) setMode(id === "work" ? "build" : "plan");
              }}
              className="rounded-full border border-ink-700/70 bg-ink-950/60 p-1 shadow-[0_10px_30px_-18px_rgba(0,0,0,0.9)] backdrop-blur"
              pillClassName="rounded-full bg-white/12 shadow-none"
              itemClassName="inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium"
              activeClassName="text-white"
            />
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#9b6cff] via-[#7c3aed] to-[#5b21b6] text-white shadow-[0_0_22px_-6px_rgba(139,92,246,0.85)]">
              <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
                <path
                  d="M5.5 18V6l6.5 7 6.5-7v12"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <div className="hidden min-w-0 sm:block">
              <p className="truncate font-display text-sm font-semibold tracking-tight">Nexus Chat</p>
              <p className="flex items-center gap-1.5 truncate text-[11px] text-muted">
                <span
                  className={cn(
                    "h-1.5 w-1.5 shrink-0 rounded-full",
                    busy
                      ? "animate-pulse bg-violet-400"
                      : conversationId
                        ? "bg-emerald-400/80"
                        : "bg-muted/50"
                  )}
                />
                <span className="truncate">{currentModel ? currentModel.name : "No model"}</span>
                <span className="text-muted/40">·</span>
                <span className="shrink-0">{conversationId ? "Saved" : "New conversation"}</span>
              </p>
            </div>
            <div className="relative">
            <button
              type="button"
              onClick={() => setProjectMenuOpen((v) => !v)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition",
                projectId
                  ? "border-violet-500/40 bg-violet-600/15 text-violet-100"
                  : "border-ink-700 bg-ink-900/60 text-muted hover:border-violet-500/40 hover:text-fg"
              )}
              title="Project file: every file the AI writes is saved into the attached project"
            >
              <span className={cn("plus-x", projectMenuOpen && "is-open")} aria-hidden>
                <Plus className="h-3.5 w-3.5" />
              </span>
              <span className="max-w-[150px] truncate">
                {projects.find((p) => p.id === projectId)?.name ?? "Project file"}
              </span>
              {projectId && projectFiles.length > 0 && (
                <span className="rounded-md bg-violet-500/25 px-1.5 py-0.5 text-[10px] font-semibold text-violet-100">
                  {projectFiles.length}
                </span>
              )}
            </button>
            {projectMenuOpen && (
              <>
                <button
                  type="button"
                  className="fixed inset-0 z-20 cursor-default"
                  aria-label="Close project menu"
                  onClick={() => setProjectMenuOpen(false)}
                />
                <div className="origin-pop absolute left-0 top-full z-30 mt-2 w-80 rounded-xl border border-ink-700 bg-ink-900 p-2 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.9)]">
                  <p className="px-2 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-wider text-muted/70">
                    Project file
                  </p>
                  <div className="max-h-52 space-y-0.5 overflow-y-auto">
                    <button
                      type="button"
                      onClick={() => selectProject(null, null)}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition",
                        !projectId ? "bg-violet-600/15 text-violet-100" : "text-muted hover:bg-ink-800 hover:text-fg"
                      )}
                    >
                      No project
                    </button>
                    {projects.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => selectProject(p.id, p.name)}
                        className={cn(
                          "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition",
                          projectId === p.id
                            ? "bg-violet-600/15 text-violet-100"
                            : "text-muted hover:bg-ink-800 hover:text-fg"
                        )}
                      >
                        <FolderKanban className="h-3.5 w-3.5 shrink-0" />
                        <span className="min-w-0 flex-1 truncate">{p.name}</span>
                      </button>
                    ))}
                  </div>

                  {projectId && (
                    <div className="mt-2 border-t border-ink-700/70 pt-2">
                      {desktopChecked && !desktopReady && (
                        <div className="mx-2 mb-2 flex items-center justify-between gap-2 rounded-lg border border-amber-500/35 bg-amber-500/[0.08] px-2 py-1.5 text-[10px] text-amber-100/80">
                          <span className="flex items-center gap-1.5">
                            <MonitorDown className="h-3 w-3 shrink-0 text-amber-200" />
                            Opening folders &amp; files on your PC needs the desktop app
                          </span>
                          <Link
                            href="/download"
                            onClick={() => setProjectMenuOpen(false)}
                            className="shrink-0 rounded-md bg-amber-500 px-1.5 py-0.5 text-[10px] font-semibold text-ink-950 hover:bg-amber-400"
                          >
                            Download
                          </Link>
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-2 px-2 pb-1.5">
                        <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted/70">
                          <FolderOpen className="h-3 w-3 text-violet-400" />
                          {projects.find((p) => p.id === projectId)?.name ?? "Project"} folder
                        </p>
                        <button
                          type="button"
                          onClick={() => void openProjectTarget(null)}
                          className="inline-flex items-center gap-1 text-[10px] font-medium text-violet-300 transition hover:text-violet-200"
                          title={
                            desktopReady
                              ? "Open this project's folder in File Explorer"
                              : "Desktop app only — opens the download page"
                          }
                        >
                          Open folder
                          {desktopChecked && !desktopReady && (
                            <span className="inline-flex items-center gap-0.5 rounded border border-amber-500/40 bg-amber-500/10 px-1 py-0.5 text-[9px] font-semibold text-amber-200">
                              <MonitorDown className="h-2.5 w-2.5" /> App
                            </span>
                          )}
                        </button>
                      </div>
                      {projectFiles.length === 0 ? (
                        <p className="px-2 pb-1 text-[11px] text-muted/70">
                          Empty folder — ask the AI to build something and files appear here.
                        </p>
                      ) : (
                        <div className="max-h-40 space-y-0.5 overflow-y-auto">
                          {projectFiles.map((f) => {
                            const parts = f.split("/");
                            const name = parts.pop() ?? f;
                            const dir = parts.join("/");
                            return (
                              <button
                                key={f}
                                type="button"
                                onClick={() => void openProjectTarget(f)}
                                className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-[11px] text-muted transition hover:bg-ink-800 hover:text-fg"
                                title={desktopReady ? `Open ${f}` : "Desktop app only — opens the download page"}
                              >
                                <FileCode2 className="h-3 w-3 shrink-0 text-violet-400" />
                                <span className="min-w-0 flex-1 truncate">
                                  {dir && <span className="text-muted/50">{dir}/</span>}
                                  {name}
                                </span>
                                {desktopChecked && !desktopReady && <MonitorDown className="h-2.5 w-2.5 shrink-0 text-amber-300" />}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="mt-2 flex gap-1.5 border-t border-ink-700/70 pt-2">
                    <input
                      value={newProjectName}
                      onChange={(e) => setNewProjectName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void createProjectFromChat();
                        }
                      }}
                      placeholder="New project name…"
                      className="min-w-0 flex-1 rounded-lg border border-ink-700 bg-ink-950/70 px-2 py-1.5 text-xs outline-none transition focus:border-violet-500/70 focus:ring-2 focus:ring-violet-500/20"
                    />
                    <button
                      type="button"
                      onClick={() => void createProjectFromChat()}
                      disabled={creatingProject}
                      className="btn-primary px-2.5 py-1.5 text-xs"
                      title="Create project"
                    >
                      {creatingProject ? <Spinner className="h-3.5 w-3.5" /> : <FolderPlus className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                  <Link
                    href="/projects"
                    onClick={() => setProjectMenuOpen(false)}
                    className="mt-2 block rounded-lg px-2 py-1.5 text-[11px] text-violet-300 transition hover:bg-ink-800"
                  >
                    Open all projects →
                  </Link>
                </div>
              </>
            )}
          </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button type="button" onClick={newChat} disabled={busy} className="btn-secondary px-3 py-2 text-xs">
              <MessageSquarePlus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">New chat</span>
            </button>
          </div>
        </div>
      </div>

      {/* Project toast — floats under the header so it never collides with the centered Chat/Work pill */}
      {projectNote && !busy && (
        <div className="pointer-events-none absolute left-1/2 top-[60px] z-30 -translate-x-1/2 px-4">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-emerald-500/30 bg-ink-900/95 px-3.5 py-1.5 text-[11.5px] font-medium text-emerald-300 shadow-[0_12px_30px_-12px_rgba(0,0,0,0.95)] backdrop-blur animate-fade-in">
            <Check className="h-3 w-3 shrink-0" />
            {projectNote}
          </span>
        </div>
      )}

      {/* Messages — manual scroll while reading, pinned only when at bottom */}
      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollRef}
          onScroll={onMessagesScroll}
          className="h-full overflow-y-auto scroll-smooth"
        >
          <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
            {messages.length === 0 ? (
              <div className="flex min-h-[50vh] flex-col items-center justify-center py-10 text-center animate-fade-up">
                <h1 className="font-display text-3xl font-medium tracking-[-0.03em] sm:text-[40px]">
                  What&apos;s on your mind today?
                </h1>
                <p className="mt-3 max-w-md text-sm text-muted">
                  Build apps, write code, generate images and clips{currentModel && mediaKind === "chat" ? ` with ${currentModel.name}` : ""}. Every conversation is saved automatically.
                </p>
                {availableModels.length === 0 && (
                  <p className="mt-4 max-w-md rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
                    No provider API keys are set on the server yet. Add keys to <code>.env.local</code> and
                    restart to start chatting.
                  </p>
                )}
                <div className="mt-8 grid w-full max-w-2xl gap-2.5 sm:grid-cols-2">
                  {SUGGESTIONS.map((s, i) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => {
                        setMediaKind("chat");
                        setInput(s);
                      }}
                      className="card-expand list-enter group relative overflow-hidden rounded-2xl border border-ink-700/70 bg-ink-850/60 px-4 py-3.5 text-left text-sm text-muted backdrop-blur transition hover:border-violet-500/40 hover:text-fg"
                      style={{ animationDelay: `${i * 55}ms` }}
                    >
                      <span className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full bg-violet-600/10 blur-2xl transition-all duration-500 group-hover:scale-150 group-hover:bg-violet-500/30" />
                      <span className="relative z-10 flex items-center gap-2.5">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-violet-500/25 bg-violet-600/15 text-[11px] font-semibold text-violet-200 transition group-hover:rotate-[-8deg] group-hover:scale-110">
                          {i + 1}
                        </span>
                        <span>{s}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <ul className="space-y-6">
                {renderItems.map((item) => {
                  if (item.kind === "toolrun") {
                    return (
                      <li key={item.id} className="flex justify-start">
                        <ToolRun steps={item.steps} working={item.working} />
                      </li>
                    );
                  }
                  const m = item.m;
                  const shown = m.role === "assistant" ? stripToolBlocks(m.content) : m.content;
                  return (
                  <li key={m.id} className={cn("flex", m.role === "user" ? "justify-end" : "justify-start")}>
                    {m.role === "user" ? (
                      <div className="max-w-[85%] rounded-2xl rounded-br-md border border-violet-500/25 bg-violet-600/15 px-4 py-3">
                        {m.images && m.images.length > 0 && (
                          <div className="mb-2 flex flex-wrap gap-2">
                            {m.images.map((src, i) => (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                key={i}
                                src={src}
                                alt="Attached image"
                                className="max-h-48 rounded-lg border border-ink-700 object-cover"
                              />
                            ))}
                          </div>
                        )}
                        <p className="whitespace-pre-wrap break-words text-[15px] leading-7">{m.content}</p>
                      </div>
                    ) : (
                      <div className="w-full">
                        <div className="mb-1 flex items-center gap-2 text-[11.5px] text-muted">
                          <span
                            className={cn(
                              "h-1.5 w-1.5 rounded-full",
                              m.provider === "media" ? "bg-fuchsia-400" : "bg-violet-400"
                            )}
                          />
                          <span className="font-medium text-muted/90">
                            {m.provider === "media"
                              ? m.media?.kind === "video"
                                ? "Nexus Motion"
                                : "Nexus Image"
                              : m.model_id
                                ? models.find((x) => x.id === m.model_id)?.name ?? m.model_id
                                : "Assistant"}
                          </span>
                        </div>

                        {(m.reasoning || (m.reasoningStartedAt && busy && m.id === lastAssistantId)) && (
                          <ThoughtBlock
                            text={m.reasoning ?? ""}
                            ms={m.reasoningMs}
                            startedAt={m.reasoningStartedAt}
                            live={Boolean(busy && m.id === lastAssistantId && !shown)}
                          />
                        )}

                        {m.media && m.media.images.length > 0 ? (
                          <div className="rounded-2xl rounded-tl-md border border-ink-700/70 bg-ink-850/70 px-4 py-3.5">
                            <div className="space-y-3">
                              {m.media.kind === "video" ? (
                                m.media.videoUrl ? (
                                  <div className="space-y-2">
                                    <video
                                      src={m.media.videoUrl}
                                      controls
                                      autoPlay
                                      loop
                                      muted
                                      playsInline
                                      className="mx-auto max-h-[420px] w-auto max-w-full rounded-xl border border-ink-700 bg-black object-contain"
                                    />
                                    <a
                                      href={m.media.videoUrl}
                                      download="nexus-clip.webm"
                                      className="btn-secondary px-3 py-1.5 text-xs"
                                    >
                                      <Download className="h-3.5 w-3.5" /> Download clip
                                    </a>
                                  </div>
                                ) : (
                                  <div className="space-y-2">
                                    <div className="flex items-center gap-2 text-xs text-muted">
                                      <Spinner /> Rendering clip…
                                    </div>
                                    <div className="grid grid-cols-2 gap-2">
                                      {m.media.images.map((src, i) => (
                                        <button
                                          key={i}
                                          type="button"
                                          onClick={() => setLightbox(src)}
                                          className="overflow-hidden rounded-lg border border-ink-700"
                                          title="View full size"
                                        >
                                          {/* eslint-disable-next-line @next/next/no-img-element */}
                                          <img src={src} alt="Keyframe" className="h-36 w-full object-cover transition hover:scale-[1.03]" />
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                )
                              ) : (
                                <div className="flex flex-col items-center gap-2.5">
                                  {m.media.images.map((src, i) => (
                                    <div
                                      key={i}
                                      className="relative group mx-auto w-fit max-w-full overflow-hidden rounded-xl border border-ink-700 bg-ink-950"
                                    >
                                      <button
                                        type="button"
                                        onClick={() => setLightbox(src)}
                                        className="block"
                                        title="Click to enlarge"
                                        aria-label="Enlarge generated image"
                                      >
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img
                                          src={src}
                                          alt="Generated"
                                          className="block max-h-[400px] w-auto max-w-full object-contain transition duration-300 group-hover:scale-[1.015]"
                                        />
                                      </button>
                                      <a
                                        href={src}
                                        download={`nexus-image-${i + 1}.jpg`}
                                        className="absolute bottom-2 right-2 rounded-lg bg-black/70 px-2.5 py-1.5 text-xs text-white opacity-0 backdrop-blur transition group-hover:opacity-100"
                                      >
                                        <Download className="mr-1 inline h-3.5 w-3.5" /> Download
                                      </a>
                                    </div>
                                  ))}
                                </div>
                              )}
                              {shown && (
                                <RichMessage
                                  content={shown}
                                  artifacts={!(busy && m.id === lastAssistantId)}
                                />
                              )}
                              {m.previewHtml && !(busy && m.id === lastAssistantId) && (
                                <ArtifactPreview
                                  html={m.previewHtml}
                                  title={m.previewTitle ?? "Interactive preview"}
                                />
                              )}
                            </div>
                          </div>
                        ) : shown ? (
                          <div className="chatgpt-answer">
                            <RichMessage
                              content={shown}
                              artifacts={!(busy && m.id === lastAssistantId)}
                            />
                            {m.previewHtml && !(busy && m.id === lastAssistantId) && (
                              <ArtifactPreview
                                html={m.previewHtml}
                                title={m.previewTitle ?? "Interactive preview"}
                              />
                            )}
                          </div>
                        ) : busy && m.id === lastAssistantId ? (
                          <div className="flex items-center gap-2 py-1">
                            <span className="text-shimmer text-[15px] font-semibold tracking-tight">Thinking</span>
                          </div>
                        ) : (
                          <span className="text-sm text-muted">No content</span>
                        )}
                        {m.id === lastAssistantId && (busy || m.turnMs !== undefined) && (
                          <div className="mt-2">
                            <ReplyStatus
                              live={busy}
                              startedAt={m.turnStartedAt}
                              ms={m.turnMs}
                            />
                          </div>
                        )}
                        {!(busy && m.id === lastAssistantId) && m.content && (
                          <div className="mt-1 flex items-center gap-0.5 text-muted">
                            <button
                              type="button"
                              onClick={() => void copyMessage(m)}
                              className="chat-action"
                              title="Copy reply"
                            >
                              {copiedId === m.id ? (
                                <Check key="copied" className="icon-pop h-3.5 w-3.5 text-emerald-400" />
                              ) : (
                                <Copy key="copy" className="h-3.5 w-3.5" />
                              )}
                              <span>{copiedId === m.id ? "Copied" : "Copy"}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => speakMessage(m)}
                              className="chat-action"
                              title={speaking ? "Stop reading" : "Read aloud"}
                              aria-label={speaking ? "Stop reading" : "Read aloud"}
                            >
                              <Volume2 className={cn("h-3.5 w-3.5", speaking && "text-violet-300")} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setFeedback((prev) => ({ ...prev, [m.id]: "up" }))}
                              className="chat-action"
                              title="Good response"
                              aria-label="Good response"
                            >
                              <ThumbsUp
                                className={cn("h-3.5 w-3.5", feedback[m.id] === "up" && "text-emerald-400")}
                              />
                            </button>
                            <button
                              type="button"
                              onClick={() => setFeedback((prev) => ({ ...prev, [m.id]: "down" }))}
                              className="chat-action"
                              title="Bad response"
                              aria-label="Bad response"
                            >
                              <ThumbsDown
                                className={cn("h-3.5 w-3.5", feedback[m.id] === "down" && "text-rose-400")}
                              />
                            </button>
                            {m.id === lastAssistantId && (
                              <button
                                type="button"
                                onClick={() => void regenerate()}
                                disabled={busy}
                                className="chat-action"
                                title="Regenerate reply"
                              >
                                <RefreshCw className="h-3.5 w-3.5" />
                                <span>Regenerate</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                  );
                })}
              </ul>
            )}
            {/* bottom breathing room so the jump button never covers text */}
            <div className="h-6" />
          </div>
        </div>

        {/* Jump-to-bottom button — pinned to the top-right corner of the
            scroll area so it never covers message content */}
        {showScrollBtn && (
          <div className="pointer-events-none absolute inset-x-0 top-2 z-10 flex justify-end px-4">
            <button
              type="button"
              onClick={scrollToBottom}
              className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-violet-500/50 bg-ink-850/95 px-4 py-2 text-xs font-medium text-violet-100 shadow-[0_10px_34px_-10px_rgba(0,0,0,0.9)] backdrop-blur transition hover:border-violet-400 hover:bg-ink-800 active:scale-[0.98] animate-fade-in"
            >
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-violet-600/30">
                <ArrowDown className="h-3 w-3 animate-bounce" />
              </span>
              {streaming ? "New output" : "Scroll to bottom"}
            </button>
          </div>
        )}
      </div>

      {/* Composer — Split Dock (centered) or Bottom Tray (full-width pinned strip) */}
      <div
        className={cn(
          "relative border-t border-ink-700/70",
          uiPrefs.dockPlacement === "tray"
            ? "bg-ink-900/95 px-0 py-0 shadow-[0_-18px_50px_-30px_rgba(0,0,0,0.95)]"
            : "bg-ink-900/95 px-4 py-4 sm:px-6"
        )}
      >
        <div
          className={cn(
            "mx-auto w-full",
            uiPrefs.dockPlacement === "tray"
              ? "max-w-none px-4 py-3 sm:px-8"
              : "max-w-3xl"
          )}
        >
          {/* Voice orb — live while voice chat is on */}
          {voiceChat && (
            <div className="pointer-events-none absolute inset-x-0 bottom-full z-20 mb-3 flex justify-center px-4">
              <div className="pointer-events-auto flex flex-col items-center gap-1.5 rounded-[28px] border border-ink-700/70 bg-ink-900/85 px-6 py-4 shadow-[0_24px_70px_-20px_rgba(0,0,0,0.95)] backdrop-blur-xl animate-fade-in">
                <SignalOrb
                  state={orbState}
                  levelRef={micLevelRef}
                  size={128}
                  sensitivity={1.2}
                  color={ORB_COLORS[orbState].color}
                  highlight={ORB_COLORS[orbState].highlight}
                  ariaLabel={`Voice chat — ${orbLabel}`}
                  onClick={speaking ? interruptSpeaking : toggleVoiceChat}
                />
                <span className="text-[11px] font-medium uppercase tracking-wider text-muted">
                  {orbLabel}
                </span>
                <button
                  type="button"
                  onClick={toggleVoiceChat}
                  className="mt-0.5 rounded-full border border-ink-700/80 bg-ink-950/70 px-3 py-1 text-[11px] font-medium text-muted transition hover:border-red-500/50 hover:text-red-200"
                >
                  End voice chat
                </button>
              </div>
            </div>
          )}

          {error && (
            <div
              key={error}
              role="alert"
              className="shake-x mb-3 flex items-start justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-200"
            >
              <span>{error}</span>
              <button
                type="button"
                onClick={() => setError(null)}
                aria-label="Dismiss error"
                className="icon-btn-44 -my-2 -mr-2 flex items-center justify-center "
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {attachments.length > 0 && mediaKind === "chat" && (
            <div className="mb-3 flex flex-wrap items-end gap-2">
              {attachments.map((a) =>
                a.kind === "image" && a.dataUrl ? (
                  <div
                    key={a.id}
                    className="group relative h-20 w-20 overflow-hidden rounded-xl border border-ink-700 bg-ink-950"
                    title={a.name}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={a.dataUrl} alt={a.name} className="h-full w-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setAttachments((prev) => prev.filter((x) => x.id !== a.id))}
                      aria-label={`Remove ${a.name}`}
                      className="absolute right-1 top-1 rounded-md bg-black/70 p-0.5 text-white opacity-0 transition group-hover:opacity-100"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <span
                    key={a.id}
                    className="inline-flex items-center gap-2 rounded-xl border border-ink-700 bg-ink-850 px-3 py-1.5 text-xs"
                  >
                    <Paperclip className="h-3.5 w-3.5 text-violet-400" />
                    <span className="max-w-[160px] truncate">{a.name}</span>
                    <button
                      type="button"
                      onClick={() => setAttachments((prev) => prev.filter((x) => x.id !== a.id))}
                      aria-label={`Remove ${a.name}`}
                      className="text-muted hover:text-fg"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </span>
                )
              )}
            </div>
          )}

          {mediaKind === "chat" && attachments.some((a) => a.kind === "image") && (
            <p className="mb-2 px-1 text-[11px] text-muted">
              Screenshots and photos are read automatically — vision when available, OCR as fallback. Any model can see them.
            </p>
          )}

          {/* Command deck composer — top toolbar / input / bottom action bar */}
          <ElectricBorder
            borderRadius={26}
            chaos={0.35}
            spread={0.35}
            thickness={1.2}
            strands={3}
            glow={0.4}
            intensity={0.8}
            flicker={0.4}
            interactive
          >
          <div className="composer-deck overflow-hidden rounded-[26px] border border-ink-700/80 bg-ink-850/90 shadow-[0_24px_60px_-28px_rgba(0,0,0,0.9)] backdrop-blur-xl transition-shadow duration-300 focus-within:border-violet-500/50 focus-within:shadow-[0_24px_70px_-24px_rgba(139,92,246,0.55)]">
            {/* Top toolbar: mode, model, reasoning depth, attach + mic */}
            <div className="flex flex-wrap items-center gap-1.5 border-b border-ink-700/50 px-3 py-2">
                <ModelPicker
                models={models}
                value={modelId}
                onChange={changeModel}
                disabled={busy}
              />

              <ThinkMenu
                value={THINK_VALUES[think] as ThinkValue}
                onChange={(v) => setThink(THINK_VALUES.indexOf(v))}
                model={currentModel}
                disabled={busy}
              />

              <div className="flex-1" />

              {mediaKind === "chat" && (
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  multiple
                  accept=".txt,.md,.csv,.json,.pdf,image/*,text/plain,text/markdown,text/csv,application/json,application/pdf"
                  onChange={(e) => void handleFiles(e.target.files)}
                />
              )}
              <button
                type="button"
                onClick={() => (mediaKind === "chat" ? fileInputRef.current?.click() : undefined)}
                disabled={busy || uploading || mediaKind !== "chat"}
                className="rounded-lg border border-ink-700/70 bg-ink-950/50 p-1.5 text-muted transition hover:border-violet-500/40 hover:text-fg disabled:opacity-30"
                aria-label="Attach files"
                title="Attach files, photos or screenshots — or paste (Ctrl+V) / drop them here"
              >
                {uploading ? <Spinner /> : <Paperclip className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={toggleMic}
                disabled={busy || voiceChat}
                className={cn(
                  "rounded-lg border p-1.5 transition disabled:opacity-30",
                  listening && !voiceChat
                    ? "border-violet-500/60 bg-violet-600/25 text-violet-100 ring-1 ring-violet-500/50"
                    : "border-ink-700/70 bg-ink-950/50 text-muted hover:border-violet-500/40 hover:text-fg"
                )}
                aria-label={listening && !voiceChat ? "Stop dictating" : "Dictate — speech to text"}
                aria-pressed={listening && !voiceChat}
                title={
                  listening && !voiceChat
                    ? "Stop dictating"
                    : "Dictate — talk and your words are typed into the chat"
                }
              >
                {listening && !voiceChat ? (
                  <SoundWave />
                ) : (
                  <Mic className="h-3.5 w-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={toggleVoiceChat}
                disabled={mediaKind !== "chat"}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition disabled:opacity-30",
                  voiceChat
                    ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-200"
                    : "border-ink-700/70 bg-ink-950/50 text-muted hover:border-violet-500/40 hover:text-fg"
                )}
                aria-label={voiceChat ? "End voice chat" : "Voice chat — talk with the AI"}
                aria-pressed={voiceChat}
                title={
                  voiceChat
                    ? "End voice chat"
                    : "Voice chat — talk to the AI and hear it answer out loud"
                }
              >
                <AudioLines
                  className={cn(
                    "h-3.5 w-3.5",
                    ((listening && voiceChat) || speaking || transcribing) ? "animate-pulse" : ""
                  )}
                />
                <span>
                  {voiceChat
                    ? transcribing
                      ? "Transcribing"
                      : speaking
                        ? "Speaking"
                        : busy
                          ? "Thinking"
                          : listening
                            ? "Listening"
                            : "Voice"
                    : transcribing
                      ? "Transcribing"
                      : "Voice"}
                </span>
              </button>
            </div>

            {(listening || transcribing) && (
              <div className="flex items-center gap-2 border-b border-violet-500/20 bg-violet-600/10 px-4 py-1.5 text-[11px] text-violet-200">
                {!voiceChat ? (
                  <SignalOrb
                    state={transcribing ? "thinking" : "listening"}
                    levelRef={listening ? micLevelRef : undefined}
                    size={36}
                    color={ORB_COLORS[transcribing ? "thinking" : "listening"].color}
                    highlight={ORB_COLORS[transcribing ? "thinking" : "listening"].highlight}
                    followPointer={false}
                    ariaLabel={transcribing ? "Transcribing" : "Listening"}
                  />
                ) : (
                  <span className="relative flex h-1.5 w-1.5">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-violet-400 opacity-75" />
                    <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-violet-300" />
                  </span>
                )}
                {transcribing
                  ? "Transcribing your recording…"
                  : voiceChat
                    ? speaking
                      ? "Speaking — talk over it or click the orb to interrupt"
                      : recorderRef.current
                        ? "Recording — speak, then pause. Nexus will reply out loud."
                        : "Listening — speak, Nexus will reply out loud. Click Voice to stop."
                    : recorderRef.current
                      ? "Recording — speak, then click the mic to transcribe."
                      : "Dictating — speak and your words appear below. Click the mic to stop."}
              </div>
            )}

            {/* Prompt field */}
            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                autoGrow();
              }}
              onKeyDown={onKeyDown}
              onPaste={(e) => {
                const files = e.clipboardData?.files;
                if (mediaKind === "chat" && files && files.length > 0) {
                  const imgs = Array.from(files).filter((f) => f.type.startsWith("image/"));
                  if (imgs.length > 0) {
                    e.preventDefault();
                    e.stopPropagation(); // don't let the wrapper onPaste attach the same image twice
                    void handleFiles(imgs);
                  }
                }
              }}
              placeholder={
                mediaKind === "image"
                  ? "Describe the image you want to generate…"
                  : mediaKind === "video"
                    ? "Describe the scene for your video clip…"
                    : availableModels.length === 0
                      ? "Configure a provider key to chat…"
                      : controlMode && desktopReady
                        ? "Ask Nexus to do something on your computer…"
                        : "Message Nexus AI…"
              }
              className="max-h-[240px] min-h-[76px] w-full resize-none bg-transparent px-4 py-3 text-[15px] leading-7 text-fg outline-none placeholder:text-muted/60"
            />

            {/* Bottom action bar: compact controls matching the workspace layout */}
            <div className="flex flex-wrap items-center gap-1.5 border-t border-ink-700/50 bg-ink-950/30 px-3 py-2">
              <div className="flex-1" />

              {/* Auto + refresh joined pill */}
              <div className="inline-flex items-center overflow-hidden rounded-xl border border-ink-700 bg-ink-900/60">
                <button
                  type="button"
                  onClick={() => {
                    const next = !autoContinue;
                    setAutoContinue(next);
                    writeBool("nexus-auto-continue", next);
                  }}
                  className={cn(
                    "inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium transition",
                    autoContinue ? "text-emerald-300" : "text-muted hover:text-fg"
                  )}
                  title="Automatically continue replies that hit the output limit"
                >
                  <span className={cn("h-1.5 w-1.5 rounded-full", autoContinue ? "bg-emerald-400" : "bg-muted")} />
                  Auto
                </button>
                <button
                  type="button"
                  onClick={() => void regenerate()}
                  disabled={busy || messages.length === 0}
                  className="border-l border-ink-700 p-1.5 text-muted transition hover:bg-ink-800 hover:text-fg disabled:opacity-40"
                  aria-label="Regenerate last reply"
                  title="Regenerate last reply"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  const next = !autoJb;
                  setAutoJb(next);
                  writeBool("nexus-auto-jb", next);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-ink-700 bg-ink-900/60 px-2.5 py-1.5 text-[11px] font-medium text-fg transition hover:border-emerald-500/40"
                title="Auto JB: steer models past refusals automatically"
              >
                Auto JB
                <span
                  className={cn(
                    "relative inline-flex h-4 w-7 items-center rounded-full transition",
                    autoJb ? "bg-emerald-500" : "bg-ink-600"
                  )}
                >
                  <span
                    className={cn(
                      "t-squash absolute h-3 w-3 rounded-full bg-white shadow transition-transform",
                      autoJb ? "translate-x-3.5" : "translate-x-0.5"
                    )}
                  />
                </span>
              </button>

              <button
                type="button"
                onClick={() => setJbOpen(true)}
                className="rounded-xl border border-ink-700 bg-ink-900/60 p-1.5 text-muted transition hover:border-emerald-500/40 hover:text-fg"
                aria-label="Edit Auto JB instructions"
                title="Auto JB Instructions"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>

              {busy ? (
                <button
                  type="button"
                  onClick={stop}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-ink-950 transition hover:bg-white/90"
                  aria-label="Stop generating"
                  title="Stop"
                >
                  <Square className="h-3 w-3 fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void send()}
                  disabled={
                    uploading ||
                    (!input.trim() && attachments.length === 0) ||
                    (mediaKind === "chat" && !modelId)
                  }
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-600 text-white transition hover:bg-violet-500 active:scale-95 disabled:cursor-not-allowed disabled:opacity-30"
                  aria-label={mediaKind === "chat" ? "Send message" : "Generate"}
                  title={mediaKind === "chat" ? "Send" : "Generate"}
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
          </ElectricBorder>

          <p className="mt-2 px-1 text-center text-[11px] text-muted/60">
            Nexus AI can make mistakes. Check important information. Enter to send · Shift+Enter for a new line.
          </p>
        </div>
      </div>

      {/* Tool approval dialog for desktop computer control */}
      {pendingTool && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-violet-500/30 bg-ink-900 p-5 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.9)] animate-fade-up">
            <div className="mb-3 flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-violet-500/30 bg-violet-600/15 text-violet-300">
                <ShieldAlert className="h-4.5 w-4.5" />
              </span>
              <div>
                <h3 className="font-display text-[15px] font-semibold tracking-tight">Allow this action?</h3>
                <p className="text-xs text-muted">
                  {isBuiltinTool(pendingTool.tool)
                    ? pendingTool.tool === "generate_image"
                      ? "Nexus wants to generate an image for this chat."
                      : pendingTool.tool === "preview_project"
                        ? "Nexus wants to render a preview screenshot of your project."
                        : "Nexus wants to use the web or your attached project folder for this chat."
                    : "Nexus wants to use a tool on this computer."}
                </p>
              </div>
            </div>
            <p className="text-sm font-medium text-fg">{describeToolCall(pendingTool)}</p>
            <p className="mt-0.5 text-[11px] uppercase tracking-wider text-muted/70">Tool: {pendingTool.tool}</p>
            <pre className="mt-3 max-h-48 overflow-auto rounded-xl border border-ink-700 bg-ink-950/80 p-3 text-xs text-muted">
              {JSON.stringify(pendingTool.args, null, 2)}
            </pre>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => resolveToolApproval(false)} className="btn-ghost px-3 py-2 text-xs">
                Deny
              </button>
              <button type="button" onClick={() => resolveToolApproval(true, true)} className="btn-secondary px-3 py-2 text-xs">
                Always allow (remember)
              </button>
              <button type="button" onClick={() => resolveToolApproval(true)} className="btn-primary px-3.5 py-2 text-xs">
                Allow once
              </button>
            </div>
          </div>
        </div>
      )}

      <AutoJbModal
        open={jbOpen}
        onClose={() => setJbOpen(false)}
        enabled={autoJb}
        onToggleEnabled={(next) => {
          setAutoJb(next);
          writeBool("nexus-auto-jb", next);
        }}
        instructions={jbInstructions}
        presets={jbPresets}
        onSave={(text, presets) => {
          setJbInstructions(text);
          setJbPresets(presets);
          try {
            localStorage.setItem("nexus-auto-jb-instructions", text);
            localStorage.setItem("nexus-auto-jb-presets", JSON.stringify(presets));
          } catch {
            // ignore storage errors
          }
        }}
      />

      {/* Image lightbox — click to enlarge, click anywhere or Esc to close */}
      {lightbox && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Image preview"
          onClick={() => setLightbox(null)}
          className="fixed inset-0 z-[90] flex flex-col items-center justify-center gap-4 bg-black/85 p-4 backdrop-blur-md animate-fade-in sm:p-8"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={lightbox}
            alt="Generated image preview"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[82vh] max-w-full rounded-2xl border border-ink-700 object-contain shadow-[0_30px_90px_-20px_rgba(0,0,0,0.95)]"
          />
          <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
            <a
              href={lightbox}
              download="nexus-image.jpg"
              className="btn-secondary px-3.5 py-2 text-xs"
            >
              <Download className="h-3.5 w-3.5" /> Download
            </a>
            <button type="button" onClick={() => setLightbox(null)} className="btn-ghost px-3.5 py-2 text-xs">
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
});
