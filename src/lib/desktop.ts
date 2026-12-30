/**
 * Bridge to the Nexus AI Desktop app (Electron preload exposes window.nexusDesktop).
 * On the plain web app this module is inert — desktopReady is false and nothing runs.
 */

export type NexusToolName =
  | "system_info"
  | "list_dir"
  | "read_file"
  | "write_file"
  | "make_dir"
  | "trash_path"
  | "search_files"
  | "run_command"
  | "check_privileges"
  | "run_elevated"
  | "screenshot"
  | "clipboard_read"
  | "clipboard_write"
  | "open_path"
  | "open_app"
  | "install_app"
  | "list_apps"
  | "find_app"
  | "focus_app"
  | "close_app"
  | "list_windows"
  | "open_external"
  | "pick_directory"
  | "pick_file"
  | "processes"
  // Built-in (server-side) tools — work in the web app and the desktop app.
  | "web_search"
  | "web_fetch"
  | "write_project_file"
  | "read_project_file"
  | "list_project_files"
  | "delete_project_file"
  | "search_project_files"
  | "run_project_command"
  | "preview_project"
  | "generate_image";

export interface NexusToolCall {
  tool: NexusToolName;
  args: Record<string, unknown>;
}

export interface NexusDesktopBridge {
  isDesktop: true;
  platform: string;
  versions: { electron: string; chrome: string; node: string };
  invoke(tool: string, args?: Record<string, unknown>): Promise<Record<string, unknown>>;
  window(
    action: "minimize" | "maximize" | "unmaximize" | "close" | "toggle-fullscreen" | "fullscreen" | "state"
  ): Promise<boolean | { maximized?: boolean; fullscreen?: boolean }>;
  /** Opens the system browser at /login?desktop=1 so sign-in hands back via nexus:// */
  openBrowserSignIn?(next?: string): Promise<{ ok: boolean; url?: string; error?: string }>;
  /** Opens the in-app server setup window (change the Nexus server URL). */
  openSetup?(): Promise<boolean>;
  /** Opens a file or folder on this computer with the OS default app (Explorer/browser). */
  openPath?(target: string): Promise<{ ok: boolean; path?: string; error?: string }>;
  /** Saves a cloud project's files to this PC (Documents/Nexus Projects) and opens it. */
  saveProject?(payload: {
    name: string;
    files: { path: string; content: string }[];
    openRel?: string | null;
    open?: boolean;
  }): Promise<{ ok: boolean; path?: string; dir?: string; error?: string }>;
  /** Lists project folders already on this PC (Documents/Nexus Projects/*). */
  listLocalProjects?(): Promise<{
    ok: boolean;
    root?: string;
    projects?: { name: string; files: { path: string; content: string }[] }[];
  }>;
  /** Shows/hides the taskbar "AI is working" progress state and title label. */
  setActivity?(working: boolean, label?: string): Promise<boolean> | void;
  /** Durable account backup (profiles, chats, projects) stored on this PC. */
  backup?: {
    read(email: string): Promise<{ ok: boolean; backup?: unknown; error?: string }>;
    write(email: string, backup: unknown): Promise<{ ok: boolean; error?: string }>;
  };
  /** Persistent task memory (SQLite on this PC with JSON fallback). */
  tasks?: {
    list(): Promise<{ ok: boolean; engine?: string; tasks?: PersistentTask[] }>;
    active(): Promise<{ ok: boolean; engine?: string; task?: PersistentTask | null }>;
    get(id: string): Promise<{ ok: boolean; task?: PersistentTask | null }>;
    save(task: PersistentTask): Promise<{ ok: boolean; task?: PersistentTask; error?: string }>;
    remove(id: string): Promise<{ ok: boolean; removed?: boolean }>;
  };
  /** Windows privilege status and legitimate UAC elevation requests. */
  privilege?: (
    action: "status" | "analyze" | "request",
    payload?: Record<string, unknown>
  ) => Promise<Record<string, unknown>>;
  /** Desktop shell auto-update (electron-updater; installed NSIS builds only). */
  updater?: {
    status(): Promise<DesktopUpdaterResult>;
    check(): Promise<DesktopUpdaterResult>;
    install(): Promise<DesktopUpdaterResult>;
    onStatus(cb: (status: DesktopUpdateStatus) => void): () => void;
  };
  /** Local Ollama runtime (status, explicit model pulls, local chat streaming). */
  ollama?: {
    status(): Promise<OllamaBridgeStatus>;
    pull(tag: string): Promise<{ ok: boolean; tag?: string; started?: boolean; error?: string }>;
    cancelPull(tag: string): Promise<{ ok: boolean }>;
    remove(tag: string): Promise<{ ok: boolean; tag?: string; error?: string }>;
    install(): Promise<{ ok: boolean; installed?: boolean; alreadyInstalled?: boolean; output?: string; error?: string }>;
    startChat(payload: {
      streamId: string;
      tag: string;
      system?: string;
      messages: unknown[];
      maxTokens?: number;
      temperature?: number | null;
    }): Promise<{ ok: boolean; streamId?: string; tag?: string; error?: string }>;
    abortChat(streamId: string): Promise<{ ok: boolean }>;
    onProgress(cb: (p: OllamaProgressEvent) => void): () => void;
    onChat(cb: (evt: OllamaChatEvent) => void): () => void;
  };
}

export interface OllamaProgressEvent {
  tag: string;
  status?: string;
  total?: number;
  completed?: number;
  percent?: number;
  done?: boolean;
  error?: string;
}

export interface OllamaChatEvent {
  streamId: string;
  type: "delta" | "reasoning" | "done" | "error";
  text?: string;
  message?: string;
  finishReason?: string | null;
  aborted?: boolean;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
}

export interface OllamaBridgeStatus {
  ok?: boolean;
  reachable?: boolean;
  version?: string;
  baseUrl?: string;
  error?: string;
  models?: { name: string; sizeBytes: number; modifiedAt?: string; family?: string; parameters?: string; quantization?: string }[];
  hardware?: {
    totalMemGb?: number;
    freeMemGb?: number;
    cpus?: number;
    cpuModel?: string;
    platform?: string;
    gpus?: { name: string; vramGb?: number | null }[];
  };
  source?: string;
}

export type DesktopUpdateState =
  | "idle"
  | "checking"
  | "downloading"
  | "ready"
  | "installing"
  | "error"
  | "unsupported";

export interface DesktopUpdateStatus {
  supported: boolean;
  reason: string | null;
  portable: boolean;
  currentVersion: string;
  state: DesktopUpdateState;
  availableVersion: string | null;
  percent: number | null;
  transferred: number | null;
  total: number | null;
  bytesPerSecond: number | null;
  lastCheckedAt: string | null;
  error: string | null;
  feedUrl: string | null;
  autoDownload: boolean;
}

export interface DesktopUpdaterResult {
  ok: boolean;
  status?: DesktopUpdateStatus;
  available?: boolean | null;
  error?: string;
}

export interface PersistentTask {
  id: string;
  originalRequest: string;
  objective: string;
  completed: string[];
  remaining: string[];
  currentApp: string;
  lastSuccessfulAction: string;
  errors: string[];
  nextPlannedAction: string;
  conversationId?: string;
  projectId?: string;
  status: "active" | "paused" | "completed" | "failed";
  createdAt: string;
  updatedAt: string;
}

declare global {
  interface Window {
    nexusDesktop?: NexusDesktopBridge;
  }
}

const TOOL_LABELS: Record<NexusToolName, string> = {
  system_info: "System information — OS, CPU, memory, screen",
  list_dir: "List a folder on this computer",
  read_file: "Read a file from this computer",
  write_file: "Write a file on this computer",
  make_dir: "Create a folder on this computer",
  trash_path: "Move a file/folder to the recycle bin",
  search_files: "Search for files by name",
  run_command: "Run a shell command on this computer (asks Windows UAC only if admin is required)",
  check_privileges: "Check Windows administrator status and whether an operation needs elevation",
  run_elevated: "Run a command as administrator through the Windows UAC prompt",
  screenshot: "Capture the screen",
  clipboard_read: "Read the clipboard",
  clipboard_write: "Write to the clipboard",
  open_path: "Open a file or folder",
  open_app: "Launch an app on this computer",
  install_app: "Install an app on this computer with winget",
  list_apps: "List installed applications on this computer",
  find_app: "Find where an application is installed",
  focus_app: "Switch to an open application",
  close_app: "Close an application",
  list_windows: "List open windows on this computer",
  open_external: "Open a URL in the browser",
  pick_directory: "Open a folder picker",
  pick_file: "Open a file picker",
  processes: "List running processes",
  web_search: "Search the web",
  web_fetch: "Read a web page",
  write_project_file: "Save a file into the attached project",
  read_project_file: "Read a file from the attached project",
  list_project_files: "List files in the attached project",
  delete_project_file: "Delete a file from the attached project",
  search_project_files: "Search the attached project's files",
  run_project_command: "Run a shell command in the attached project folder",
  preview_project: "Render the project in a browser and screenshot the preview",
  generate_image: "Generate an image and attach it to the chat"
};

const TOOL_NAMES = Object.keys(TOOL_LABELS) as NexusToolName[];

/** Tools executed by the Nexus server (work in the website and the desktop app). */
export const BUILTIN_TOOLS: NexusToolName[] = [
  "web_search",
  "web_fetch",
  "write_project_file",
  "read_project_file",
  "list_project_files",
  "delete_project_file",
  "search_project_files",
  "run_project_command",
  "preview_project",
  "generate_image"
];

export function isBuiltinTool(tool: NexusToolName | string): boolean {
  return (BUILTIN_TOOLS as string[]).includes(tool);
}

/**
 * Cloud projects live on the server. Pull their files down to this PC and open
 * them in Explorer / the default app via the desktop bridge.
 */
export async function syncProjectToDesktop(
  projectId: string,
  fallbackName: string,
  openRel: string | null,
  open = true
): Promise<{ ok: boolean; path?: string; dir?: string; error?: string }> {
  const bridge = typeof window !== "undefined" ? window.nexusDesktop : undefined;
  if (!bridge) return { ok: false, error: "Desktop app required to open files on this PC" };
  const res = await fetch(`/api/projects/${projectId}`);
  if (!res.ok) return { ok: false, error: `Could not read the project (${res.status})` };
  const data = (await res.json().catch(() => ({}))) as {
    project?: { name?: string };
    files?: { path?: string; content?: string | null }[];
  };
  const files = (data.files ?? [])
    .filter((f) => typeof f.path === "string" && typeof f.content === "string")
    .map((f) => ({ path: f.path as string, content: f.content as string }));
  const name = data.project?.name || fallbackName || "project";
  if (bridge.saveProject) {
    return await bridge.saveProject({ name, files, openRel, open });
  }
  // Older desktop builds don't expose nexus:save-project — fall back to the
  // generic tool bridge (write_file / open_path) that every build has.
  try {
    const safeName = name
      .normalize("NFKC")
      .replace(/[\u0000-\u001f<>:"/\\|?*]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60)
      .replace(/[. ]+$/g, "") || "project";
    const sys = await bridge.invoke("system_info", {});
    const home = sys && typeof sys.home === "string" ? sys.home : "";
    if (!home) return { ok: false, error: "Could not resolve your home folder" };
    const sep = bridge.platform === "win32" ? "\\" : "/";
    const dirFull = `${home}${sep}Documents${sep}Nexus Projects${sep}${safeName}`;
    await bridge.invoke("make_dir", { path: dirFull });
    for (const f of files) {
      const rel = f.path.replace(/\\/g, "/").replace(/^\/+/, "");
      if (!rel) continue;
      const parts = rel.split("/").filter(Boolean);
      if (parts.some((p) => p === "." || p === ".." || p.includes(":"))) continue;
      const target = `${dirFull}${sep}${parts.join(sep)}`;
      const written = await bridge.invoke("write_file", { path: target, content: f.content });
      if (!written || written.ok === false) {
        return { ok: false, error: `Could not save ${rel}: ${String(written?.error ?? "unknown error")}` };
      }
    }
    let targetPath = dirFull;
    if (openRel) {
      const relParts = openRel.replace(/\\/g, "/").split("/").filter(Boolean);
      if (relParts.length && !relParts.some((p) => p === "." || p === ".." || p.includes(":"))) {
        const cand = `${dirFull}${sep}${relParts.join(sep)}`;
        const exists = await bridge.invoke("read_file", { path: cand });
        if (exists && exists.ok !== false) targetPath = cand;
      }
    }
    if (!open) {
      return { ok: true, path: dirFull, dir: dirFull };
    }
    const opened = await bridge.invoke("open_path", { path: targetPath });
    const openedPath = opened && typeof opened.path === "string" ? opened.path : targetPath;
    if (!opened || opened.ok === false) {
      return { ok: false, error: String(opened?.error ?? "Could not open the project folder"), dir: dirFull };
    }
    return { ok: true, path: openedPath, dir: dirFull };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not sync the project to this PC" };
  }
}

function isToolName(v: unknown): v is NexusToolName {
  return typeof v === "string" && (TOOL_NAMES as string[]).includes(v);
}

/**
 * Pull the first JSON object out of a tool block, tolerating trailing model
 * noise (e.g. a leaked "</rfl:parameter>" tag or missing closing fence).
 */
function extractToolJson(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  try {
    const whole = JSON.parse(trimmed);
    if (whole && typeof whole === "object" && !Array.isArray(whole)) return whole as Record<string, unknown>;
  } catch {
    // fall through to balanced-brace scan
  }
  const start = trimmed.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let escaped = false;
  for (let i = start; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        try {
          const parsed = JSON.parse(trimmed.slice(start, i + 1));
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
        } catch {
          return null;
        }
        return null;
      }
    }
  }
  return null;
}

/** Pull the last valid ```nexus-tool JSON block out of an assistant reply. */
export function parseNexusToolCall(text: string): NexusToolCall | null {
  if (!text) return null;
  let found: NexusToolCall | null = null;
  const accept = (raw: string) => {
    const parsed = extractToolJson(raw);
    if (!parsed) return;
    const tool = parsed.tool ?? parsed.name;
    if (!isToolName(tool)) return;
    const rawArgs = parsed.args ?? parsed.arguments ?? {};
    const args = rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs) ? (rawArgs as Record<string, unknown>) : {};
    found = { tool, args };
  };
  // Closing fence is optional — some models stop after the JSON payload.
  const re = /```nexus-tool[^\n]*\r?\n([\s\S]*?)(?:```|$)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) accept(match[1]);
  // Nemotron / native tool-call format leaked as plain text: <|tool_call:start|>{...}<|tool_call:end|>
  const nativeRe = /<\|tool_call:start\|>([\s\S]*?)(?:<\|tool_call:end\|>|$)/g;
  while ((match = nativeRe.exec(text)) !== null) accept(match[1]);
  // Bare trailing JSON tool object (e.g. {"tool":"run_command","args":{...}})
  if (!found) {
    const bare = text.match(/\{\s*"(?:tool|name)"\s*:\s*"(?:[a-z_]+)"[\s\S]*\}/i);
    if (bare) accept(bare[0]);
  }
  return found;
}

/**
 * Remove ```nexus-tool JSON blocks from a reply so the raw tool payload never
 * shows in the chat bubble (the tool activity card already shows the action).
 * Also hides an unterminated block while it is still streaming in.
 */
export function stripToolBlocks(text: string): string {
  if (!text) return "";
  return text
    .replace(/```nexus-tool[^\n]*\r?\n[\s\S]*?```\r?\n?/g, "")
    .replace(/```nexus-tool[^\n]*\r?\n[\s\S]*$/, "")
    .replace(/<\|tool_call:start\|>[\s\S]*?(?:<\|tool_call:end\|>|$)/g, "")
    .replace(/<\|[a-z_]+:\w+\|>/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd();
}

export function describeToolCall(call: NexusToolCall): string {
  return TOOL_LABELS[call.tool] ?? call.tool;
}

/** Common friendly site names → real URLs. */
const SITE_URLS: Record<string, string> = {
  google: "https://www.google.com",
  youtube: "https://www.youtube.com",
  github: "https://github.com",
  gmail: "https://mail.google.com",
  drive: "https://drive.google.com",
  maps: "https://maps.google.com",
  calendar: "https://calendar.google.com",
  chatgpt: "https://chatgpt.com",
  twitter: "https://x.com",
  x: "https://x.com",
  reddit: "https://www.reddit.com",
  wikipedia: "https://www.wikipedia.org",
  amazon: "https://www.amazon.com",
  netflix: "https://www.netflix.com",
  spotify: "https://open.spotify.com",
  facebook: "https://www.facebook.com",
  instagram: "https://www.instagram.com",
  discord: "https://discord.com/app",
  twitch: "https://www.twitch.tv",
  linkedin: "https://www.linkedin.com",
  stackoverflow: "https://stackoverflow.com",
  roblox: "https://www.roblox.com",
  tiktok: "https://www.tiktok.com",
  whatsapp: "https://web.whatsapp.com"
};

/** Friendly app names for the open_app tool. */
const APP_ALIASES: Record<string, string> = {
  notepad: "notepad",
  "note pad": "notepad",
  calculator: "calc",
  calc: "calc",
  paint: "mspaint",
  "ms paint": "mspaint",
  cmd: "cmd",
  "command prompt": "cmd",
  powershell: "powershell",
  terminal: "wt",
  "windows terminal": "wt",
  explorer: "explorer",
  "file explorer": "explorer",
  "task manager": "taskmgr",
  settings: "ms-settings:",
  "windows settings": "ms-settings:",
  chrome: "chrome",
  "google chrome": "chrome",
  edge: "msedge",
  "microsoft edge": "msedge",
  firefox: "firefox",
  brave: "brave",
  spotify: "spotify",
  discord: "discord",
  vscode: "code",
  "vs code": "code",
  "visual studio code": "code",
  steam: "steam",
  fortnite: "fortnite",
  "epic games": "epic games launcher",
  "epic games launcher": "epic games launcher",
  epic: "epic games launcher",
  roblox: "roblox",
  minecraft: "minecraft",
  obs: "obs",
  "obs studio": "obs",
  valorant: "valorant"
};

/** Context for the attached project file — lets direct commands open its files/folder. */
export interface ProjectContext {
  id: string;
  name: string;
  /** Absolute folder path on the local machine (from /api/projects/[id]). */
  dir?: string | null;
  /** Relative file paths saved in the project. */
  files: string[];
}

function joinProjectPath(dir: string, rel: string): string {
  const cleanDir = dir.replace(/[\\/]+$/, "");
  if (!rel) return cleanDir;
  const sep = cleanDir.includes("\\") && !cleanDir.includes("/") ? "\\" : "/";
  return `${cleanDir}${sep}${rel.split("/").join(sep)}`;
}

function pickHtmlEntry(files: string[]): string | null {
  const htmls = files.filter((f) => /\.html?$/i.test(f));
  if (htmls.length === 0) return null;
  const rootIndex = htmls.find((f) => f.toLowerCase() === "index.html" || f.toLowerCase() === "index.htm");
  if (rootIndex) return rootIndex;
  return [...htmls].sort((a, b) => {
    const da = a.split("/").length;
    const db = b.split("/").length;
    return da !== db ? da - db : a.localeCompare(b);
  })[0];
}

/** Split "Roblox and Nexus" / "roblox, nexus" into clean app names. */
export function splitAppNameList(raw: string | undefined): string[] {
  if (!raw) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const piece of raw.split(/\s*(?:,|&|\band\b)\s*/i)) {
    const name = piece
      .trim()
      .replace(/\s+/g, " ")
      .replace(/^(?:the|my)\s+/i, "")
      .replace(/\s+(?:apps?|applications?|programs?|windows?)$/i, "")
      .replace(/\s+(?:please|too|as well)$/i, "")
      .trim();
    if (!name || name.length > 60 || !/^[a-z0-9 ._+&-]+$/i.test(name)) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
    if (out.length >= 20) break;
  }
  return out;
}

/**
 * "close everything except Roblox and Nexus" / "close all apps but X, Y" → one
 * close_app call with name "everything" and the kept apps in `except`. Matched
 * before any "and" split so kept apps (Nexus included) are never close targets.
 */
export function parseCloseAllCommand(raw: string): NexusToolCall | null {
  const text = String(raw || "")
    .trim()
    .replace(/[.!?]+$/, "")
    .replace(/\s+/g, " ")
    .toLowerCase();
  if (!text) return null;
  const match = text.match(
    /^(?:please\s+)?(?:close|quit|exit|kill|shut(?:\s+down)?|end|stop)\s+(?:down\s+)?(?:everything|every\s+(?:open\s+)?(?:app|application|program|window)|all(?:\s+of)?(?:\s+(?:the\s+|my\s+)?(?:open\s+)?(?:apps?|applications?|programs?|windows?))?)(?:\s*,?\s+(?:(?:except|excluding|exclude)(?:\s+for)?|but|besides|other\s+than|apart\s+from|save(?:\s+for)?)\s+(.+))?$/
  );
  if (!match) return null;
  const except = splitAppNameList(match[1]);
  return { tool: "close_app", args: except.length ? { name: "everything", except } : { name: "everything" } };
}

/**
 * Deterministic parser for simple "do it on my computer" commands.
 * Models on the free relay sometimes refuse computer control, so basic actions
 * like "open google" or "take a screenshot" are executed directly by the app.
 * When a project is attached, "open the file" / "open the folder" / "open index.html"
 * resolve to the real project files.
 */
export function parseDirectDesktopCommand(
  raw: string,
  project?: ProjectContext | null,
  lastApp?: string | null
): NexusToolCall | null {
  const text = raw.trim().replace(/[.!?]+$/, "");
  if (!text) return null;
  const lower = text.toLowerCase().replace(/\s+/g, " ");

  if (project && project.dir) {
    const dir = project.dir;
    const files = project.files ?? [];
    const openFile = (rel: string | null): NexusToolCall =>
      rel
        ? { tool: "open_path", args: { path: joinProjectPath(dir, rel), rel } }
        : { tool: "open_path", args: { path: dir, rel: "" } };
    const entry = pickHtmlEntry(files);
    const t = lower.replace(/^please\s+/, "").replace(/\s+/g, " ").trim();

    // Asking for a picture / preview / screenshot of the project → render it and show it.
    const shotAsk =
      /^(?:(?:can you|could you|can u|could u|give|send|show|make|take|get)(?: me)? (?:a |an )?)?(?:pic|pics|picture|photo|screenshot|screen ?shot|preview|snapshot)(?: of (?:it|this|that|the (?:project|site|website|web ?page|page|app|application|file|preview|design)))?[\\/!.?]*$/;
    const previewVerb =
      /^(?:(?:show|send|give|make)(?: me)?(?: a)? (?:preview|screenshot|picture|pic)(?: of)? )?(?:preview|render|screenshot)(?: it| this| that| the (?:project|site|website|page|app|file))?(?: for me)?$/;
    if (shotAsk.test(t) || previewVerb.test(t)) {
      return { tool: "preview_project", args: entry ? { path: entry } : {} };
    }

    // Open the project folder in Explorer / Finder
    const folderRe1 =
      /^(open|show|reveal|view)( me)?( the| my)?( project| source)?( folder| directory| dir| files| explorer| file explorer)( again)?$/;
    const folderRe2 = /^(show|reveal|open)( it| this| that| the project| the folder| the project folder)? in (file )?explorer$/;
    if (folderRe1.test(t) || folderRe2.test(t)) {
      return openFile(null);
    }

    // A specific file in the project mentioned by full path or basename
    const verbMatch = t.match(/^(open|show|view|preview|run|launch|start|display)\b(.*)$/);
    if (verbMatch) {
      const rest = verbMatch[2].trim();
      const wanted = rest
        .replace(/^(me|up)\s+/, "")
        .replace(/^(the|my|a)\s+/, "")
        .replace(/\b(file|project file)\b/g, "")
        .replace(/\b(in|with)\b.*$/, "")
        .replace(/[\s"'`]+/g, "")
        .toLowerCase();
      if (wanted) {
        const hit =
          files.find((f) => f.toLowerCase() === wanted) ??
          files.find((f) => f.toLowerCase().endsWith("/" + wanted)) ??
          files.find((f) => (f.toLowerCase().split("/").pop() ?? "") === wanted);
        if (hit) return openFile(hit);
      }
    }

    // Generic "open the file" / "open it" / "preview the site" / "run the app" / "open in browser"
    const entryRe1 =
      /^(open|view|show|preview|launch|run|start|display)( me)?( the| my)?( project)?( file| files| site| website| web ?page| page| app| application| project| preview| landing page| index(\\.html)?| html| html file| it)( in( the)? (browser|chrome|edge|firefox))?$/;
    const entryRe2 = /^(open|run|launch|preview)( it| the file| the project| the site| the app| the page| the website| this| that)( in( the)? (browser|chrome|edge|firefox))?$/;
    const entryRe3 = /^(preview( it)?|open in( the)? (browser|chrome|edge|firefox))$/;
    if (entryRe1.test(t) || entryRe2.test(t) || entryRe3.test(t)) {
      return openFile(entry ?? null);
    }
  }

  // Screenshot
  if (/^(take )?(a )?screenshot$/.test(lower) || /^capture (the )?screen(shot)?$/.test(lower)) {
    return { tool: "screenshot", args: {} };
  }

  // Web search: "search the web for X", "google X", "look up X online"
  const searchMatch = text.match(
    /^(?:search|look ?up|find|google)(?: the)?(?: web| internet| online)?(?: for)?\s+(.+)$/i
  );
  if (searchMatch) {
    const query = searchMatch[1].trim().replace(/^["']|["']$/g, "");
    if (query.length >= 2 && !/^https?:\/\//i.test(query)) {
      return { tool: "web_search", args: { query } };
    }
  }

  // List folders
  if (/^(list|show)( me)? (my )?(home )?(folder|files|directory|dir)$/.test(lower)) {
    return { tool: "list_dir", args: { path: "~" } };
  }
  if (/^(list|show)( me)? (the )?(desktop|documents|downloads)( folder| files)?$/.test(lower)) {
    const map: Record<string, string> = { desktop: "Desktop", documents: "Documents", downloads: "Downloads" };
    const which = lower.match(/(desktop|documents|downloads)/)?.[1] ?? "desktop";
    return { tool: "list_dir", args: { path: `~/${map[which]}` } };
  }

  // Run a shell command: "run <command>"
  const runMatch = text.match(/^(?:run|execute)(?: command| this)?\s*:?\s+(.+)$/i);
  if (runMatch) {
    return { tool: "run_command", args: { command: runMatch[1] } };
  }

  // Trailing conversational filler is never part of an app name.
  const stripTail = (s: string) =>
    s.replace(/\s+(?:then|now|please|for me|too|as well|right now)$/i, "").trim();

  // "install virtualbox" / "download and install X" → winget install on the desktop.
  const installMatch = lower.match(/^(?:please\s+)?(?:download\s+(?:and\s+)?)?install\s+(?:the\s+)?(.+)$/);
  if (installMatch) {
    let name = stripTail(installMatch[1].trim());
    if (/^(?:it|that|this|the app|the program|the game)$/i.test(name)) {
      if (!lastApp) return null;
      name = lastApp;
    }
    if (name && /^[a-z0-9 ._+&:-]+$/i.test(name) && name.length <= 60) {
      return { tool: "install_app", args: { name } };
    }
  }

  // "open it" / "launch it then" / "open that up" — a pronoun means the app we
  // just installed or opened, never an app literally named "it then".
  if (
    /^(?:open|launch|start|run|show)\s+(?:it|that|this|the app|the program|the game)(?:\s+(?:up|then|now|please|for me))*$/.test(
      lower
    )
  ) {
    return lastApp ? { tool: "open_app", args: { name: lastApp } } : null;
  }

  // Open a well-known folder on this PC (Downloads, Documents, Desktop, home).
  const folderOpen = lower.match(
    /^(?:open|show)(?:\s+me)?(?:\s+(?:the|my))?\s+(downloads|documents|desktop|home|pictures|videos|music)(?:\s+(?:folder|directory|dir))?$/
  );
  if (folderOpen) {
    const which = folderOpen[1];
    const rel = which === "home" ? "~" : `~/${which.charAt(0).toUpperCase()}${which.slice(1)}`;
    return { tool: "open_path", args: { path: rel } };
  }

  // Close every open app (optionally keeping some): "close everything except roblox and nexus".
  const closeAll = parseCloseAllCommand(text);
  if (closeAll) return closeAll;

  // Close an app: "close discord", "close chrome and discord".
  const closeMatch = lower.match(/^(?:close|quit|exit|kill)\s+(?:the\s+)?(?:(?:app|application|program|window)\s+)?([a-z0-9 ._+&-]+)$/);
  if (closeMatch) {
    const target = stripTail(closeMatch[1].trim().replace(/^(my|the)\s+/, ""));
    if (target && /^[a-z0-9 ._+&-]+$/i.test(target) && target.length <= 60) {
      return { tool: "close_app", args: { name: target } };
    }
  }

  // Switch to an open app: "switch to discord", "focus chrome".
  const focusMatch = lower.match(/^(?:switch\s+to|focus(?:\s+on)?|bring\s+up)\s+(?:the\s+)?([a-z0-9 ._+&-]+)$/);
  if (focusMatch) {
    const target = stripTail(focusMatch[1].trim().replace(/^(my|the)\s+/, ""));
    if (target && /^[a-z0-9 ._+&-]+$/i.test(target) && target.length <= 60) {
      return { tool: "focus_app", args: { name: target } };
    }
  }

  // Find where an app is installed: "find chrome", "where is discord installed".
  const findAppMatch = lower.match(
    /^(?:find|locate|where\s+is)\s+(?:the\s+)?(?:(?:app|application|program)\s+)?([a-z0-9 ._+&-]+?)(?:\s+(?:installed|on\s+my\s+(?:pc|computer)))?$/
  );
  if (findAppMatch) {
    const target = stripTail(findAppMatch[1].trim());
    if (target && !/^[a-z0-9 ._+&-]+$/i.test(target) === false && target.length <= 60) {
      if (/^(?:my\s+)?(?:files?|folder|downloads)$/.test(target)) {
        // "find my files" → list downloads/home rather than treating it as an app.
        return { tool: "list_dir", args: { path: "~" } };
      }
      return { tool: "find_app", args: { name: target } };
    }
  }

  // List installed apps / running windows.
  if (/^(?:list|show)(?:\s+me)?\s+(?:my\s+)?(?:installed\s+)?apps(?:\s+installed)?$/.test(lower)) {
    return { tool: "list_apps", args: {} };
  }
  if (/^(?:what(?:'s|\s+is|\s+are)\s+(?:running|open)|(?:list|show)(?:\s+me)?\s+(?:the\s+)?(?:running\s+apps|open\s+windows|running\s+applications))$/.test(lower)) {
    return { tool: "list_windows", args: {} };
  }

  // Open a URL / site
  const openMatch = lower.match(/^(?:open|launch|visit|go to|start)\s+(?:up\s+)?(?:the\s+)?(.+?)(?:\s+(?:app|application|website|site|page))?$/);
  if (openMatch) {
    let target = openMatch[1].trim();
    target = stripTail(target.replace(/^(my|the)\s+/, ""));
    if (/^(?:it|that|this|the app|the program|the game)$/i.test(target)) {
      return lastApp ? { tool: "open_app", args: { name: lastApp } } : null;
    }

    // Native apps win over web shortcuts: "open discord" / "open spotify" /
    // "open roblox" launch the installed application, not the website.
    const app = APP_ALIASES[target];
    if (app) return { tool: "open_app", args: { name: app } };

    const mapped = SITE_URLS[target];
    if (mapped) return { tool: "open_external", args: { url: mapped } };

    // Looks like a URL or domain → open in browser.
    if (/^https?:\/\//i.test(target)) return { tool: "open_external", args: { url: target } };
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(target)) {
      return { tool: "open_external", args: { url: `https://${target}` } };
    }

    // "open discord and chrome" / "open chrome, notepad" is a multi-action
    // request — never treat the whole phrase as one app name. Let
    // parseDirectDesktopCommands split it into one call per app.
    if (/[,]|\b(?:and|then)\b/i.test(target)) return null;

    // Anything else with a plain app/game name ("fortnite", "epic games launcher",
    // "counter strike 2") → let the desktop launcher resolve it against Start Menu,
    // registry, PATH and installed programs.
    if (/^[a-z0-9 ._+&:-]+$/i.test(target) && target.length <= 60) {
      return { tool: "open_app", args: { name: target } };
    }
  }

  return null;
}

/**
 * Parse a message that asks for several actions in one go, e.g.
 * "Open Discord and Chrome." / "Open chrome, then notepad" /
 * "Close discord and steam". Returns one call per action, or an empty list.
 */
export function parseDirectDesktopCommands(
  raw: string,
  project?: ProjectContext | null,
  lastApp?: string | null
): NexusToolCall[] {
  const text = raw.trim().replace(/[.!?]+$/, "");
  if (!text) return [];

  // Close-all requests are one command — "close everything except Roblox and
  // Nexus" must never split on "and" into "close everything except Roblox" and
  // a second call that closes Nexus itself.
  const closeAllWhole = parseCloseAllCommand(text);
  if (closeAllWhole) return [closeAllWhole];

  // Try the multi-action split FIRST: "Open Discord and Chrome" must become
  // two open_app calls, not one app literally named "discord and chrome".
  const parts = text
    .split(/\s*(?:,|\band\b|\bthen\b)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);
  const firstVerb = parts.length >= 2 ? parts[0].match(/^([a-z]+)\b/i)?.[1]?.toLowerCase() ?? "" : "";
  const openBatch = /^(?:open|launch|start|visit|go)$/.test(firstVerb);
  const closeBatch = /^(?:close|quit|exit|kill)$/.test(firstVerb);
  const focusBatch = /^(?:focus|switch|find|locate)$/.test(firstVerb);
  if (parts.length >= 2 && (openBatch || closeBatch || focusBatch)) {
    const callList: NexusToolCall[] = [];
    let inheritedApp = lastApp ?? null;
    let valid = true;
    // A later fragment starting with one of these words is a new command, not
    // another app name ("open chrome then search for cats" → not a batch).
    const OTHER_COMMAND_START =
      /^(?:search|look|google|take|make|write|create|run|execute|play|show|list|tell|send|type|press|click|set|download|install|screenshot|capture|print|read|delete|remove|remember|remind)\b/i;
    for (let i = 0; i < parts.length; i++) {
      let part = parts[i];
      const startsWithVerb = /^(?:open|launch|start|run|close|quit|exit|kill|focus|switch|find|visit|go)\b/i.test(part);
      if (!startsWithVerb) {
        if (i > 0 && OTHER_COMMAND_START.test(part)) {
          valid = false;
          break;
        }
        if (openBatch) {
          part = `${firstVerb === "go" ? "open" : firstVerb} ${part}`;
        } else if (closeBatch) {
          part = `${firstVerb} ${part}`;
        } else {
          valid = false;
          break;
        }
      } else if (i > 0) {
        const verb = (part.match(/^([a-z]+)/i)?.[1] ?? "").toLowerCase();
        const compatible =
          (openBatch && /^(?:open|launch|start|visit|go)$/.test(verb)) ||
          (closeBatch && /^(?:close|quit|exit|kill)$/.test(verb)) ||
          (focusBatch && /^(?:focus|switch|find|locate)$/.test(verb));
        if (!compatible) {
          valid = false;
          break;
        }
      }
      const call = parseDirectDesktopCommand(part, project, inheritedApp);
      if (!call) {
        valid = false;
        break;
      }
      if ((call.tool === "open_app" || call.tool === "install_app") && typeof call.args.name === "string") {
        inheritedApp = call.args.name;
      }
      callList.push(call);
    }
    if (valid && callList.length >= 2) return callList;
  }

  const whole = parseDirectDesktopCommand(raw, project, lastApp);
  return whole ? [whole] : [];
}

/** Turn a direct desktop tool result into readable assistant text. */
export function summarizeDesktopResult(call: NexusToolCall, res: Record<string, unknown>): string {
  if (!res || res.ok !== true) {
    return `That didn't work: ${String(res?.error ?? "unknown error")}`;
  }
  switch (call.tool) {
    case "open_external":
      return `Opened ${String(res.url)} in your browser.`;
    case "open_path": {
      const target = String(res.opened ?? res.path ?? call.args.path ?? "");
      if (res.kind === "folder" || String(call.args.rel ?? "x") === "") {
        return `Opened the project folder in Explorer: ${target}`;
      }
      return `Opened ${target} on your computer.`;
    }
    case "open_app": {
      const label = String(res.name ?? call.args.name ?? "app");
      if (res.verified === false) {
        return `I asked Windows to open ${label}, but couldn't confirm it actually started${
          typeof res.note === "string" && res.note ? ` — ${res.note}` : "."
        }`;
      }
      return `Launched ${label}${res.process ? ` (${String(res.process)})` : ""}.`;
    }
    case "list_apps": {
      const apps = Array.isArray(res.apps) ? (res.apps as { name?: string }[]) : [];
      const lines = apps.slice(0, 80).map((a) => `- ${String(a.name ?? "")}`);
      return `Installed applications (${String(res.count ?? apps.length)}):\n${lines.join("\n") || "(none found)"}`;
    }
    case "find_app": {
      const name = String(res.name ?? call.args.name ?? "app");
      return `Found ${name} — ${String(res.target ?? "unknown location")} (via ${String(res.resolvedVia ?? "unknown")}).`;
    }
    case "focus_app": {
      return `Switched to ${String(res.name ?? call.args.name ?? "app")}${
        typeof res.window === "string" && res.window ? ` ("${res.window}")` : ""
      }.`;
    }
    case "close_app": {
      if (res.mode === "all") {
        const closed = Array.isArray(res.closedApps) ? (res.closedApps as { process?: string; title?: string }[]) : [];
        const kept = Array.isArray(res.keptOpen) ? (res.keptOpen as unknown[]).map(String) : [];
        const failed = Array.isArray(res.failed) ? (res.failed as { name?: string }[]).map((f) => String(f.name || "app")) : [];
        const names = [...new Set(closed.map((a) => String(a.process || a.title || "app")).filter(Boolean))];
        const closedText = names.length
          ? `Closed ${names.length} app${names.length === 1 ? "" : "s"}: ${names.slice(0, 12).join(", ")}${names.length > 12 ? "…" : ""}.`
          : "Nothing else was open to close.";
        const keptText = kept.length ? ` Kept ${kept.join(", ")} open.` : "";
        const failedText = failed.length ? ` Couldn't close: ${failed.join(", ")}.` : "";
        return `${closedText}${keptText}${failedText}`;
      }
      return `Closed ${String(res.name ?? call.args.name ?? "app")}.`;
    }
    case "list_windows": {
      const windows = Array.isArray(res.windows) ? (res.windows as { process?: string; title?: string }[]) : [];
      const lines = windows
        .slice(0, 50)
        .map((w) => `- ${String(w.title || w.process || "window")}${w.process ? ` [${String(w.process)}]` : ""}`);
      return `Open windows (${String(res.count ?? windows.length)}):\n${lines.join("\n") || "(none)"}`;
    }
    case "install_app": {
      const label = String(res.name ?? call.args.name ?? "app");
      const elev = res.elevated === true ? " (elevated after UAC approval)" : "";
      return `Installed ${label}${res.id ? ` (${String(res.id)})` : ""}${elev}.`;
    }
    case "check_privileges": {
      const admin = res.isAdmin === true;
      const lines = [`Current process: ${admin ? "elevated (Administrator)" : "standard user (not elevated)"}.`];
      const cmd = res.commandAnalysis as { requiresAdmin?: boolean; reason?: string } | undefined;
      if (cmd) lines.push(`Command: ${cmd.requiresAdmin ? `needs admin — ${cmd.reason}` : "does not need admin"}`);
      const app = res.appAnalysis as { requiresAdmin?: boolean; reason?: string } | undefined;
      if (app) lines.push(`App: ${app.requiresAdmin ? `needs admin — ${app.reason}` : "does not need admin"}`);
      return lines.join(" ");
    }
    case "run_elevated": {
      const elev = res.elevated === true ? " with administrator rights (UAC approved)" : "";
      return `Ran \`${String(call.args.command ?? "")}\`${elev}: exit ${String(res.exitCode ?? "?")}.`;
    }
    case "screenshot":
      return "Captured your screen.";
    case "preview_project":
      return "Rendered a preview screenshot of the project.";
    case "list_dir": {
      const entries = Array.isArray(res.entries) ? (res.entries as { name: string; type: string }[]) : [];
      const lines = entries.slice(0, 200).map((e) => `${e.type === "dir" ? "[dir]" : "[file]"} ${e.name}`);
      return `Contents of ${String(res.path)}:\n\n${lines.join("\n") || "(empty)"}`;
    }
    case "run_command": {
      const out = String(res.stdout ?? "").trim();
      const err = String(res.stderr ?? "").trim();
      const code = res.exitCode ?? 0;
      return `Command finished (exit ${String(code)}).${out ? `\n\n${out}` : ""}${err ? `\n\nstderr:\n${err}` : ""}`;
    }
    case "web_search": {
      const results = Array.isArray(res.results)
        ? (res.results as { title?: string; url?: string; snippet?: string }[])
        : [];
      if (results.length === 0) return `No web results found for "${String(call.args.query ?? "")}".`;
      const lines = results.slice(0, 8).map(
        (r, i) => `${i + 1}. ${r.title ?? "Untitled"}\n   ${r.url ?? ""}${r.snippet ? `\n   ${r.snippet}` : ""}`
      );
      return `Web results for "${String(res.query ?? call.args.query ?? "")}":\n\n${lines.join("\n\n")}`;
    }
    case "web_fetch": {
      const title = typeof res.title === "string" && res.title ? `${res.title}\n` : "";
      const text = String(res.text ?? "").trim();
      return `Fetched ${String(res.url ?? call.args.url ?? "")}:\n${title}${text || "(no readable text)"}`;
    }
    case "write_project_file":
      return `Saved ${String(res.path ?? call.args.path ?? "file")} (${String(res.size ?? 0)} bytes) to the project folder.`;
    case "read_project_file":
      return `Contents of ${String(res.path ?? call.args.path ?? "file")}:\n\n${String(res.text ?? "")}`;
    case "list_project_files": {
      const files = Array.isArray(res.files) ? (res.files as string[]) : [];
      return files.length ? `Project files:\n${files.map((f) => `- ${f}`).join("\n")}` : "The project folder has no files yet.";
    }
    case "delete_project_file":
      return `Deleted ${String(res.path ?? call.args.path ?? "file")} from the project folder.`;
    case "search_project_files": {
      const matches = Array.isArray(res.matches)
        ? (res.matches as { path: string; line?: number; text: string }[])
        : [];
      if (matches.length === 0) return `No matches for "${String(res.query ?? call.args.query ?? "")}".`;
      const lines = matches
        .slice(0, 40)
        .map((m) => `${m.path}${m.line ? `:${m.line}` : ""} — ${m.text}`);
      return `Matches for "${String(res.query ?? call.args.query ?? "")}":\n${lines.join("\n")}`;
    }
    case "run_project_command": {
      const out = String(res.stdout ?? "").trim();
      const err = String(res.stderr ?? "").trim();
      const code = res.exitCode ?? 0;
      return `Command finished (exit ${String(code)}).${out ? `\n\n${out}` : ""}${err ? `\n\nstderr:\n${err}` : ""}`;
    }
    case "generate_image": {
      const count = Array.isArray(res.images) ? (res.images as string[]).length : 0;
      return `Generated ${count || 1} image${count === 1 ? "" : "s"} for: ${String(res.prompt ?? call.args.prompt ?? "")}`;
    }
    default:
      return `Done: ${JSON.stringify(res).slice(0, 800)}`;
  }
}

/** Execute a tool through the desktop bridge. Always returns a string for the model. */
export async function executeDesktopTool(call: NexusToolCall): Promise<string> {
  const bridge = typeof window !== "undefined" ? window.nexusDesktop : undefined;
  if (!bridge?.isDesktop) return "Desktop bridge is not available. Ask the user to open the desktop app.";
  try {
    const res = await bridge.invoke(call.tool, call.args);
    const json = JSON.stringify(res, null, 2);
    return json.length > 16000 ? json.slice(0, 16000) + "\n…[truncated]" : json;
  } catch (err) {
    return JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) });
  }
}
