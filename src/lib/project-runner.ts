import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/**
 * Run a shell command inside a project folder with a hard timeout and a
 * stripped environment (never inherits server secrets).
 */
export function runProjectShell(
  rootDir: string,
  command: string,
  cwdRel: string,
  timeoutMs: number
): Promise<{ ok: boolean; exitCode: number | null; stdout: string; stderr: string; cwd: string; error?: string }> {
  const MAX_OUT = 12_000;
  const root = path.resolve(rootDir);
  let cwd = root;
  if (cwdRel) {
    const candidate = path.resolve(root, cwdRel);
    if (candidate === root || candidate.startsWith(root + path.sep)) cwd = candidate;
  }
  if (!fs.existsSync(cwd)) {
    return Promise.resolve({
      ok: false,
      exitCode: null,
      stdout: "",
      stderr: "",
      cwd,
      error: `Working folder does not exist: ${cwdRel}`
    });
  }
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
    const finish = (result: {
      ok: boolean;
      exitCode: number | null;
      stdout: string;
      stderr: string;
      cwd: string;
      error?: string;
    }) => {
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
