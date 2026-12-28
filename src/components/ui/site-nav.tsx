"use client";

import Link from "next/link";
import { ArrowRight, Download } from "lucide-react";
import { NexusLogo } from "@/components/ui/logo";
import { useScrolled } from "@/components/ui/motion-kit";
import { cn } from "@/lib/utils";

export function SiteNav() {
  const scrolled = useScrolled(28);
  return (
    <div className="navbar-wrap">
      <header
        className={cn(
          "navbar-full flex w-full max-w-6xl items-center justify-between px-6 py-5",
          scrolled && "is-pill px-5 py-2.5"
        )}
      >
        <Link href="/" aria-label="Nexus AI home" className="shrink-0">
          <NexusLogo size={scrolled ? "sm" : "lg"} />
        </Link>
        <nav className="flex items-center gap-1.5 sm:gap-2">
          <Link href="/#features" className="btn-ghost hidden md:inline-flex">Features</Link>
          <Link href="/#faq" className="btn-ghost hidden md:inline-flex">FAQ</Link>
          <Link href="/download" className="desktop-hidden btn-ghost hidden sm:inline-flex">
            <Download className="h-4 w-4" /> Download
          </Link>
          <Link href="/login" className="btn-ghost">
            Sign in
          </Link>
          <Link href="/register" className="btn-primary">
            Get started
            <ArrowRight className="h-4 w-4" />
          </Link>
        </nav>
      </header>
    </div>
  );
}
