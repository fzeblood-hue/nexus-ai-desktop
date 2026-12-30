import { NextRequest, NextResponse } from "next/server";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@/lib/supabase/server";
import { projectDir, safeRelPath } from "@/lib/projects";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Params = { params: Promise<{ id: string }> };

function launch(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    try {
      const child = spawn(command, args, { detached: true, stdio: "ignore", windowsHide: true });
      child.on("error", (err) => reject(err));
      child.unref();
      setTimeout(resolve, 150);
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * Opens a folder in Explorer and makes sure it actually comes to the FRONT.
 *
 * Windows never lets a background process (our Node server) steal focus, so a
 * plain `explorer.exe <folder>` opens the window BEHIND the app — which looks
 * like nothing happened. Worse, every click spawns another hidden window.
 *
 * This PowerShell helper:
 *  1. reuses an existing Explorer window for the same folder if one is open,
 *  2. otherwise launches Explorer for it,
 *  3. restores the window, unlocks the foreground lock (ALT key tap +
 *     AttachThreadInput on the current foreground thread), then calls
 *     SwitchToThisWindow / BringWindowToTop / SetForegroundWindow.
 */
const FOCUS_FOLDER_SCRIPT = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class NxFocus {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern void SwitchToThisWindow(IntPtr hWnd, bool fAltTab);
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(IntPtr hWnd, out int pid);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(int idAttach, int idAttachTo, bool fAttach);
  [DllImport("kernel32.dll")] public static extern int GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
}
"@ -ErrorAction SilentlyContinue
$target = $env:NEXUS_OPEN_TARGET
$want = $target.TrimEnd('\\').ToLower()
function Find-Win {
  try {
    return @((New-Object -ComObject Shell.Application).Windows() | Where-Object {
      try {
        $p = $_.Document.Folder.Self.Path
        $_.HWND -ne 0 -and $p -and ($p.TrimEnd('\\').ToLower() -eq $want)
      } catch { $false }
    })
  } catch { return @() }
}
$wins = Find-Win
if ($wins.Count -eq 0) {
  try { Start-Process -FilePath "explorer.exe" -ArgumentList ('"' + $target + '"') } catch {}
  $deadline = (Get-Date).AddSeconds(6)
  while ($wins.Count -eq 0 -and (Get-Date) -lt $deadline) {
    Start-Sleep -Milliseconds 250
    $wins = Find-Win
  }
}
if ($wins.Count -eq 0) { exit 2 }
$visible = @($wins | Where-Object { [NxFocus]::IsWindowVisible([IntPtr]$_.HWND) })
$w = if ($visible.Count -gt 0) { $visible[0] } else { $wins[0] }
$h = [IntPtr]$w.HWND
$fg = [NxFocus]::GetForegroundWindow()
$fgPid = 0
$fgThread = [NxFocus]::GetWindowThreadProcessId($fg, [ref]$fgPid)
$me = [NxFocus]::GetCurrentThreadId()
[void][NxFocus]::AttachThreadInput($me, $fgThread, $true)
[void][NxFocus]::ShowWindowAsync($h, 9)
[void][NxFocus]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
[void][NxFocus]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
[void][NxFocus]::BringWindowToTop($h)
[NxFocus]::SwitchToThisWindow($h, $true)
[void][NxFocus]::SetForegroundWindow($h)
[void][NxFocus]::AttachThreadInput($me, $fgThread, $false)
`.trim();

/** Focus an existing Explorer window for `target`, or open one and focus it.
 * Resolves only when the helper confirms a real Explorer window exists for
 * the exact folder (exit 0); rejects with the real reason otherwise. */
function openFolderWindows(target: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (process.platform !== "win32") {
      launch(process.platform === "darwin" ? "open" : "xdg-open", [target]).then(resolve, reject);
      return;
    }
    let done = false;
    const finish = (err?: Error) => {
      if (done) return;
      done = true;
      if (err) reject(err);
      else resolve();
    };
    try {
      const child = spawn(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-Command", FOCUS_FOLDER_SCRIPT],
        {
          stdio: ["ignore", "ignore", "pipe"],
          windowsHide: true,
          env: { ...process.env, NEXUS_OPEN_TARGET: path.resolve(target) }
        }
      );
      let stderr = "";
      child.stderr?.on("data", (d) => {
        if (stderr.length < 2000) stderr += String(d);
      });
      child.on("error", (err) => finish(err instanceof Error ? err : new Error(String(err))));
      child.on("exit", (code) => {
        if (code === 0) finish();
        else {
          const detail = stderr.trim().slice(0, 300);
          finish(
            new Error(
              code === 2
                ? `Windows File Explorer did not show a window for ${path.resolve(target)} (no Explorer window appeared).`
                : `Could not open Windows File Explorer for ${path.resolve(target)}${detail ? `: ${detail}` : ` (exit ${code})`}`
            )
          );
        }
      });
      setTimeout(() => finish(new Error("Timed out waiting for Windows File Explorer to open.")), 15000);
    } catch (err) {
      finish(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

function launchFile(abs: string): Promise<void> {
  return new Promise((resolve, reject) => {
    try {
      const child = spawn(
        "powershell",
        [
          "-NoProfile",
          "-NonInteractive",
          "-WindowStyle",
          "Hidden",
          "-Command",
          "Start-Process -LiteralPath $env:NEXUS_OPEN_FILE"
        ],
        {
          detached: true,
          stdio: "ignore",
          windowsHide: true,
          env: { ...process.env, NEXUS_OPEN_FILE: abs }
        }
      );
      child.on("error", (err) => reject(err));
      child.unref();
      setTimeout(resolve, 250);
    } catch (err) {
      reject(err);
    }
  });
}

async function openWithOs(target: string, isDir = false): Promise<void> {
  if (process.platform === "win32") {
    const abs = path.resolve(target);
    if (isDir) {
      // Reuse + foreground an Explorer window for this folder (see helper above).
      await openFolderWindows(abs);
    } else {
      // Open with the file's default app. `Start-Process -LiteralPath` takes the
      // path from the environment (no quoting/escaping problems with spaces,
      // parentheses or & in project folder names like "Untitled project (2)"),
      // unlike `cmd /c start "" <path>` which breaks on such paths from Node.
      await launchFile(abs);
    }
  } else if (process.platform === "darwin") {
    await launch("open", [target]);
  } else {
    await launch("xdg-open", [target]);
  }
}

function findHtmlEntry(dir: string, files: string[]): string | null {
  for (const cand of ["index.html", "index.htm"]) {
    if (fs.existsSync(path.join(dir, cand))) return cand;
  }
  const htmls = files.filter((f) => /\.html?$/i.test(f));
  if (htmls.length === 0) return null;
  htmls.sort((a, b) => {
    const da = a.split("/").length;
    const db = b.split("/").length;
    if (da !== db) return da - db;
    return a.localeCompare(b);
  });
  const first = htmls[0];
  if (fs.existsSync(path.join(dir, first))) return first;
  return null;
}

/** Open a project file (or the project folder) in the user's default app / browser / Explorer. */
export async function POST(request: NextRequest, { params }: Params) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: project } = await supabase
    .from("projects")
    .select("id, name")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });

  // Hosted deployments store project files on the server, not on the user's PC.
  // Tell the client to pull the files down and open them locally instead of
  // trying to launch a folder that only exists inside the server container.
  const isRemoteHost = Boolean(
    process.env.RENDER || process.env.VERCEL || process.env.RAILWAY_ENVIRONMENT || process.env.FLY_APP_NAME
  );
  if (isRemoteHost) {
    return NextResponse.json(
      {
        error: "Project files are stored on the Nexus server — syncing them to this PC.",
        code: "REMOTE_PROJECT",
        name: project.name ?? "project",
        projectId: id
      },
      { status: 409 }
    );
  }

  let body: Record<string, unknown> = {};
  try {
    body = await request.json();
  } catch {
    // empty body → open the entry file
  }

  const dir = projectDir(id);
  if (!dir) return NextResponse.json({ error: "Project folder is unavailable" }, { status: 400 });
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    return NextResponse.json({ error: "Could not access the project folder" }, { status: 500 });
  }

  const { data: rows } = await supabase
    .from("project_files")
    .select("path")
    .eq("project_id", id)
    .eq("user_id", user.id)
    .order("path", { ascending: true });
  const files = (rows ?? []).map((r) => String(r.path));

  const wantFolder = body.folder === true;
  let rel = typeof body.path === "string" && body.path.trim() ? safeRelPath(body.path) : "";
  if (rel === null) return NextResponse.json({ error: "Invalid file path" }, { status: 400 });
  if (wantFolder) {
    rel = "";
  } else if (!rel) {
    // No path given: open the site entry (index.html) if there is one, else the folder.
    rel = findHtmlEntry(dir, files) ?? "";
  }

  const root = path.resolve(dir);
  const target = rel ? path.resolve(root, rel) : root;
  if (target !== root && !target.startsWith(root + path.sep)) {
    return NextResponse.json({ error: "Invalid file path" }, { status: 400 });
  }
  if (!fs.existsSync(target)) {
    return NextResponse.json({ error: "That file hasn't been generated yet — ask the AI to build it first." }, { status: 404 });
  }
  const stat = fs.statSync(target);

  try {
    await openWithOs(target, stat.isDirectory());
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Could not open the file" },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    opened: target,
    rel: rel || null,
    kind: stat.isDirectory() ? "folder" : "file"
  });
}
