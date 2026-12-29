import { NextRequest, NextResponse } from "next/server";
import { spawn } from "node:child_process";
import fs from "node:fs";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type BrowserId = "system" | "chrome" | "edge" | "brave" | "firefox" | "opera" | "vivaldi" | "arc" | "zen";

interface BrowserSpec {
  id: BrowserId;
  label: string;
  /** Whether this browser supports a private/incognito window flag. */
  privateFlag: string | null;
  winPaths: string[];
  macApp: string | null;
  linuxBins: string[];
}

const BROWSERS: Record<Exclude<BrowserId, "system">, BrowserSpec> = {
  chrome: {
    id: "chrome",
    label: "Chrome",
    privateFlag: "--incognito",
    winPaths: [
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
      `${process.env.LOCALAPPDATA ?? ""}\\Google\\Chrome\\Application\\chrome.exe`
    ],
    macApp: "Google Chrome",
    linuxBins: ["google-chrome", "google-chrome-stable", "chromium"]
  },
  edge: {
    id: "edge",
    label: "Edge",
    privateFlag: "--inprivate",
    winPaths: [
      "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
      "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"
    ],
    macApp: "Microsoft Edge",
    linuxBins: ["microsoft-edge", "microsoft-edge-stable"]
  },
  brave: {
    id: "brave",
    label: "Brave",
    privateFlag: "--incognito",
    winPaths: [
      "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
      "C:\\Program Files (x86)\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
      `${process.env.LOCALAPPDATA ?? ""}\\BraveSoftware\\Brave-Browser\\Application\\brave.exe`
    ],
    macApp: "Brave Browser",
    linuxBins: ["brave-browser", "brave"]
  },
  firefox: {
    id: "firefox",
    label: "Firefox",
    privateFlag: "-private-window",
    winPaths: [
      "C:\\Program Files\\Mozilla Firefox\\firefox.exe",
      "C:\\Program Files (x86)\\Mozilla Firefox\\firefox.exe"
    ],
    macApp: "Firefox",
    linuxBins: ["firefox"]
  },
  opera: {
    id: "opera",
    label: "Opera",
    privateFlag: "--private",
    winPaths: [
      `${process.env.LOCALAPPDATA ?? ""}\\Programs\\Opera\\launcher.exe`,
      `${process.env.LOCALAPPDATA ?? ""}\\Programs\\Opera\\opera.exe`,
      "C:\\Program Files\\Opera\\launcher.exe"
    ],
    macApp: "Opera",
    linuxBins: ["opera"]
  },
  vivaldi: {
    id: "vivaldi",
    label: "Vivaldi",
    privateFlag: "--incognito",
    winPaths: [
      `${process.env.LOCALAPPDATA ?? ""}\\Vivaldi\\Application\\vivaldi.exe`,
      "C:\\Program Files\\Vivaldi\\Application\\vivaldi.exe"
    ],
    macApp: "Vivaldi",
    linuxBins: ["vivaldi", "vivaldi-stable"]
  },
  arc: {
    id: "arc",
    label: "Arc",
    privateFlag: "--incognito",
    winPaths: [
      `${process.env.LOCALAPPDATA ?? ""}\\Programs\\Arc\\Arc.exe`,
      "C:\\Program Files\\Arc\\Arc.exe"
    ],
    macApp: "Arc",
    linuxBins: []
  },
  zen: {
    id: "zen",
    label: "Zen",
    privateFlag: "-private-window",
    winPaths: [
      `${process.env.LOCALAPPDATA ?? ""}\\Programs\\zen\\zen.exe`,
      "C:\\Program Files\\Zen Browser\\zen.exe"
    ],
    macApp: "Zen",
    linuxBins: ["zen-browser", "zen"]
  }
};

function resolveExecutable(spec: BrowserSpec): string | null {
  if (process.platform === "win32") {
    for (const p of spec.winPaths) {
      if (p && fs.existsSync(p)) return p;
    }
    return null;
  }
  if (process.platform === "darwin") {
    return spec.macApp ? `/Applications/${spec.macApp}.app` : null;
  }
  for (const bin of spec.linuxBins) {
    const dirs = (process.env.PATH ?? "").split(":").filter(Boolean);
    for (const dir of dirs) {
      const full = `${dir}/${bin}`;
      if (fs.existsSync(full)) return full;
    }
  }
  return null;
}

/** Auth / sign-in URLs get the private window under "Auth Incognito". */
function isAuthUrl(target: URL): boolean {
  const host = target.hostname.toLowerCase();
  const path = target.pathname.toLowerCase();
  const authHosts = ["accounts.google.com", "login.microsoftonline.com", "github.com", "appleid.apple.com"];
  if (authHosts.some((h) => host === h || host.endsWith(`.${h}`))) {
    if (host === "github.com") return path.startsWith("/login") || path.startsWith("/signup") || path.startsWith("/session");
    return true;
  }
  const authWords = ["login", "signin", "sign-in", "signup", "sign-up", "auth", "oauth", "verify", "reset-password", "forgot-password"];
  return authWords.some((w) => host.startsWith(w) || host.split(".").some((part) => part === w) || path.includes(`/${w}`));
}

function launch(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    try {
      const child = spawn(command, args, { detached: true, stdio: "ignore", windowsHide: false });
      child.on("error", (err) => reject(err));
      child.unref();
      // Give spawn a beat to surface immediate errors (ENOENT etc.)
      setTimeout(resolve, 150);
    } catch (err) {
      reject(err);
    }
  });
}

async function openWithSystemDefault(url: string): Promise<void> {
  if (process.platform === "win32") {
    // rundll32 takes the URL as a single argv entry with no shell involved, so
    // `&`/`|` inside a URL cannot break out as a cmd.exe command.
    await launch("rundll32.exe", ["url.dll,FileProtocolHandler", url]);
  } else if (process.platform === "darwin") {
    await launch("open", [url]);
  } else {
    await launch("xdg-open", [url]);
  }
}

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const rawUrl = typeof body.url === "string" ? body.url.trim() : "";
  if (!rawUrl || rawUrl.length > 2048) {
    return NextResponse.json({ error: "A valid URL is required" }, { status: 400 });
  }
  if (/[\u0000-\u001f\u007f]/.test(rawUrl)) {
    return NextResponse.json({ error: "Invalid URL" }, { status: 400 });
  }

  let target: URL;
  try {
    target = new URL(rawUrl);
  } catch {
    return NextResponse.json({ error: "Invalid URL" }, { status: 400 });
  }
  if (target.protocol !== "http:" && target.protocol !== "https:") {
    return NextResponse.json({ error: "Only http and https URLs are allowed" }, { status: 400 });
  }

  // Load the user's Obliterated settings.
  const { data: settings } = await supabase
    .from("obliterated_settings")
    .select("tab_mode, preferred_browser")
    .eq("user_id", user.id)
    .maybeSingle();

  const tabMode = (settings?.tab_mode as string | undefined) ?? "auth_incognito";
  const preferred = ((settings?.preferred_browser as string | undefined) ?? "system") as BrowserId;

  const wantPrivate =
    tabMode === "all_incognito" ? true : tabMode === "auth_incognito" ? isAuthUrl(target) : false;

  // Resolve the browser to launch.
  let browser: Exclude<BrowserId, "system"> | null = null;
  if (preferred !== "system" && preferred in BROWSERS) {
    browser = preferred as Exclude<BrowserId, "system">;
  } else if (wantPrivate) {
    // System default can't be forced into private mode; pick the first installed
    // Chromium/Firefox family browser that can open a private window.
    for (const id of ["chrome", "edge", "brave", "firefox"] as const) {
      if (resolveExecutable(BROWSERS[id]!)) {
        browser = id;
        break;
      }
    }
  }

  try {
    if (browser) {
      const spec = BROWSERS[browser] as BrowserSpec;
      const exe = resolveExecutable(spec);
      if (!exe) {
        return NextResponse.json(
          { error: `${spec.label} isn't installed on this machine.` },
          { status: 404 }
        );
      }
      const args: string[] = [];
      if (wantPrivate && spec.privateFlag) args.push(spec.privateFlag);
      args.push("--new-tab", target.toString());
      if (process.platform === "darwin" && spec.macApp) {
        await launch("open", ["-na", spec.macApp, "--args", ...args]);
      } else {
        await launch(exe, args);
      }
      return NextResponse.json({
        launched: true,
        browser: spec.id,
        browserLabel: spec.label,
        private: Boolean(wantPrivate && spec.privateFlag),
        reason: wantPrivate ? "private window" : "normal window"
      });
    }

    await openWithSystemDefault(target.toString());
    return NextResponse.json({
      launched: true,
      browser: "system",
      browserLabel: "System default",
      private: false,
      reason: wantPrivate
        ? "private browser unavailable — opened in the default browser normally"
        : "normal window"
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to launch browser";
    return NextResponse.json({ error: `Could not open browser: ${message}` }, { status: 500 });
  }
}
