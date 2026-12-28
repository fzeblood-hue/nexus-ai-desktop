import fs from "node:fs";
import path from "node:path";
import { projectsDir, readDb, writeDb } from "@/lib/local/store";

/**
 * Project file workspace — every file the AI builds for the user (websites, apps,
 * scripts) lives on disk under data/projects/<project-id>/ and is indexed in the
 * projects + project_files tables.
 */

export const MAX_FILE_BYTES = 512 * 1024;
export const MAX_FILES_PER_SYNC = 40;
export const MAX_FILES_PER_PROJECT = 300;

export interface ExtractedFile {
  path: string;
  content: string;
  language: string;
}

export interface StoredFile {
  path: string;
  size: number;
  content: string | null;
}

/** Normalize a user/AI supplied relative path into a safe posix path, or null. */
export function safeRelPath(input: unknown): string | null {
  if (typeof input !== "string") return null;
  let p = input.trim().replace(/\\/g, "/");
  if (!p) return null;
  p = p.replace(/^[a-zA-Z]:\//, "");
  p = p.replace(/^\.?\//, "").replace(/^\/+/, "");
  const parts = p.split("/").filter((s) => s && s !== ".");
  if (parts.length === 0 || parts.length > 8) return null;
  if (parts.some((s) => s === "..")) return null;
  const joined = parts.join("/");
  if (joined.length > 180) return null;
  if (/[<>:"|?*\u0000-\u001f]/.test(joined)) return null;
  if (joined.endsWith("/") || joined.endsWith(".")) return null;
  return joined;
}

/**
 * Turn a project name into a friendly Windows/macOS/Linux-safe folder name.
 * The folder keeps the project's own name ("Greenville Bot" stays
 * "Greenville Bot", only illegal filesystem characters get cleaned).
 * Used for data/projects/<folder> so the folder on disk matches the project
 * instead of a UUID.
 */
export function projectFolderSlug(name: string): string {
  const base = String(name ?? "")
    .normalize("NFKC")
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60)
    .replace(/[. ]+$/g, "");
  if (!base) return "project";
  // Windows reserved device names can't be folder names.
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(base)) return `${base} project`;
  return base;
}

/** Pick a folder name for this project that no other project is using. */
function uniqueFolderName(
  projects: Record<string, unknown>[],
  selfId: string,
  name: string
): string {
  const taken = new Set<string>();
  for (const p of projects) {
    if (String(p.id) === selfId) continue;
    const f = typeof p.folder === "string" && p.folder ? p.folder : projectFolderSlug(String(p.name ?? ""));
    taken.add(f.toLowerCase());
  }
  const base = projectFolderSlug(name);
  if (!taken.has(base.toLowerCase())) return base;
  for (let i = 2; i < 1000; i++) {
    const next = `${base} (${i})`;
    if (!taken.has(next.toLowerCase())) return next;
  }
  return `${base} (${Date.now()})`;
}

/**
 * Folder for a project: data/projects/<project-name-slug>. The name is
 * remembered on the project row (folder) so renames move the folder and two
 * projects with the same name never collide. Legacy UUID folders are migrated
 * to the friendly name on first access.
 */
export function projectDir(projectId: string): string | null {
  const safe = projectId.replace(/[^a-zA-Z0-9_-]/g, "");
  if (!safe || safe !== projectId) return null;
  const root = projectsDir();

  let db: ReturnType<typeof readDb> | null = null;
  try {
    db = readDb();
  } catch {
    db = null;
  }
  if (!db) return path.join(root, safe);
  const row = db.projects.find((p) => String(p.id) === safe);
  if (!row) return path.join(root, safe);

  const desired = uniqueFolderName(db.projects, safe, String(row.name ?? ""));
  const current = typeof row.folder === "string" && row.folder ? row.folder : null;
  const desiredPath = path.join(root, desired);
  const legacyPath = path.join(root, safe);

  // Move an existing folder when the name changed (or a legacy UUID folder).
  const source = current && current !== desired ? path.join(root, current) : null;
  if (desired !== safe && !current && fs.existsSync(legacyPath) && !fs.existsSync(desiredPath)) {
    try {
      fs.renameSync(legacyPath, desiredPath);
    } catch {
      // a file may be open in another app — the write path will retry later
    }
  } else if (source && source !== desiredPath && fs.existsSync(source) && !fs.existsSync(desiredPath)) {
    try {
      fs.renameSync(source, desiredPath);
    } catch {
      // keep the old folder; next access retries
    }
  }

  if (row.folder !== desired) {
    row.folder = desired;
    try {
      writeDb(db);
    } catch {
      // ignore persistence failures — the folder still resolves
    }
  }
  // Make sure the folder actually exists on disk so "Open folder" and the
  // desktop project bundle always find it, even for an empty project.
  try {
    fs.mkdirSync(desiredPath, { recursive: true });
  } catch {
    // ignore
  }
  return desiredPath;
}

function resolveInside(projectId: string, relPath: string): { full: string; rel: string } | null {
  const rel = safeRelPath(relPath);
  if (!rel) return null;
  const dir = projectDir(projectId);
  if (!dir) return null;
  const full = path.resolve(dir, rel);
  const root = path.resolve(dir);
  if (full !== root && !full.startsWith(root + path.sep)) return null;
  return { full, rel };
}

export function writeProjectFile(
  projectId: string,
  relPath: string,
  content: string
): { ok: true; path: string; size: number } | { ok: false; error: string } {
  const target = resolveInside(projectId, relPath);
  if (!target) return { ok: false, error: "Invalid file path" };
  if (typeof content !== "string") return { ok: false, error: "Invalid content" };
  const bytes = Buffer.byteLength(content, "utf-8");
  if (bytes > MAX_FILE_BYTES) {
    return { ok: false, error: `File too large (max ${Math.round(MAX_FILE_BYTES / 1024)} KB)` };
  }
  try {
    fs.mkdirSync(path.dirname(target.full), { recursive: true });
    fs.writeFileSync(target.full, content, "utf-8");
    return { ok: true, path: target.rel, size: bytes };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Write failed" };
  }
}

export function readProjectFile(projectId: string, relPath: string): string | null {
  const target = resolveInside(projectId, relPath);
  if (!target) return null;
  try {
    const stat = fs.statSync(target.full);
    if (!stat.isFile()) return null;
    return fs.readFileSync(target.full, "utf-8");
  } catch {
    return null;
  }
}

export function deleteProjectFile(projectId: string, relPath: string): boolean {
  const target = resolveInside(projectId, relPath);
  if (!target) return false;
  try {
    fs.unlinkSync(target.full);
    return true;
  } catch {
    return false;
  }
}

export function removeProjectDir(projectId: string): void {
  const dir = projectDir(projectId);
  if (!dir) return;
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // ignore
  }
}

/* ------------------------------------------------------------------ */
/* Code-block → file extraction                                        */
/* ------------------------------------------------------------------ */

const LANG_FALLBACK: Record<string, string> = {
  html: "index.html",
  htm: "index.html",
  css: "styles.css",
  scss: "styles.scss",
  sass: "styles.sass",
  less: "styles.less",
  js: "script.js",
  javascript: "script.js",
  mjs: "script.mjs",
  cjs: "script.cjs",
  jsx: "App.jsx",
  ts: "index.ts",
  typescript: "index.ts",
  tsx: "App.tsx",
  json: "data.json",
  jsonc: "data.json",
  md: "README.md",
  markdown: "README.md",
  py: "main.py",
  python: "main.py",
  sh: "run.sh",
  bash: "run.sh",
  zsh: "run.sh",
  yml: "config.yml",
  yaml: "config.yaml",
  sql: "schema.sql",
  vue: "App.vue",
  svelte: "App.svelte",
  txt: "notes.txt",
  xml: "data.xml",
  svg: "image.svg",
  csv: "data.csv",
  toml: "config.toml",
  ini: "config.ini",
  go: "main.go",
  rs: "main.rs",
  java: "Main.java",
  kt: "Main.kt",
  c: "main.c",
  h: "main.h",
  cpp: "main.cpp",
  hpp: "main.hpp",
  cs: "Program.cs",
  php: "index.php",
  rb: "app.rb",
  swift: "main.swift",
  dart: "main.dart",
  lua: "main.lua",
  r: "main.r",
  prisma: "schema.prisma",
  graphql: "schema.graphql",
  gql: "schema.graphql",
  astro: "index.astro",
  env: ".env",
  dockerfile: "Dockerfile",
  gitignore: ".gitignore"
};

const KNOWN_EXT =
  "html|htm|css|scss|sass|less|js|mjs|cjs|jsx|ts|tsx|json|md|markdown|py|sh|bash|zsh|yml|yaml|sql|vue|svelte|txt|xml|svg|csv|toml|ini|env|go|rs|java|kt|c|h|cpp|hpp|cs|php|rb|swift|dart|lua|r|prisma|graphql|gql|astro|webmanifest|conf|cfg|lock";

const FILENAME_RE = new RegExp(
  `(?:^|[\\s\`*"'(\\[])([A-Za-z0-9_.@\\-][A-Za-z0-9_.@\\-/]*\\.(?:${KNOWN_EXT}))(?=$|[\\s\`*"'),:\\]])`,
  "i"
);

function cleanName(raw: string): string | null {
  let s = raw.trim().replace(/^[`*"'(\\[]+/, "").replace(/[`*"'),:\\\]]+$/, "").replace(/^\.\//, "");
  if (!s) return null;
  s = s.replace(/\\/g, "/");
  const base = s.split("/").pop() ?? "";
  if (!base || base.startsWith(".")) {
    if (base !== ".env" && base !== ".gitignore") return null;
  }
  return safeRelPath(s);
}

function pathFromInfo(info: string, lang: string): string | null {
  // Explicit filename hints: path=..., file=..., filename=..., title=...
  const named = info.match(/(?:path|file|filename|name)\s*=\s*["']?([^\s"']+)["']?/i);
  if (named) {
    const p = cleanName(named[1]);
    if (p) return p;
  }
  const tokens = info.split(/\s+/).filter(Boolean);
  // ```tsx src/App.tsx   or   ```html index.html   (skip the first token = language)
  for (let i = 1; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!tok.includes(".")) continue;
    const p = cleanName(tok);
    if (p) return p;
  }
  // ```html only but language is actually a path? (rare: ```src/App.tsx)
  if (tokens.length === 1 && tokens[0].includes("/") && tokens[0].includes(".")) {
    const p = cleanName(tokens[0]);
    if (p) return p;
  }
  void lang;
  return null;
}

/** Look at up to 3 non-empty lines before the fence for a filename heading. */
function pathFromBefore(before: string): string | null {
  const lines = before.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const tail = lines.slice(-3).reverse();
  for (const line of tail) {
    if (line.startsWith("```")) break;
    // Strip common markdown wrappers
    const cleaned = line.replace(/^#{1,6}\s*/, "").replace(/^(?:file|filename|create|new file)\s*[:\-]\s*/i, "");
    const m = cleaned.match(FILENAME_RE);
    if (m) {
      const p = cleanName(m[1]);
      if (p) return p;
    }
  }
  return null;
}

function uniquePath(used: Set<string>, candidate: string): string {
  if (!used.has(candidate)) {
    used.add(candidate);
    return candidate;
  }
  const slash = candidate.lastIndexOf("/");
  const dir = slash >= 0 ? candidate.slice(0, slash + 1) : "";
  const file = slash >= 0 ? candidate.slice(slash + 1) : candidate;
  const dot = file.lastIndexOf(".");
  const stem = dot > 0 ? file.slice(0, dot) : file;
  const ext = dot > 0 ? file.slice(dot) : "";
  for (let i = 2; i < 1000; i++) {
    const next = `${dir}${stem}-${i}${ext}`;
    if (!used.has(next)) {
      used.add(next);
      return next;
    }
  }
  used.add(candidate);
  return candidate;
}

/**
 * Extract files from an assistant reply: every fenced code block becomes a file.
 * Filenames come from the fence info string (```html index.html), a heading/label
 * right above the fence (### index.html), or the language fallback (index.html,
 * styles.css, script.js, ...). Blocks in the same reply with the same filename
 * overwrite each other (later wins), since models often rewrite a file.
 */
export function extractProjectFiles(markdown: string): ExtractedFile[] {
  if (!markdown || typeof markdown !== "string") return [];
  const out = new Map<string, ExtractedFile>();
  const used = new Set<string>();
  const re = /```([^\n`]*)\r?\n([\s\S]*?)```/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(markdown)) !== null) {
    const info = (match[1] ?? "").trim();
    const content = match[2] ?? "";
    if (!content.trim()) continue;
    if (/^nexus-tool/i.test(info)) continue;
    const first = info.split(/\s+/)[0]?.toLowerCase() ?? "";
    const lang = first.replace(/[^a-z0-9]/g, "") || "txt";

    const before = markdown.slice(Math.max(0, match.index - 400), match.index);
    const explicit = pathFromInfo(info, lang) ?? pathFromBefore(before);
    let rel = explicit ?? LANG_FALLBACK[lang] ?? null;
    if (!rel) {
      // Unknown language with no filename — use the extension itself if it's safe.
      const ext = lang && lang !== "txt" && lang.length <= 10 ? lang : "txt";
      rel = `file.${ext}`;
    }
    // Explicit filenames overwrite earlier blocks for the same path (the model rewrote the file).
    // Fallback names (index.html etc.) get suffixed so two unnamed blocks never clobber each other.
    rel = explicit ? safeRelPath(rel) ?? uniquePath(used, rel) : uniquePath(used, rel);
    used.add(rel);
    out.set(rel, { path: rel, content, language: lang });
    if (out.size >= MAX_FILES_PER_SYNC) break;
  }
  return Array.from(out.values());
}
