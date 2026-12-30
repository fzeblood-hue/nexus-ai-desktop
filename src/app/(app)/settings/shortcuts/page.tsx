"use client";

import { Keyboard } from "lucide-react";

const SHORTCUTS: { keys: string[]; action: string; where: string }[] = [
  { keys: ["Ctrl", "K"], action: "Search chats and projects", where: "Anywhere" },
  { keys: ["Ctrl", "Shift", "O"], action: "Start a new chat", where: "Anywhere" },
  { keys: ["Ctrl", ","], action: "Open Settings", where: "Anywhere" },
  { keys: ["Enter"], action: "Send message", where: "Chat composer" },
  { keys: ["Shift", "Enter"], action: "New line in message", where: "Chat composer" },
  { keys: ["Esc"], action: "Close dialogs, menus and search", where: "Anywhere" }
];

export default function ShortcutsSettingsPage() {
  return (
    <div className="panel p-6">
      <div className="flex items-center gap-2.5">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-violet-500/30 bg-violet-600/15 text-violet-300">
          <Keyboard className="h-4 w-4" />
        </span>
        <div>
          <h2 className="text-base font-semibold">Keyboard shortcuts</h2>
          <p className="text-sm text-muted">Move around Nexus without reaching for the mouse.</p>
        </div>
      </div>

      <ul className="mt-6 divide-y divide-ink-700/50 overflow-hidden rounded-xl border border-ink-700/60">
        {SHORTCUTS.map((s) => (
          <li key={s.action} className="flex flex-wrap items-center gap-3 bg-ink-950/40 px-4 py-3">
            <span className="flex items-center gap-1">
              {s.keys.map((k) => (
                <kbd
                  key={k}
                  className="min-w-[28px] rounded-lg border border-ink-700 bg-ink-900 px-1.5 py-0.5 text-center text-[11px] font-medium text-fg"
                >
                  {k}
                </kbd>
              ))}
            </span>
            <span className="min-w-0 flex-1 text-sm text-fg">{s.action}</span>
            <span className="text-[11px] uppercase tracking-wider text-muted/50">{s.where}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
