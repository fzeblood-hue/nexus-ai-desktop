import { NextRequest, NextResponse } from "next/server";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 8 * 1024 * 1024;
const RECOGNIZE_TIMEOUT_MS = 20_000;

const PS_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8",
  "Add-Type -AssemblyName System.Speech",
  "$path = $args[0]",
  // SetInputToWaveFile throws 'No audio input is supplied' on some Windows builds —
  // opening the file as a stream and using SetInputToWaveStream works reliably.
  "$stream = [System.IO.File]::OpenRead($path)",
  "try {",
  "  $engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine",
  "  $engine.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))",
  "  $engine.SetInputToWaveStream($stream)",
  "  $parts = @()",
  "  for ($i = 0; $i -lt 30; $i++) {",
  "    $res = $engine.Recognize()",
  "    if ($null -eq $res) { break }",
  "    if ($res.Text) { $parts += $res.Text }",
  "  }",
  "  $engine.Dispose()",
  "  if ($parts.Count -gt 0) { Write-Output ($parts -join ' ') }",
  "} finally {",
  "  $stream.Close()",
  "}"
].join("\n");

function hasPowerShell(): boolean {
  return process.platform === "win32";
}

function recognizeWithWindowsSpeech(wavPath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    // Keep temp names short — SAPI fails on very long paths under AppData\Temp.
    const scriptPath = path.join(os.tmpdir(), `nstt-${crypto.randomBytes(3).toString("hex")}.ps1`);
    try {
      fs.writeFileSync(scriptPath, PS_SCRIPT, "utf8");
    } catch (e) {
      reject(new Error(e instanceof Error ? e.message : "Could not prepare speech recognizer"));
      return;
    }
    const child = spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptPath, wavPath],
      { windowsHide: true }
    );
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // ignore
      }
      cleanup();
      reject(new Error("Speech recognition timed out — try a shorter clip."));
    }, RECOGNIZE_TIMEOUT_MS);
    const cleanup = () => {
      clearTimeout(timer);
      try {
        fs.unlinkSync(scriptPath);
      } catch {
        // ignore
      }
    };
    child.stdout?.on("data", (d) => {
      stdout += d.toString("utf8");
    });
    child.stderr?.on("data", (d) => {
      stderr += d.toString("utf8");
    });
    child.on("error", (err) => {
      cleanup();
      reject(new Error(`Speech recognizer failed to start: ${err.message}`));
    });
    child.on("close", (code) => {
      cleanup();
      if (code !== 0) {
        reject(new Error(`Speech recognizer exited with code ${code}${stderr ? `: ${stderr.slice(0, 200)}` : ""}`));
        return;
      }
      resolve(stdout.replace(/\r/g, "").trim());
    });
  });
}

export async function POST(request: NextRequest) {
  // 1. Authenticate
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // 2. Rate limit
  const rl = rateLimit(`stt:${user.id}`, 40, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many transcriptions — wait a moment and try again." },
      { status: 429, headers: { "Retry-After": String(Math.ceil((rl.resetAt - Date.now()) / 1000)) } }
    );
  }

  if (!hasPowerShell()) {
    return NextResponse.json(
      { error: "Local speech recognition is only available on Windows. Open Nexus AI in Chrome or Edge for voice, or type instead." },
      { status: 501 }
    );
  }

  // 3. Read the uploaded WAV
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Invalid upload body" }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof Blob)) {
    return NextResponse.json({ error: "No audio file was uploaded" }, { status: 400 });
  }
  if (file.size === 0) {
    return NextResponse.json({ error: "The recording was empty — try again." }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: "Recording is too long — keep voice clips under 20 seconds." }, { status: 413 });
  }

  const buf = Buffer.from(await file.arrayBuffer());
  // Basic WAV sanity check (RIFF....WAVE)
  if (buf.length < 44 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") {
    return NextResponse.json({ error: "Unsupported audio format — expected a WAV recording." }, { status: 400 });
  }

  const wavPath = path.join(os.tmpdir(), `nstt-${crypto.randomBytes(3).toString("hex")}.wav`);
  try {
    await fs.promises.writeFile(wavPath, buf);
    console.log(`[stt] recognizing ${buf.length} bytes at ${wavPath}`);
    const text = await recognizeWithWindowsSpeech(wavPath);
    console.log(`[stt] result: ${JSON.stringify(text).slice(0, 200)}`);
    return NextResponse.json({ text }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[stt] failed:", e instanceof Error ? e.message : e);
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Speech recognition failed" },
      { status: 500 }
    );
  } finally {
    try {
      await fs.promises.unlink(wavPath);
    } catch {
      // ignore
    }
  }
}
