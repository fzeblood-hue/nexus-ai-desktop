import Link from "next/link";
import fs from "fs";
import path from "path";
import {
  ArrowRight,
  ArrowLeft,
  Monitor,
  FolderOpen,
  Terminal,
  Camera,
  Clipboard,
  ShieldCheck,
  CheckCircle2,
  Download as DownloadIcon,
  Sparkles
} from "lucide-react";
import { NexusLogo } from "@/components/ui/logo";
import { Aurora } from "@/components/ui/aurora";
import { SITE_URL } from "@/lib/site";
import { getSessionUser } from "@/lib/supabase/server";

export const metadata = {
  title: "Download the desktop app",
  description:
    "Download Nexus AI Desktop for Windows — let the assistant read and write files, run commands, capture your screen and control your computer, with your approval on every action.",
  alternates: { canonical: "/download" }
};

export const dynamic = "force-dynamic";

interface Artifact {
  name: string;
  file: string;
  sizeMB: string;
  platform: string;
  kind: "installer" | "portable";
}

function sortArtifacts(list: Artifact[]): Artifact[] {
  return list.sort((a, b) =>
    a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "installer" ? -1 : 1
  );
}

function listLocalArtifacts(): Artifact[] {
  const dir = path.join(process.cwd(), "public", "downloads");
  try {
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((f) => /\.(exe|msi|dmg|zip|AppImage)$/i.test(f))
      .map((name) => {
        const stat = fs.statSync(path.join(dir, name));
        const platform = /\.(exe|msi)$/i.test(name) ? "Windows" : /\.dmg$/i.test(name) ? "macOS" : /AppImage$/i.test(name) ? "Linux" : "Package";
        const kind: Artifact["kind"] = /setup|installer/i.test(name) ? "installer" : "portable";
        return {
          name,
          file: `/downloads/${encodeURIComponent(name)}`,
          sizeMB: `${(stat.size / (1024 * 1024)).toFixed(1)} MB`,
          platform,
          kind
        };
      });
  } catch {
    return [];
  }
}

/**
 * Hosted builds on the public GitHub release. `public/downloads/` is ignored by
 * git so deployed servers have no local installer — these links keep the page
 * working on the live site. Override with NEXT_PUBLIC_DOWNLOAD_BASE for mirrors.
 */
const RELEASE_BASE = (
  process.env.NEXT_PUBLIC_DOWNLOAD_BASE ||
  "https://github.com/fzeblood-hue/nexus-ai-desktop/releases/download/v1.0.0"
).replace(/\/+$/, "");

const RELEASE_ARTIFACTS: Artifact[] = [
  {
    name: "Nexus-AI-Desktop-Setup-1.0.0.exe",
    file: `${RELEASE_BASE}/Nexus-AI-Desktop-Setup-1.0.0.exe`,
    sizeMB: "116 MB",
    platform: "Windows",
    kind: "installer"
  },
  {
    name: "Nexus-AI-Desktop-1.0.0.exe",
    file: `${RELEASE_BASE}/Nexus-AI-Desktop-1.0.0.exe`,
    sizeMB: "106 MB",
    platform: "Windows",
    kind: "portable"
  }
];

function listArtifacts(): Artifact[] {
  const byName = new Map<string, Artifact>();
  for (const a of RELEASE_ARTIFACTS) byName.set(a.name, a);
  for (const a of listLocalArtifacts()) byName.set(a.name, a);
  return sortArtifacts([...byName.values()]);
}

const capabilities = [
  {
    icon: FolderOpen,
    title: "Read & write your files",
    text: "Browse folders, open documents, create and edit files, search by name, and send files to the recycle bin — all with your approval."
  },
  {
    icon: Terminal,
    title: "Run commands for you",
    text: "PowerShell on Windows (bash on macOS/Linux). Ask for a script and Nexus runs it, shows you the output, and fixes errors."
  },
  {
    icon: Camera,
    title: "See your screen",
    text: "Take a screenshot on request so the assistant can look at what you're working on and guide or fix it."
  },
  {
    icon: Clipboard,
    title: "Clipboard & apps",
    text: "Read or write the clipboard, open files and folders in their default app, and launch links in your browser."
  },
  {
    icon: Monitor,
    title: "System awareness",
    text: "Check OS, CPU, memory, screen size and running processes to diagnose problems or plan cleanups."
  },
  {
    icon: ShieldCheck,
    title: "You stay in control",
    text: "Every tool call asks for permission first (Allow once / Always allow / Deny). Nothing runs behind your back."
  }
];

const steps = [
  "Download and run the Windows executable (unsigned build — choose “More info → Run anyway” if SmartScreen warns).",
  "Open the app — it hands sign-in to your browser and brings you straight back once you're done.",
  "Turn on the “Control PC” toggle in the chat composer and ask Nexus to do something on your computer.",
  "Approve each tool call when prompted. Results stream straight back into the chat."
];

export default async function DownloadPage() {
  const user = await getSessionUser().catch(() => null);
  const artifacts = listArtifacts();
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Nexus AI Desktop",
    operatingSystem: "Windows",
    applicationCategory: "UtilitiesApplication",
    description:
      "Desktop client for Nexus AI with approved local computer control: files, shell commands, screen capture and clipboard.",
    url: `${SITE_URL}/download`,
    downloadUrl: artifacts[0]
      ? /^https?:\/\//.test(artifacts[0].file)
        ? artifacts[0].file
        : `${SITE_URL}${artifacts[0].file}`
      : `${SITE_URL}/download`,
    softwareVersion: "1.0.0",
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" }
  };

  return (
    <div className="relative min-h-screen overflow-hidden bg-ink-950">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <Aurora />

      <header className="relative mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <Link href="/" aria-label="Nexus AI home">
          <NexusLogo size="lg" />
        </Link>
        <nav className="flex items-center gap-2">
          <Link href="/" className="btn-ghost desktop-hidden">
            <ArrowLeft className="h-4 w-4" /> Home
          </Link>
          {user ? (
            <Link href="/dashboard" className="btn-primary">
              Open workspace <ArrowRight className="h-4 w-4" />
            </Link>
          ) : (
            <Link href="/login" className="btn-secondary">
              Sign in
            </Link>
          )}
        </nav>
      </header>

      <section className="relative mx-auto max-w-4xl px-6 pb-14 pt-10 text-center sm:pt-16">
        <span className="chip mx-auto mb-6 flex w-fit items-center gap-1.5 border-violet-500/30 bg-violet-500/10 px-3.5 py-1 text-violet-200">
          <Monitor className="h-3 w-3" /> Nexus AI Desktop · Windows
        </span>
        <h1 className="font-display text-4xl font-semibold leading-[1.05] tracking-[-0.03em] sm:text-6xl">
          Your AI, <span className="text-shimmer">on your computer.</span>
        </h1>
        <p className="mx-auto mt-6 max-w-2xl text-[16px] leading-relaxed text-muted">
          The desktop app does what a website can&apos;t: it reaches files, runs commands, captures the
          screen and opens apps on your machine — one clear permission prompt at a time.
        </p>

        {user && (
          <p className="mx-auto mb-4 w-fit rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-1.5 text-xs text-emerald-200">
            Signed in as {user.email} — download the build, then open the app to pick up your projects.
          </p>
        )}

        <div className="desktop-only panel mx-auto mb-4 max-w-xl border-emerald-500/25 bg-emerald-500/5 p-5 text-sm text-muted">
          <p className="font-medium text-emerald-200">You&apos;re already running Nexus AI Desktop.</p>
          <p className="mt-1.5 text-[13px]">
            Download links are hidden inside the app. Use this page in a browser to install Nexus on
            another computer.
          </p>
        </div>

        <div className="mt-9 space-y-3">
          {artifacts.length > 0 ? (
            artifacts.map((a) => (
              <a
                key={a.name}
                href={a.file}
                download
                className={
                  a.kind === "installer"
                    ? "desktop-hidden btn-primary mx-auto flex w-fit items-center gap-2.5 px-7 py-3.5 text-[15px] shadow-[0_0_60px_-14px_rgba(139,92,246,0.9)]"
                    : "desktop-hidden btn-secondary mx-auto flex w-fit items-center gap-2.5 px-6 py-3 text-[14px]"
                }
              >
                <DownloadIcon className="h-4 w-4" />
                {a.kind === "installer" ? "Install for " : "Portable build for "}
                {a.platform} — {a.sizeMB}
              </a>
            ))
          ) : (
            <div className="panel mx-auto max-w-xl p-6 text-sm text-muted">
              <p className="font-medium text-fg">Builds aren&apos;t published yet.</p>
              <p className="mt-1.5">
                Build the desktop app from source with{" "}
                <code className="rounded bg-ink-800 px-1.5 py-0.5 text-xs">cd desktop &amp;&amp; npm install &amp;&amp; npm run dist</code>{" "}
                and copy the output exe into <code className="rounded bg-ink-800 px-1.5 py-0.5 text-xs">public/downloads/</code>.
              </p>
            </div>
          )}
          <p className="text-xs text-muted/70">
            Windows 10/11 · 64-bit · v1.0.0. Connects to your Nexus workspace in the app window.
          </p>
        </div>
      </section>

      <section className="relative mx-auto max-w-6xl px-6 pb-16">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {capabilities.map((c) => (
            <div key={c.title} className="panel panel-hover p-6">
              <span className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl border border-violet-500/25 bg-violet-500/10 text-violet-300">
                <c.icon className="h-5 w-5" />
              </span>
              <h3 className="font-display text-[16px] font-semibold tracking-tight">{c.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted">{c.text}</p>
            </div>
          ))}
        </div>

        <div className="panel mt-8 p-6 sm:p-8">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold tracking-tight">
            <Sparkles className="h-4 w-4 text-violet-400" /> How it works
          </h2>
          <ol className="mt-4 space-y-3">
            {steps.map((s, i) => (
              <li key={i} className="flex gap-3 text-sm leading-relaxed text-muted">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-violet-600/20 text-[11px] font-semibold text-violet-200">
                  {i + 1}
                </span>
                {s}
              </li>
            ))}
          </ol>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            {!user && (
              <Link href="/register" className="btn-primary">
                Create your account <ArrowRight className="h-4 w-4" />
              </Link>
            )}
            {user ? (
              <Link href="/dashboard" className="btn-secondary">
                Open workspace
              </Link>
            ) : (
              <Link href="/login" className="btn-secondary">
                Sign in
              </Link>
            )}
            <span className="inline-flex items-center gap-1.5 text-xs text-muted">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> No card required
            </span>
          </div>
        </div>
      </section>

      <footer className="relative border-t border-ink-700/70 py-8 text-center text-xs text-muted/70">
        © {new Date().getFullYear()} Nexus AI · <Link href="/" className="hover:text-fg">Home</Link>
      </footer>
    </div>
  );
}
