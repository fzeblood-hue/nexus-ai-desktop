"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Monitor, RotateCcw, ShieldAlert, ShieldCheck, Wrench } from "lucide-react";
import {
  CONTROL_EVENT,
  getControlEnabled,
  isAutoApproveEnabled,
  isDesktopApp,
  resetToolApprovals,
  setAutoApproveEnabled,
  setControlEnabled
} from "@/lib/control-settings";
import { cn } from "@/lib/utils";
import { DesktopFeatureNotice } from "@/components/ui/desktop-only";

const CAPABILITIES = [
  "Open websites and apps on this computer",
  "Read, write, search and move files",
  "Run PowerShell / bash commands",
  "Take screenshots and read the clipboard",
  "Open project files and folders",
  "List running processes and system info"
];

export default function ComputerSettingsPage() {
  const [desktop, setDesktop] = useState<boolean | null>(null);
  const [control, setControl] = useState(true);
  const [autoApprove, setAutoApprove] = useState(false);

  useEffect(() => {
    setDesktop(isDesktopApp());
    setControl(getControlEnabled());
    setAutoApprove(isAutoApproveEnabled());
    const sync = () => {
      setControl(getControlEnabled());
      setAutoApprove(isAutoApproveEnabled());
    };
    window.addEventListener(CONTROL_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(CONTROL_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const toggleControl = () => {
    const next = !control;
    setControlEnabled(next);
    setControl(next);
  };

  const toggleAuto = () => {
    const next = !autoApprove;
    setAutoApproveEnabled(next);
    setAutoApprove(next);
  };

  const reset = () => {
    resetToolApprovals();
    setAutoApprove(false);
  };

  return (
    <div className="space-y-4">
      {desktop === false && (
        <DesktopFeatureNotice
          title="Computer control is desktop-app only"
          text="The website can't open apps, touch files, run commands or take screenshots on your computer. Download the Nexus AI Desktop app — this setting turns on automatically there."
        />
      )}
      <section className="panel p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-violet-500/30 bg-violet-600/15 text-violet-300">
              <Monitor className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-base font-semibold">Computer control</h2>
              <p className="mt-1 max-w-xl text-sm text-muted">
                Lets Nexus use your computer from chat — open apps and sites, work with files, run
                commands, take screenshots. On by default in the desktop app; switch it off any time.
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={control}
            aria-label="Computer control"
            onClick={toggleControl}
            className={cn(
              "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition",
              control ? "bg-violet-500" : "bg-ink-600"
            )}
          >
            <span
              className={cn(
                "absolute h-4.5 w-4.5 rounded-full bg-white shadow transition-transform",
                control ? "translate-x-5.5" : "translate-x-1"
              )}
            />
          </button>
        </div>

        <div
          className={cn(
            "mt-4 flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs",
            control
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
              : "border-ink-700 bg-ink-900/60 text-muted"
          )}
        >
          {control ? <ShieldCheck className="h-3.5 w-3.5" /> : <ShieldAlert className="h-3.5 w-3.5" />}
          {control
            ? "Computer control is ON. The AI can act on this computer when you approve it."
            : "Computer control is OFF. The AI can still chat, search the web and build project files."}
        </div>

        {desktop === false && (
          <p className="mt-3 text-xs text-muted">
            Local computer actions (apps, files, shell, screenshots) run only inside the{" "}
            <Link href="/download" className="text-violet-300 hover:underline">
              Nexus AI Desktop app
            </Link>
            . Your setting is remembered and turns on automatically when you open the app.
          </p>
        )}
      </section>

      <section className="panel p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-violet-500/30 bg-violet-600/15 text-violet-300">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-base font-semibold">Tool permissions</h2>
              <p className="mt-1 max-w-xl text-sm text-muted">
                Every tool action normally asks for approval. Once you pick <strong>Always allow</strong>{" "}
                in the prompt, Nexus remembers it so you stop being asked.
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoApprove}
            aria-label="Remember tool approvals"
            onClick={toggleAuto}
            className={cn(
              "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition",
              autoApprove ? "bg-violet-500" : "bg-ink-600"
            )}
          >
            <span
              className={cn(
                "absolute h-4.5 w-4.5 rounded-full bg-white shadow transition-transform",
                autoApprove ? "translate-x-5.5" : "translate-x-1"
              )}
            />
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ink-700 bg-ink-900/60 px-3.5 py-2.5 text-xs">
          <span className={cn("flex items-center gap-2", autoApprove ? "text-emerald-300" : "text-muted")}>
            {autoApprove && <Check className="h-3.5 w-3.5" />}
            {autoApprove ? "Approvals remembered — tools run without asking." : "Nexus asks before each tool action."}
          </span>
          <button type="button" onClick={reset} className="btn-secondary px-3 py-1.5 text-xs" disabled={!autoApprove}>
            <RotateCcw className="h-3.5 w-3.5" /> Ask again
          </button>
        </div>
      </section>

      <section className="panel p-6">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <Wrench className="h-4 w-4 text-violet-400" /> What the AI can do when control is on
        </h2>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {CAPABILITIES.map((c) => (
            <li key={c} className="flex items-center gap-2 rounded-xl border border-ink-700/70 bg-ink-900/50 px-3 py-2 text-xs text-muted">
              <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              {c}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-muted/80">
          Web search, page reading and project file saving are built into every chat and never need the
          desktop app.
        </p>
      </section>
    </div>
  );
}
