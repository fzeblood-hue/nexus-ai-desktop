"use strict";

const { app, BrowserWindow, ipcMain, dialog, shell, clipboard, desktopCapturer, screen, session } = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");
const { execFile, spawn } = require("child_process");

const DEFAULT_APP_URL = "https://nexus-ai-desktop.onrender.com";
const PROTOCOL = "nexus";
const MAX_READ_BYTES = 2 * 1024 * 1024;
const MAX_LIST_ENTRIES = 2000;
const MAX_SEARCH_RESULTS = 200;
const MAX_SEARCH_DEPTH = 4;
const MAX_COMMAND_OUTPUT = 1024 * 1024;
const DEFAULT_COMMAND_TIMEOUT = 60000;
const SKIP_DIRS = new Set(["node_modules", ".git", "$Recycle.Bin", "System Volume Information", "Windows", "Program Files", "Program Files (x86)", "AppData"]);

/* ------------------------------------------------------------------ */
/* Config                                                              */
/* ------------------------------------------------------------------ */

function configFile() {
  return path.join(app.getPath("userData"), "nexus-desktop.json");
}

function readConfig() {
  try {
    const file = configFile();
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    // ignore malformed config
  }
  return {};
}

function writeConfig(cfg) {
  const file = configFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const merged = { ...readConfig(), ...cfg };
  fs.writeFileSync(file, JSON.stringify(merged, null, 2), "utf8");
  return merged;
}

function normalizeUrl(raw) {
  if (typeof raw !== "string") return null;
  let candidate = raw.trim();
  if (!candidate) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) candidate = "http://" + candidate;
  try {
    const u = new URL(candidate);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (!u.hostname) return null;
    const pathname = u.pathname.replace(/\/+$/, "");
    return `${u.origin}${pathname}`;
  } catch {
    return null;
  }
}

function resolveAppUrl() {
  const cfg = readConfig();
  return normalizeUrl(process.env.NEXUS_APP_URL || cfg.appUrl || DEFAULT_APP_URL) || DEFAULT_APP_URL;
}

function hasSavedServer() {
  return Boolean(process.env.NEXUS_APP_URL || readConfig().appUrl);
}

function iconPath(name) {
  const p = path.join(__dirname, "build", name);
  return fs.existsSync(p) ? p : undefined;
}

/* ------------------------------------------------------------------ */
/* Windows                                                             */
/* ------------------------------------------------------------------ */

let mainWindow = null;
let setupWindow = null;
let pendingDeepLink = null;

function createMainWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    return mainWindow;
  }

  const appUrl = resolveAppUrl();
  const appOrigin = new URL(appUrl).origin;

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: "#07060b",
    title: "Nexus AI Desktop",
    icon: iconPath("icon.png"),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: true,
      spellcheck: true
    }
  });

  mainWindow.once("ready-to-show", () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.show();
  });

  // Start on the dashboard — never the marketing / download page.
  mainWindow.loadURL(`${appUrl}/dashboard`).catch(() => showOfflinePage(appUrl));

  mainWindow.webContents.on("did-fail-load", (_e, errorCode, _desc, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return; // -3 = navigations aborted (normal)
    if (validatedURL && validatedURL.startsWith("data:")) return;
    showOfflinePage(resolveAppUrl());
  });

  // Anything that tries to leave the Nexus server opens in the system browser.
  // The download page is web-only — inside the app it redirects to the dashboard.
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!/^https?:\/\//i.test(url)) return;
    try {
      const parsed = new URL(url);
      if (parsed.origin === appOrigin) {
        if (parsed.pathname === "/download" || parsed.pathname.startsWith("/download/")) {
          event.preventDefault();
          mainWindow.loadURL(`${appOrigin}/dashboard`).catch(() => {});
        }
        return;
      }
    } catch {
      return;
    }
    event.preventDefault();
    void shell.openExternal(url);
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http://") || url.startsWith("https://")) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  return mainWindow;
}

function showOfflinePage(appUrl) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const escaped = appUrl.replace(/</g, "&lt;");
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Nexus AI Desktop</title>
<style>
  *{box-sizing:border-box}
  body{background:#07060b;color:#e5e7eb;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;
    background-image:radial-gradient(600px 300px at 20% 0%,rgba(124,58,237,.22),transparent),radial-gradient(500px 300px at 80% 100%,rgba(192,38,211,.14),transparent)}
  .card{max-width:520px;padding:36px;text-align:center;border:1px solid #2a2338;border-radius:22px;background:rgba(17,15,25,.9);box-shadow:0 30px 80px -30px rgba(0,0,0,.8)}
  .logo{width:56px;height:56px;border-radius:16px;margin:0 auto 18px;display:flex;align-items:center;justify-content:center;
    background:linear-gradient(135deg,#9b6cff,#7c3aed 50%,#5b21b6);box-shadow:0 0 40px -8px rgba(139,92,246,.8)}
  h1{font-size:22px;margin:0 0 8px;letter-spacing:-.02em}
  p{color:#9ca3af;font-size:14px;line-height:1.6;margin:0 0 8px}
  code{background:#1b1726;border-radius:6px;padding:2px 6px;font-size:12px;color:#c4b5fd}
  .row{display:flex;gap:10px;justify-content:center;margin-top:22px;flex-wrap:wrap}
  button{cursor:pointer;border-radius:12px;padding:10px 18px;font-size:14px;font-weight:600;border:1px solid #3a3150;background:#191524;color:#e5e7eb}
  button.primary{background:linear-gradient(135deg,#7c3aed,#6d28d9);border-color:#8b5cf6;color:#fff;box-shadow:0 0 36px -10px rgba(139,92,246,.9)}
  button:hover{filter:brightness(1.1)}
</style></head>
<body><div class="card">
  <div class="logo"><svg viewBox="0 0 24 24" width="30" height="30" fill="none"><path d="M5.5 18V6l6.5 7 6.5-7v12" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></div>
  <h1>Can't reach your Nexus server</h1>
  <p>Nexus AI Desktop couldn't connect to <code>${escaped}</code>.</p>
  <p>Start the Nexus AI server (or point the app at your deployed URL), then retry.</p>
  <div class="row">
    <button class="primary" onclick="location.href=${JSON.stringify(appUrl + "/dashboard")}">Retry</button>
    <button onclick="window.nexusDesktop && window.nexusDesktop.openSetup && window.nexusDesktop.openSetup()">Change server…</button>
  </div>
</div></body></html>`;
  mainWindow.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html));
}

function createSetupWindow() {
  if (setupWindow && !setupWindow.isDestroyed()) {
    setupWindow.show();
    setupWindow.focus();
    return setupWindow;
  }

  setupWindow = new BrowserWindow({
    width: 640,
    height: 820,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    backgroundColor: "#07060b",
    title: "Nexus AI Desktop — Setup",
    icon: iconPath("icon.png"),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: true
    }
  });

  setupWindow.setMenuBarVisibility(false);
  setupWindow.loadFile(path.join(__dirname, "setup.html"));
  setupWindow.once("ready-to-show", () => {
    if (setupWindow && !setupWindow.isDestroyed()) setupWindow.show();
  });

  setupWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http://") || url.startsWith("https://")) void shell.openExternal(url);
    return { action: "deny" };
  });

  setupWindow.on("closed", () => {
    const wasMainOpen = mainWindow && !mainWindow.isDestroyed();
    setupWindow = null;
    if (!wasMainOpen) app.quit();
  });

  return setupWindow;
}

function closeSetupWindow() {
  if (setupWindow && !setupWindow.isDestroyed()) setupWindow.close();
}

/* ------------------------------------------------------------------ */
/* Browser sign-in handoff (nexus://auth?code=…)                       */
/* ------------------------------------------------------------------ */

async function completeSignIn(code) {
  const base = resolveAppUrl();
  let json = {};
  let res;
  try {
    res = await fetch(`${base}/api/desktop-auth/exchange`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code })
    });
    json = await res.json().catch(() => ({}));
  } catch (err) {
    dialog.showErrorBox("Sign-in failed", `Could not reach your Nexus server at ${base}.\n\n${err && err.message ? err.message : String(err)}`);
    return;
  }

  if (!res.ok || !json.token) {
    dialog.showErrorBox("Sign-in failed", json.error || "The sign-in link was rejected. Try signing in again from the app.");
    return;
  }

  const urlObj = new URL(base);
  const expiry = Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60;
  try {
    await session.defaultSession.cookies.set({
      url: base,
      name: "nexus_session",
      value: json.token,
      path: "/",
      httpOnly: true,
      secure: urlObj.protocol === "https:",
      sameSite: "lax",
      expirationDate: expiry
    });
  } catch (err) {
    dialog.showErrorBox("Sign-in failed", `Could not store the session.\n\n${err && err.message ? err.message : String(err)}`);
    return;
  }

  const next = typeof json.next === "string" && json.next.startsWith("/") && !json.next.startsWith("//") ? json.next : "/dashboard";
  if (!mainWindow || mainWindow.isDestroyed()) {
    // Create the main window before closing setup — closing setup with no main
    // window quits the app on Windows/Linux.
    createMainWindow();
    mainWindow.webContents.once("did-finish-load", () => {
      closeSetupWindow();
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
        const current = mainWindow.webContents.getURL();
        if (!current.endsWith(next)) mainWindow.loadURL(`${base}${next}`).catch(() => {});
      }
    });
  } else {
    closeSetupWindow();
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    mainWindow.loadURL(`${base}${next}`).catch(() => {});
  }
}

function handleDeepLink(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== `${PROTOCOL}:`) return false;

  const code = parsed.searchParams.get("code");
  const err = parsed.searchParams.get("error");
  if (err) {
    dialog.showErrorBox("Sign-in failed", err);
    return true;
  }
  if (code) {
    void completeSignIn(code);
    return true;
  }
  return true;
}

function parseDeepLinkFromArgv(argv) {
  if (!Array.isArray(argv)) return null;
  return argv.find((a) => typeof a === "string" && a.toLowerCase().startsWith(`${PROTOCOL}://`)) || null;
}

/* ------------------------------------------------------------------ */
/* IPC: auth + setup + window                                          */
/* ------------------------------------------------------------------ */

ipcMain.handle("nexus:auth-browser", async (_event, next) => {
  try {
    const base = resolveAppUrl();
    const safeNext = typeof next === "string" && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
    const url = `${base}/login?desktop=1&next=${encodeURIComponent(safeNext)}`;
    await shell.openExternal(url);
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.focus();
    return { ok: true, url };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : "Could not open your browser." };
  }
});

ipcMain.handle("nexus:setup:open", async () => {
  createSetupWindow();
  return true;
});

ipcMain.handle("nexus:setup:get", async () => {
  return {
    appUrl: resolveAppUrl(),
    defaultUrl: DEFAULT_APP_URL,
    configured: hasSavedServer(),
    platform: process.platform,
    version: app.getVersion()
  };
});

ipcMain.handle("nexus:setup:test", async (_event, rawUrl) => {
  const url = normalizeUrl(rawUrl);
  if (!url) return { ok: false, error: "Enter a valid http:// or https:// address." };
  const started = Date.now();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const res = await fetch(`${url}/api/models`, { signal: controller.signal, headers: { Accept: "application/json" } });
    clearTimeout(timer);
    if (!res.ok) return { ok: false, url, error: `Server responded with ${res.status}.` };
    const json = await res.json().catch(() => ({}));
    const models = Array.isArray(json.models) ? json.models.length : Array.isArray(json) ? json.length : 0;
    const providers = Array.isArray(json.providers) ? json.providers.length : 0;
    return { ok: true, url, models, providers, latencyMs: Date.now() - started };
  } catch (err) {
    const timeout = err && (err.name === "AbortError" || err.name === "TimeoutError");
    return {
      ok: false,
      url,
      error: timeout ? "The server did not respond in time." : "Could not reach that address. Is the Nexus server running?"
    };
  }
});

ipcMain.handle("nexus:setup:save", async (_event, rawUrl) => {
  const url = normalizeUrl(rawUrl);
  if (!url) return { ok: false, error: "Enter a valid http:// or https:// address." };

  // Verify the server is actually reachable before locking the app to it.
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const res = await fetch(`${url}/api/models`, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return { ok: false, error: `That server responded with ${res.status}. Check the address and try again.` };
  } catch {
    return { ok: false, error: "Could not reach that server. Start it or check the address, then try again." };
  }

  writeConfig({ appUrl: url, setupComplete: true, configuredAt: new Date().toISOString() });

  const hadMain = mainWindow && !mainWindow.isDestroyed();
  if (setupWindow && !setupWindow.isDestroyed()) {
    // Remove the quit-on-close behavior for a successful save.
    setupWindow.removeAllListeners("closed");
    setupWindow.close();
    setupWindow = null;
  }
  if (hadMain) {
    // Fresh origin: clear the old server's cookies, then reload the app.
    if (new URL(url).origin !== new URL(mainWindow.webContents.getURL() || DEFAULT_APP_URL).origin) {
      await session.defaultSession.clearStorageData({ storages: ["cookies"] }).catch(() => {});
    }
    mainWindow.loadURL(`${url}/dashboard`).catch(() => showOfflinePage(url));
  } else {
    createMainWindow();
  }
  return { ok: true, url };
});

ipcMain.handle("nexus:setup:close", async () => {
  closeSetupWindow();
  return true;
});

ipcMain.handle("nexus:activity", (_event, working, label) => {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  try {
    if (working) {
      const text = typeof label === "string" && label.trim() ? label.trim() : "Working…";
      mainWindow.setTitle(`${text} — Nexus AI Desktop`);
      mainWindow.setProgressBar(2, { mode: "indeterminate" });
      mainWindow.flashFrame(false);
    } else {
      mainWindow.setTitle("Nexus AI Desktop");
      mainWindow.setProgressBar(-1);
    }
  } catch {
    // window state unavailable
  }
  return true;
});

ipcMain.handle("nexus:window", (_event, action) => {
  if (!mainWindow) return false;
  if (action === "minimize") mainWindow.minimize();
  else if (action === "maximize") {
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  } else if (action === "close") mainWindow.close();
  return true;
});

/* ------------------------------------------------------------------ */
/* Tool implementations                                                */
/* ------------------------------------------------------------------ */

function ok(data) {
  return { ok: true, ...data };
}

function fail(message) {
  return { ok: false, error: message };
}

function expandHome(p) {
  if (!p || typeof p !== "string") return os.homedir();
  if (p === "~") return os.homedir();
  if (p.startsWith("~/") || p.startsWith("~\\")) return path.join(os.homedir(), p.slice(2));
  return path.resolve(p);
}

function boundedString(v, max) {
  if (typeof v !== "string") return "";
  return v.length > max ? v.slice(0, max) + "\n…[truncated]" : v;
}

async function toolSystemInfo() {
  const cpus = os.cpus();
  return ok({
    platform: process.platform,
    release: os.release(),
    hostname: os.hostname(),
    username: os.userInfo().username,
    home: os.homedir(),
    cpu: cpus[0] ? `${cpus[0].model} x${cpus.length}` : "unknown",
    totalMemoryGB: Math.round((os.totalmem() / 1024 ** 3) * 10) / 10,
    freeMemoryGB: Math.round((os.freemem() / 1024 ** 3) * 10) / 10,
    uptimeMinutes: Math.round(os.uptime() / 60),
    screen: screen.getPrimaryDisplay().size,
    versions: { electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node }
  });
}

async function toolListDir(args) {
  const dir = expandHome(args.path);
  const entries = await fs.promises.readdir(dir, { withFileTypes: true });
  const showHidden = args.showHidden === true;
  const out = [];
  for (const e of entries) {
    if (out.length >= MAX_LIST_ENTRIES) break;
    if (!showHidden && e.name.startsWith(".")) continue;
    let size = null;
    let mtime = null;
    try {
      const st = await fs.promises.stat(path.join(dir, e.name));
      size = e.isFile() ? st.size : null;
      mtime = st.mtime.toISOString();
    } catch {
      // broken symlink or access denied
    }
    out.push({ name: e.name, type: e.isDirectory() ? "dir" : "file", size, mtime });
  }
  out.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === "dir" ? -1 : 1));
  return ok({ path: dir, entries: out });
}

async function toolReadFile(args) {
  const file = expandHome(args.path);
  const st = await fs.promises.stat(file);
  if (!st.isFile()) return fail("Not a file: " + file);
  if (st.size > MAX_READ_BYTES) return fail(`File is too large (${Math.round(st.size / 1024)} KB) — limit is ${MAX_READ_BYTES / 1024} KB.`);
  const content = await fs.promises.readFile(file, "utf8");
  return ok({ path: file, size: st.size, content });
}

async function toolWriteFile(args) {
  const file = expandHome(args.path);
  const content = typeof args.content === "string" ? args.content : "";
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  await fs.promises.writeFile(file, content, "utf8");
  return ok({ path: file, bytes: Buffer.byteLength(content, "utf8") });
}

async function toolMakeDir(args) {
  const dir = expandHome(args.path);
  await fs.promises.mkdir(dir, { recursive: true });
  return ok({ path: dir });
}

async function toolTrashPath(args) {
  const target = expandHome(args.path);
  await fs.promises.access(target);
  await shell.trashItem(target);
  return ok({ path: target, trashed: true });
}

async function toolSearchFiles(args) {
  const root = expandHome(args.path);
  const query = typeof args.query === "string" ? args.query.toLowerCase() : "";
  if (!query) return fail("query is required");
  const results = [];
  async function walk(dir, depth) {
    if (depth > MAX_SEARCH_DEPTH || results.length >= MAX_SEARCH_RESULTS) return;
    let entries;
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (results.length >= MAX_SEARCH_RESULTS) return;
      if (e.name.toLowerCase().includes(query)) {
        results.push({ name: e.name, path: path.join(dir, e.name), type: e.isDirectory() ? "dir" : "file" });
      }
      if (e.isDirectory() && !e.isSymbolicLink() && !SKIP_DIRS.has(e.name)) {
        await walk(path.join(dir, e.name), depth + 1);
      }
    }
  }
  await walk(root, 0);
  return ok({ path: root, query: args.query, results });
}

function toolRunCommand(args) {
  const command = typeof args.command === "string" ? args.command.trim() : "";
  if (!command) return Promise.resolve(fail("command is required"));
  const cwd = args.cwd ? expandHome(args.cwd) : os.homedir();
  const timeout = Math.min(Math.max(Number(args.timeoutMs) || DEFAULT_COMMAND_TIMEOUT, 1000), 300000);
  const isWin = process.platform === "win32";
  const bin = isWin ? "powershell.exe" : "/bin/bash";
  const binArgs = isWin
    ? ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", command]
    : ["-lc", command];
  return new Promise((resolve) => {
    execFile(
      bin,
      binArgs,
      { cwd, timeout, maxBuffer: MAX_COMMAND_OUTPUT, windowsHide: true },
      (err, stdout, stderr) => {
        const result = ok({
          command,
          cwd,
          exitCode: err && typeof err.code === "number" ? err.code : err ? 1 : 0,
          stdout: boundedString(String(stdout ?? ""), MAX_COMMAND_OUTPUT),
          stderr: boundedString(String(stderr ?? ""), 65536),
          timedOut: Boolean(err && err.killed)
        });
        resolve(result);
      }
    );
  });
}

async function toolScreenshot() {
  const primary = screen.getPrimaryDisplay();
  const { width, height } = primary.size;
  const scale = primary.scaleFactor || 1;
  const sources = await desktopCapturer.getSources({
    types: ["screen"],
    thumbnailSize: { width: Math.round(width * scale), height: Math.round(height * scale) }
  });
  const src = sources[0];
  if (!src || !src.thumbnail || src.thumbnail.isEmpty()) return fail("No screen capture available.");
  return ok({ width, height, dataUrl: src.thumbnail.toDataURL("image/png") });
}

async function toolClipboardRead() {
  return ok({ text: clipboard.readText() });
}

async function toolClipboardWrite(args) {
  clipboard.writeText(typeof args.text === "string" ? args.text : "");
  return ok({ written: true });
}

async function toolOpenPath(args) {
  const target = expandHome(args.path);
  const err = await shell.openPath(target);
  return err ? fail(err) : ok({ path: target, opened: true });
}

async function toolOpenApp(args) {
  const name = typeof args.name === "string" ? args.name.trim() : "";
  if (!name) return fail("name is required");
  if (/[\r\n]/.test(name)) return fail("Invalid app name.");
  // Same resolver as the desktop app: aliases, Start Menu shortcuts, UWP apps,
  // installed games, brings already-open apps to the front, verifies a real window.
  const { launchApp } = require("./desktop/app-launcher");
  const res = await launchApp(name);
  if (!res || res.ok !== true) {
    return fail(res && res.error ? res.error : `Couldn't launch "${name}".`);
  }
  return res;
}

async function toolOpenExternal(args) {
  const url = typeof args.url === "string" ? args.url : "";
  if (!/^https?:\/\//i.test(url)) return fail("Only http(s) URLs can be opened.");
  await shell.openExternal(url);
  return ok({ url, opened: true });
}

async function toolPickDirectory() {
  const res = await dialog.showOpenDialog(mainWindow, { properties: ["openDirectory"] });
  return ok({ canceled: res.canceled, path: res.filePaths[0] || null });
}

async function toolPickFile() {
  const res = await dialog.showOpenDialog(mainWindow, { properties: ["openFile"] });
  return ok({ canceled: res.canceled, path: res.filePaths[0] || null });
}

function toolProcesses() {
  const command = process.platform === "win32" ? "tasklist /FO CSV /NH" : "ps -eo pid,comm,%cpu,%mem --sort=-%cpu | head -60";
  return toolRunCommand({ command, timeoutMs: 15000 });
}

const TOOLS = {
  system_info: toolSystemInfo,
  list_dir: toolListDir,
  read_file: toolReadFile,
  write_file: toolWriteFile,
  make_dir: toolMakeDir,
  trash_path: toolTrashPath,
  search_files: toolSearchFiles,
  run_command: toolRunCommand,
  screenshot: toolScreenshot,
  clipboard_read: toolClipboardRead,
  clipboard_write: toolClipboardWrite,
  open_path: toolOpenPath,
  open_app: toolOpenApp,
  open_external: toolOpenExternal,
  pick_directory: toolPickDirectory,
  pick_file: toolPickFile,
  processes: toolProcesses
};

ipcMain.handle("nexus:tool", async (_event, tool, args) => {
  const fn = TOOLS[tool];
  if (!fn) return fail(`Unknown tool: ${String(tool)}`);
  try {
    return await fn(args && typeof args === "object" ? args : {});
  } catch (err) {
    return fail(err && err.message ? err.message : String(err));
  }
});

/* ------------------------------------------------------------------ */
/* App lifecycle                                                       */
/* ------------------------------------------------------------------ */

// Register the nexus:// protocol so the browser sign-in redirect can come back here.
if (process.defaultApp) {
  if (process.argv.length >= 2) {
    app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [path.resolve(process.argv[1])]);
  }
} else {
  app.setAsDefaultProtocolClient(PROTOCOL);
}
app.setAppUserModelId("ai.nexus.desktop");

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    const link = parseDeepLinkFromArgv(argv);
    if (link) {
      if (app.isReady()) handleDeepLink(link);
      else pendingDeepLink = link;
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    } else if (app.isReady() && hasSavedServer()) {
      createMainWindow();
    }
  });

  app.on("open-url", (event, url) => {
    event.preventDefault();
    if (app.isReady()) handleDeepLink(url);
    else pendingDeepLink = url;
  });

  app.whenReady().then(() => {
    const launchLink = parseDeepLinkFromArgv(process.argv);
    const link = launchLink || pendingDeepLink;
    pendingDeepLink = null;

    if (link) {
      // Launched via deep link (e.g. browser sign-in redirect). Open the main
      // window straight away if we know the server, then complete the handoff.
      if (hasSavedServer()) createMainWindow();
      else createSetupWindow();
      handleDeepLink(link);
      return;
    }

    // First run (no saved server, no NEXUS_APP_URL): guided setup window.
    if (!hasSavedServer()) {
      createSetupWindow();
    } else {
      createMainWindow();
    }

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        if (hasSavedServer()) createMainWindow();
        else createSetupWindow();
      }
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
