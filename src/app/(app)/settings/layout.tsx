"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bell,
  Database,
  Flame,
  Gift,
  Keyboard,
  Monitor,
  Palette,
  Shield,
  SlidersHorizontal,
  Sparkles,
  User
} from "lucide-react";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/settings", label: "Profile", icon: User },
  { href: "/settings/security", label: "Security", icon: Shield },
  { href: "/settings/personalization", label: "Personalization", icon: Sparkles },
  { href: "/settings/preferences", label: "AI preferences", icon: SlidersHorizontal },
  { href: "/settings/free", label: "Free models", icon: Gift },
  { href: "/settings/computer", label: "Computer", icon: Monitor },
  { href: "/settings/appearance", label: "Appearance", icon: Palette },
  { href: "/settings/notifications", label: "Notifications", icon: Bell },
  { href: "/settings/obliterated", label: "Obliterated", icon: Flame },
  { href: "/settings/data", label: "Data & privacy", icon: Database },
  { href: "/settings/shortcuts", label: "Shortcuts", icon: Keyboard }
];

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  const isActive = (href: string) => {
    if (href === "/settings") return pathname === "/settings";
    return pathname === href || pathname.startsWith(href + "/");
  };

  return (
    <div className="mx-auto max-w-5xl px-5 py-8 sm:px-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Settings</h1>
        <p className="mt-1.5 text-sm text-muted">Manage your account, preferences and personalization.</p>
      </div>

      <div className="mt-6 flex gap-2 overflow-x-auto pb-2">
        {TABS.map((t) => (
          <Link
            key={t.href}
            href={t.href}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium transition",
              isActive(t.href)
                ? "border-violet-500/50 bg-violet-500/15 text-violet-200"
                : "border-ink-700 bg-ink-850 text-muted hover:text-fg"
            )}
          >
            <t.icon className="h-3.5 w-3.5" />
            {t.label}
          </Link>
        ))}
      </div>

      <div className="mt-5 animate-fade-up">{children}</div>
    </div>
  );
}
