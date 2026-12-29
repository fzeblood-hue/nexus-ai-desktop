import { NextRequest, NextResponse } from "next/server";
import { spawn } from "node:child_process";
import dns from "node:dns/promises";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/rate-limit";
import { deleteProjectFile, projectDir, readProjectFile, writeProjectFile } from "@/lib/projects";
import { generateMedia } from "@/lib/media";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
// Shell commands from chat are off unless the operator explicitly opts in.
// On a hosted server an arbitrary shell command could read other users' data,
// the app source, or environment secrets.
const PROJECT_COMMANDS_ENABLED = process.env.NEXUS_ENABLE_PROJECT_COMMANDS === "1";
const MAX_FETCH_CHARS = 15_000;
const MAX_READ_CHARS = 12_000;
const MAX_FETCH_BYTES = 600_000;

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)));
}

function stripTags(html: string): string {
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/[ \t\r\f\v]+/g, " ")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .trim();
}

function htmlToText(html: string): { title: string; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? stripTags(titleMatch[1]).slice(0, 200) : "";
  return { title, text: stripTags(html) };
}

function normalizeResultUrl(href: string): string {
  let url = decodeEntities(href.trim());
  if (url.startsWith("//")) url = "https:" + url;
  try {
    const u = new URL(url);
    if (u.hostname.includes("duckduckgo.com") && u.searchParams.get("uddg")) {
      return u.searchParams.get("uddg") ?? url;
    }
  } catch {
    // keep as-is
  }
  return url;
}

/** Bing wraps result links in bing.com/ck/a?…&u=a1<base64url> — unwrap the real URL. */
function decodeBingUrl(href: string): string {
  try {
    const u = new URL(href);
    if (!u.hostname.includes("bing.com") || !u.pathname.startsWith("/ck/a")) return href;
    const enc = u.searchParams.get("u");
    if (!enc) return href;
    if (enc.startsWith("a1")) {
      const b64 = enc.slice(2).replace(/-/g, "+").replace(/_/g, "/");
      const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
      const decoded = Buffer.from(padded, "base64").toString("utf-8");
      if (/^https?:\/\//i.test(decoded)) return decoded;
    }
  } catch {
    // keep original
  }
  return href;
}

async function runWebSearch(query: string): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const results: { title: string; url: string; snippet: string }[] = [];

    // 1) Bing HTML results (no key required, reliably returns markup).
    const res = await fetch(`https://www.bing.com/search?q=${encodeURIComponent(query)}&setlang=en`, {
      headers: { "User-Agent": UA, Accept: "text/html", "Accept-Language": "en-US,en;q=0.9" },
      signal: controller.signal,
      cache: "no-store"
    });
    if (res.ok) {
      const html = await res.text();
      const blocks = html.split(/<li class="b_algo"/i).slice(1);
      for (const block of blocks) {
        if (results.length >= 8) break;
        const h2 = block.match(/<h2[^>]*>[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
        if (!h2) continue;
        const url = decodeBingUrl(decodeEntities(h2[1]));
        const title = stripTags(h2[2]);
        const snippetMatch =
          block.match(/<p[^>]*>([\s\S]*?)<\/p>/i) ??
          block.match(/class="[^"]*b_lineclamp[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
        const snippet = snippetMatch ? stripTags(snippetMatch[1]).slice(0, 400) : "";
        if (title && /^https?:\/\//i.test(url)) results.push({ title, url, snippet });
      }
    }
    if (results.length > 0) return { ok: true, query, results };

    // 2) DuckDuckGo HTML (can be rate-limited, then fall through).
    const ddg = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
      headers: { "User-Agent": UA, Accept: "text/html" },
      signal: controller.signal,
      cache: "no-store"
    });
    if (ddg.ok) {
      const html = await ddg.text();
      const blockRe = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>([\s\S]*?)(?=<a[^>]*class="[^"]*result__a|$)/gi;
      let m: RegExpExecArray | null;
      while ((m = blockRe.exec(html)) !== null && results.length < 8) {
        const url = normalizeResultUrl(m[1]);
        const title = stripTags(m[2]);
        const snippetMatch = m[3].match(/class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/i);
        const snippet = snippetMatch ? stripTags(snippetMatch[1]).slice(0, 400) : "";
        if (title && /^https?:\/\//i.test(url)) results.push({ title, url, snippet });
      }
    }
    if (results.length > 0) return { ok: true, query, results };

    // 3) DuckDuckGo instant answer API.
    const inst = await fetch(
      `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`,
      { headers: { "User-Agent": UA }, signal: controller.signal, cache: "no-store" }
    );
    const json = (await inst.json()) as {
      AbstractText?: string;
      AbstractURL?: string;
      Heading?: string;
      RelatedTopics?: { Text?: string; FirstURL?: string }[];
    };
    if (json.AbstractText) {
      results.push({
        title: json.Heading || query,
        url: json.AbstractURL || "",
        snippet: json.AbstractText.slice(0, 500)
      });
    }
    for (const t of (json.RelatedTopics ?? []).slice(0, 6)) {
      if (t.Text && t.FirstURL) results.push({ title: t.Text.slice(0, 120), url: t.FirstURL, snippet: t.Text.slice(0, 300) });
    }
    return { ok: true, query, results };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Search failed" };
  } finally {
    clearTimeout(timer);
  }
}

function isPrivateIp(ip: string): boolean {
  const addr = ip.toLowerCase();
  if (net.isIPv4(addr)) {
    const [a, b] = addr.split(".").map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 192 && b === 0) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(addr)) {
    const bare = addr.replace(/^\[|\]$/g, "");
    if (bare === "::" || bare === "::1") return true;
    if (bare.startsWith("fc") || bare.startsWith("fd") || bare.startsWith("fe8") || bare.startsWith("fe9") || bare.startsWith("fea") || bare.startsWith("feb")) return true;
    if (bare.startsWith("::ffff:")) {
      const mapped = bare.slice(7);
      if (net.isIPv4(mapped)) return isPrivateIp(mapped);
      return true;
    }
    return false;
  }
  return true;
}

async function assertPublicUrl(parsed: URL): Promise<string | null> {
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return "Only http:// and https:// URLs can be fetched.";
  }
  if (parsed.username || parsed.password) return "URL credentials are not allowed.";
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return "Invalid URL";
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    return "Internal hosts cannot be fetched.";
  }
  if (net.isIP(host)) {
    return isPrivateIp(host) ? "Internal addresses cannot be fetched." : null;
  }
  try {
    const addrs = await dns.lookup(host, { all: true, verbatim: true });
    if (addrs.length === 0) return "Could not resolve that host.";
    if (addrs.some((a) => isPrivateIp(a.address))) return "Internal addresses cannot be fetched.";
  } catch {
    return "Could not resolve that host.";
  }
  return null;
}

async function runWebFetch(rawUrl: string): Promise<Record<string, unknown>> {
  let url = rawUrl.trim();
  if (!/^https?:\/\//i.test(url)) {
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+/i.test(url)) url = `https://${url}`;
    else return { ok: false, error: "Only http:// and https:// URLs can be fetched." };
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, error: "Invalid URL" };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    // Follow redirects manually and re-check each hop so a public URL cannot
    // bounce the server to localhost / cloud metadata endpoints (SSRF).
    let current = parsed;
    let res: Response | null = null;
    for (let hop = 0; hop < 4; hop++) {
      const blocked = await assertPublicUrl(current);
      if (blocked) return { ok: false, error: blocked };
      res = await fetch(current.toString(), {
        headers: { "User-Agent": UA, Accept: "text/html,application/json,text/plain,*/*" },
        signal: controller.signal,
        redirect: "manual",
        cache: "no-store"
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc) break;
        let next: URL;
        try {
          next = new URL(loc, current);
        } catch {
          return { ok: false, error: "Invalid redirect URL" };
        }
        current = next;
        continue;
      }
      break;
    }
    if (!res) return { ok: false, error: "Fetch failed" };
    const finalUrl = current.toString();
    const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
    const raw = (await res.text()).slice(0, MAX_FETCH_BYTES);
    if (!res.ok) return { ok: false, error: `Page returned HTTP ${res.status}` };
    if (contentType.includes("html") || /<html|<body|<div/i.test(raw.slice(0, 2000))) {
      const { title, text } = htmlToText(raw);
      return { ok: true, url: finalUrl, title, text: text.slice(0, MAX_FETCH_CHARS) };
    }
    return {
      ok: true,
      url: finalUrl,
      title: "",
      text: raw.replace(/\s+\n/g, "\n").trim().slice(0, MAX_FETCH_CHARS)
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Fetch failed" };
  } finally {
    clearTimeout(timer);
  }
}

const SKIP_DIRS = new Set(["node_modules", ".git", ".next", "dist", "build", "__pycache__", ".venv", "venv"]);
const SEARCH_MAX_FILES = 400;
const SEARCH_MAX_MATCHES = 60;

/** Walk the project folder and match a query against file names and contents. */
function searchProjectTree(rootDir: string, query: string): { path: string; line?: number; text: string }[] {
  const needle = query.toLowerCase();
  const out: { path: string; line?: number; text: string }[] = [];
  let seen = 0;
  const walk = (dir: string, relBase: string) => {
    if (out.length >= SEARCH_MAX_MATCHES || seen >= SEARCH_MAX_FILES) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (out.length >= SEARCH_MAX_MATCHES || seen >= SEARCH_MAX_FILES) return;
      if (entry.name.startsWith(".") && entry.name !== ".env.example") continue;
      const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        walk(full, rel);
        continue;
      }
      if (!entry.isFile()) continue;
      seen++;
      if (entry.name.toLowerCase().includes(needle)) {
        out.push({ path: rel, text: "(file name match)" });
      }
      let stat: fs.Stats;
      try {
        stat = fs.statSync(full);
      } catch {
        continue;
      }
      if (stat.size > 400_000) continue;
      let content = "";
      try {
        content = fs.readFileSync(full, "utf-8");
      } catch {
        continue;
      }
      if (content.includes("\u0000")) continue; // binary
      const lines = content.split(/\r?\n/);
      for (let i = 0; i < lines.length && out.length < SEARCH_MAX_MATCHES; i++) {
        if (lines[i].toLowerCase().includes(needle)) {
          out.push({ path: rel, line: i + 1, text: lines[i].trim().slice(0, 240) });
        }
      }
    }
  };
  walk(rootDir, "");
  return out;
}

/** Run a shell command inside the attached project folder, with a hard timeout. */
function runProjectShell(
  rootDir: string,
  command: string,
  cwdRel: string,
  timeoutMs: number
): Promise<{ ok: boolean; exitCode: number | null; stdout: string; stderr: string; cwd: string; error?: string }> {
  const MAX_OUT = 12_000;
  // Resolve the working dir inside the project root only.
  const root = path.resolve(rootDir);
  let cwd = root;
  if (cwdRel) {
    const candidate = path.resolve(root, cwdRel);
    if (candidate === root || candidate.startsWith(root + path.sep)) cwd = candidate;
  }
  if (!fs.existsSync(cwd)) {
    return Promise.resolve({ ok: false, exitCode: null, stdout: "", stderr: "", cwd, error: `Working folder does not exist: ${cwdRel}` });
  }
  // Never inherit the server's environment — it holds OAuth secrets, provider
  // keys, and tokens a project command has no business reading.
  const safeEnv: NodeJS.ProcessEnv = { NODE_ENV: process.env.NODE_ENV };
  for (const key of ["PATH", "HOME", "USERPROFILE", "SystemRoot", "windir", "ComSpec", "PATHEXT", "TEMP", "TMP", "LANG"]) {
    const value = process.env[key];
    if (value !== undefined) safeEnv[key] = value;
  }
  return new Promise((resolve) => {
    const isWin = process.platform === "win32";
    const child = isWin
      ? spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], {
          cwd,
          env: safeEnv,
          windowsHide: true
        })
      : spawn("/bin/bash", ["-lc", command], { cwd, env: safeEnv });

    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (result: { ok: boolean; exitCode: number | null; stdout: string; stderr: string; cwd: string; error?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        child.kill();
      } catch {
        // already dead
      }
      resolve({
        ...result,
        stdout: result.stdout.length > MAX_OUT ? result.stdout.slice(0, MAX_OUT) + "\n…[truncated]" : result.stdout,
        stderr: result.stderr.length > MAX_OUT ? result.stderr.slice(0, MAX_OUT) + "\n…[truncated]" : result.stderr
      });
    };
    const timer = setTimeout(() => {
      finish({
        ok: false,
        exitCode: null,
        stdout,
        stderr: stderr + `\nCommand timed out after ${Math.round(timeoutMs / 1000)}s.`,
        cwd,
        error: "Timed out"
      });
    }, timeoutMs);

    child.stdout?.on("data", (d) => {
      stdout += d.toString();
      if (stdout.length > MAX_OUT * 2) stdout = stdout.slice(0, MAX_OUT * 2);
    });
    child.stderr?.on("data", (d) => {
      stderr += d.toString();
      if (stderr.length > MAX_OUT * 2) stderr = stderr.slice(0, MAX_OUT * 2);
    });
    child.on("error", (err) => {
      finish({ ok: false, exitCode: null, stdout, stderr, cwd, error: err.message });
    });
    child.on("close", (code) => {
      finish({ ok: code === 0, exitCode: code, stdout: stdout.trim(), stderr: stderr.trim(), cwd });
    });
  });
}

/** Locate an installed Chromium browser (Chrome, then Edge) for headless screenshots. */
function findBrowser(): string | null {
  const candidates =
    process.platform === "win32"
      ? [
          path.join(process.env.PROGRAMFILES || "C:\\Program Files", "Google\\Chrome\\Application\\chrome.exe"),
          path.join(process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)", "Google\\Chrome\\Application\\chrome.exe"),
          path.join(process.env.LOCALAPPDATA || "", "Google\\Chrome\\Application\\chrome.exe"),
          path.join(process.env.PROGRAMFILES || "C:\\Program Files", "Microsoft\\Edge\\Application\\msedge.exe"),
          path.join(process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)", "Microsoft\\Edge\\Application\\msedge.exe")
        ]
      : process.platform === "darwin"
        ? [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"
          ]
        : ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/microsoft-edge"];
  return candidates.find((p) => p && fs.existsSync(p)) ?? null;
}

/** Render a page in headless Chrome and return the PNG bytes. */
function capturePage(
  browser: string,
  targetUrl: string,
  width: number,
  height: number
): Promise<{ ok: boolean; png?: Buffer; error?: string }> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-shot-"));
  const shotPath = path.join(tmpDir, "shot.png");
  const profileDir = path.join(tmpDir, "profile");
  const cleanup = () => {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  };
  const args = [
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-extensions",
    "--disable-background-networking",
    "--mute-audio",
    `--user-data-dir=${profileDir}`,
    `--window-size=${width},${height}`,
    "--force-device-scale-factor=1",
    "--virtual-time-budget=4000",
    `--screenshot=${shotPath}`,
    targetUrl
  ];
  return new Promise((resolve) => {
    const child = spawn(browser, args, { windowsHide: true, stdio: "ignore" });
    let settled = false;
    const done = (result: { ok: boolean; png?: Buffer; error?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        child.kill();
      } catch {
        // already dead
      }
      cleanup();
      resolve(result);
    };
    const timer = setTimeout(() => {
      done({ ok: false, error: `Browser timed out after 25s rendering ${targetUrl}` });
    }, 25_000);
    child.on("error", (err) => done({ ok: false, error: err.message }));
    child.on("close", () => {
      try {
        if (fs.existsSync(shotPath)) {
          const png = fs.readFileSync(shotPath);
          if (png.length > 0) {
            done({ ok: true, png });
            return;
          }
        }
      } catch {
        // fall through
      }
      done({ ok: false, error: "Browser did not produce a screenshot." });
    });
  });
}

/** Pick the entry HTML file of a project from a list of relative paths. */
function pickProjectHtml(files: string[]): string | null {
  const html = files.filter((f) => /\.html?$/i.test(f));
  if (html.length === 0) return null;
  return (
    html.find((f) => f.toLowerCase() === "index.html") ??
    html.find((f) => f.toLowerCase().endsWith("/index.html")) ??
    html[0]
  );
}

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const rl = rateLimit(`tools:${user.id}`, 60, 60_000);
  if (!rl.allowed) return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const tool = typeof body.tool === "string" ? body.tool : "";
  const args =
    body.args && typeof body.args === "object" && !Array.isArray(body.args)
      ? (body.args as Record<string, unknown>)
      : {};
  const projectId = typeof body.projectId === "string" ? body.projectId : "";

  if (tool === "web_search") {
    const query = String(args.query ?? "").trim().slice(0, 220);
    if (query.length < 2) return NextResponse.json({ error: "Missing search query" }, { status: 400 });
    return NextResponse.json(await runWebSearch(query));
  }

  if (tool === "web_fetch") {
    const url = String(args.url ?? "").trim().slice(0, 2000);
    if (!url) return NextResponse.json({ error: "Missing URL" }, { status: 400 });
    return NextResponse.json(await runWebFetch(url));
  }

  if (tool === "generate_image") {
    const prompt = String(args.prompt ?? "").trim().slice(0, 1200);
    if (!prompt) return NextResponse.json({ ok: false, error: "Missing image prompt" }, { status: 400 });
    const kind = args.kind === "video" ? "video" : "image";
    const clamp = (v: unknown, min: number, max: number, fallback: number) => {
      const n = typeof v === "number" ? Math.floor(v) : NaN;
      return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
    };
    const width = clamp(args.width, 256, 1280, kind === "video" ? 896 : 1024);
    const height = clamp(args.height, 256, 1280, kind === "video" ? 504 : 1024);
    const count = kind === "video" ? clamp(args.count, 1, 6, 3) : 1;
    try {
      const gen = await generateMedia({
        prompt,
        kind,
        width,
        height,
        count,
        seed: Math.floor(Math.random() * 1_000_000),
        context: typeof args.context === "string" ? args.context : "",
        enhance: args.enhance !== false
      });
      return NextResponse.json({
        ok: true,
        kind,
        prompt: gen.prompt,
        enhancedPrompt: gen.finalPrompt,
        enhanced: gen.enhanced,
        provider: gen.provider,
        images: gen.images
      });
    } catch (e) {
      return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Generation failed" });
    }
  }

  if (tool === "preview_project") {
    const browser = findBrowser();
    if (!browser) {
      return NextResponse.json({ ok: false, error: "No Chrome or Edge browser is installed to render a preview." });
    }
    const clamp = (v: unknown, min: number, max: number, fallback: number) => {
      const n = typeof v === "number" ? Math.floor(v) : NaN;
      return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
    };
    const width = clamp(args.width, 320, 1600, 1280);
    const height = clamp(args.height, 240, 1200, 860);
    const rawUrl = typeof args.url === "string" ? args.url.trim() : "";
    let targetUrl = "";
    let openedPath = "";

    if (/^https?:\/\//i.test(rawUrl)) {
      if (rawUrl.length > 2048) return NextResponse.json({ ok: false, error: "URL is too long." }, { status: 400 });
      targetUrl = rawUrl;
    } else {
      let abs = "";
      const rawPath = typeof args.path === "string" ? args.path.trim() : "";
      if (!projectId) {
        return NextResponse.json({ ok: false, error: "Only project files or http(s) URLs can be previewed." }, { status: 400 });
      }
      {
        const { data: project } = await supabase
          .from("projects")
          .select("id")
          .eq("id", projectId)
          .eq("user_id", user.id)
          .maybeSingle();
        if (!project) return NextResponse.json({ ok: false, error: "Project not found." });
        const rootDir = projectDir(projectId);
        if (!rootDir || !fs.existsSync(rootDir)) {
          return NextResponse.json({ ok: false, error: "The project folder does not exist on disk yet." });
        }
        let rel = rawPath;
        if (!rel) {
          const { data } = await supabase
            .from("project_files")
            .select("path")
            .eq("project_id", projectId)
            .eq("user_id", user.id)
            .limit(300);
          rel = pickProjectHtml((data ?? []).map((r) => String(r.path))) ?? "";
        }
        if (!rel) return NextResponse.json({ ok: false, error: "No HTML file found in the project to preview." });
        const root = path.resolve(rootDir);
        const candidate = path.resolve(root, rel);
        if (candidate !== root && !candidate.startsWith(root + path.sep)) {
          return NextResponse.json({ ok: false, error: "Path is outside the project folder." });
        }
        if (!fs.existsSync(candidate)) {
          return NextResponse.json({ ok: false, error: `File not found in the project: ${rel}` });
        }
        abs = candidate;
      }
      if (!abs) {
        return NextResponse.json({ ok: false, error: "No project or file to preview." });
      }
      openedPath = abs;
      targetUrl = pathToFileURL(abs).href;
    }

    const shot = await capturePage(browser, targetUrl, width, height);
    if (!shot.ok || !shot.png) {
      return NextResponse.json({ ok: false, error: shot.error ?? "Preview failed" });
    }
    return NextResponse.json({
      ok: true,
      kind: "screenshot",
      url: targetUrl,
      path: openedPath,
      width,
      height,
      bytes: shot.png.length,
      dataUrl: `data:image/png;base64,${shot.png.toString("base64")}`,
      note: "Preview screenshot attached to the assistant message. Describe what it shows in one short sentence; do not call generate_image for this."
    });
  }

  if (
    tool === "write_project_file" ||
    tool === "read_project_file" ||
    tool === "list_project_files" ||
    tool === "delete_project_file" ||
    tool === "search_project_files" ||
    tool === "run_project_command"
  ) {
    if (!projectId) {
      return NextResponse.json({ ok: false, error: "No project is attached to this chat." });
    }
    const { data: project } = await supabase
      .from("projects")
      .select("id")
      .eq("id", projectId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!project) return NextResponse.json({ ok: false, error: "Project not found." });

    if (tool === "list_project_files") {
      const { data } = await supabase
        .from("project_files")
        .select("path")
        .eq("project_id", projectId)
        .eq("user_id", user.id)
        .order("path", { ascending: true })
        .limit(300);
      return NextResponse.json({ ok: true, files: (data ?? []).map((r) => String(r.path)) });
    }

    const rootDir = projectDir(projectId);

    if (tool === "search_project_files") {
      const query = String(args.query ?? "").trim().slice(0, 200);
      if (!query) return NextResponse.json({ ok: false, error: "Missing search query" }, { status: 400 });
      if (!rootDir || !fs.existsSync(rootDir)) {
        return NextResponse.json({ ok: false, error: "The project folder does not exist on disk yet." });
      }
      const matches = searchProjectTree(rootDir, query);
      return NextResponse.json({ ok: true, query, count: matches.length, matches });
    }

    if (tool === "run_project_command") {
      if (!PROJECT_COMMANDS_ENABLED) {
        return NextResponse.json(
          { ok: false, error: "Running shell commands is disabled on this server." },
          { status: 403 }
        );
      }
      const command = String(args.command ?? "").trim();
      if (!command) return NextResponse.json({ ok: false, error: "Missing command" }, { status: 400 });
      if (!rootDir || !fs.existsSync(rootDir)) {
        return NextResponse.json({ ok: false, error: "The project folder does not exist on disk yet." });
      }
      const cwdRel = typeof args.cwd === "string" ? args.cwd.trim() : "";
      const rawTimeout = typeof args.timeoutMs === "number" ? args.timeoutMs : 30_000;
      const timeoutMs = Math.max(1_000, Math.min(120_000, rawTimeout));
      return NextResponse.json(await runProjectShell(rootDir, command, cwdRel, timeoutMs));
    }

    const rel = String(args.path ?? "").trim();
    if (!rel) return NextResponse.json({ ok: false, error: "Missing file path" }, { status: 400 });

    if (tool === "delete_project_file") {
      if (!readProjectFile(projectId, rel)) {
        return NextResponse.json({ ok: false, error: "File not found in the project." });
      }
      const deleted = deleteProjectFile(projectId, rel);
      if (!deleted) return NextResponse.json({ ok: false, error: "Could not delete that file." });
      await supabase
        .from("project_files")
        .delete()
        .eq("project_id", projectId)
        .eq("user_id", user.id)
        .eq("path", rel);
      await supabase
        .from("projects")
        .update({ updated_at: new Date().toISOString() })
        .eq("id", projectId)
        .eq("user_id", user.id);
      return NextResponse.json({ ok: true, path: rel, deleted: true });
    }

    if (tool === "read_project_file") {
      const text = readProjectFile(projectId, rel);
      if (text === null) return NextResponse.json({ ok: false, error: "File not found in the project." });
      // `full: true` returns the whole file (used to render live HTML previews —
      // a truncated file loses its scripts and the preview stops being interactive).
      const cap = args.full === true ? 400_000 : MAX_READ_CHARS;
      return NextResponse.json({ ok: true, path: rel, text: text.slice(0, cap) });
    }

    const content = typeof args.content === "string" ? args.content : "";
    const written = writeProjectFile(projectId, rel, content);
    if (!written.ok) return NextResponse.json({ ok: false, error: written.error });

    const { data: existing } = await supabase
      .from("project_files")
      .select("id")
      .eq("project_id", projectId)
      .eq("user_id", user.id)
      .eq("path", written.path)
      .maybeSingle();
    if (existing) {
      await supabase.from("project_files").update({ size: written.size }).eq("id", existing.id).eq("user_id", user.id);
    } else {
      await supabase.from("project_files").insert({
        project_id: projectId,
        user_id: user.id,
        path: written.path,
        size: written.size
      });
    }
    await supabase
      .from("projects")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", projectId)
      .eq("user_id", user.id);

    return NextResponse.json({ ok: true, path: written.path, size: written.size });
  }

  return NextResponse.json({ ok: false, error: `Unknown tool: ${tool}` }, { status: 400 });
}
