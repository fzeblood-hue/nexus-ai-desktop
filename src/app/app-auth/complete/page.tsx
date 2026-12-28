"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowUpRight, CheckCircle2, AlertTriangle } from "lucide-react";
import { NexusLogo } from "@/components/ui/logo";
import { Aurora } from "@/components/ui/aurora";
import { Spinner } from "@/components/ui/spinner";

function CompleteInner() {
  const params = useSearchParams();
  const code = params.get("code") || "";
  const deepLink = code ? `nexus://auth?code=${encodeURIComponent(code)}` : "";
  const [opened, setOpened] = useState(false);

  useEffect(() => {
    if (!code) return;
    const t = setTimeout(() => {
      setOpened(true);
      try {
        window.location.href = deepLink;
      } catch {
        // browser blocked the custom protocol — the manual button covers it
      }
    }, 300);
    return () => clearTimeout(t);
  }, [code, deepLink]);

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-ink-950 px-5">
      <Aurora variant="auth" />
      <div className="relative w-full max-w-md">
        <div className="mb-7 flex justify-center">
          <NexusLogo size="lg" />
        </div>
        <div className="panel p-8 text-center">
          {code ? (
            <>
              <span className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
                <CheckCircle2 className="h-5 w-5" />
              </span>
              <h1 className="font-display text-2xl font-semibold tracking-tight">Signed in</h1>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                {opened
                  ? "Opening Nexus AI Desktop…"
                  : "Returning you to Nexus AI Desktop…"}
              </p>
              <a href={deepLink} className="btn-primary mt-6 w-full">
                <ArrowUpRight className="h-4 w-4" /> Open Nexus AI Desktop
              </a>
              <p className="mt-4 flex items-center justify-center gap-2 text-xs text-muted">
                <Spinner className="h-3 w-3" /> You can close this tab once the app opens.
              </p>
            </>
          ) : (
            <>
              <span className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/10 text-amber-300">
                <AlertTriangle className="h-5 w-5" />
              </span>
              <h1 className="font-display text-2xl font-semibold tracking-tight">Sign-in link missing</h1>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                This page needs a one-time code from the app sign-in flow. Go back to Nexus AI Desktop
                and click sign in again.
              </p>
              <Link href="/login" className="btn-secondary mt-6 w-full">
                Go to sign in
              </Link>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function AppAuthCompletePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-ink-950">
          <Spinner />
        </div>
      }
    >
      <CompleteInner />
    </Suspense>
  );
}
