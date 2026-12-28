"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Eye, EyeOff, ExternalLink, LogIn, Monitor } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Spinner } from "@/components/ui/spinner";
import { handoffToDesktopApp, sendToAppComplete } from "@/lib/local/takeover";
import { normalizeEmail } from "@/lib/sanitize";

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden>
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z" />
      <path fill="#FBBC05" d="M5.84 14.1A6.6 6.6 0 0 1 5.5 12c0-.73.13-1.44.34-2.1V7.06H2.18A11 11 0 0 0 1 12c0 1.78.43 3.46 1.18 4.94l3.66-2.84z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.18 7.06l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38z" />
    </svg>
  );
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next") || "/dashboard";
  const desktopInBrowser = params.get("desktop") === "1";

  const [desktopReady, setDesktopReady] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [handingOff, setHandingOff] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [lastMethod, setLastMethod] = useState<"google" | "email" | null>(null);
  const [showEmail, setShowEmail] = useState(false);
  const [error, setError] = useState<string | null>(
    params.get("error") ||
      (params.get("setup") === "1"
        ? "Supabase is not configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to .env.local, then restart the server."
        : null)
  );

  // Detect the desktop shell.
  useEffect(() => {
    setDesktopReady(Boolean(window.nexusDesktop?.isDesktop));
  }, []);

  // Remember how this person signed in last time so we can show a "Last used" badge.
  useEffect(() => {
    try {
      const m = localStorage.getItem("nexus-last-auth-method");
      if (m === "google" || m === "email") {
        setLastMethod(m);
        if (m === "email") setShowEmail(true);
      }
    } catch {
      // storage unavailable
    }
  }, []);

  const rememberMethod = (m: "google" | "email") => {
    try {
      localStorage.setItem("nexus-last-auth-method", m);
    } catch {
      // ignore
    }
  };

  // Inside the desktop app: hand sign-in to the system browser (once per minute
  // so cancelling the browser doesn't trap the window in an open loop).
  useEffect(() => {
    if (!desktopReady || desktopInBrowser) return;
    try {
      const key = "nexus-desktop-signin-opened";
      const last = Number(sessionStorage.getItem(key) || 0);
      if (Date.now() - last > 60000) {
        sessionStorage.setItem(key, String(Date.now()));
        void window.nexusDesktop?.openBrowserSignIn?.(next);
        setWaiting(true);
      }
    } catch {
      // ignore storage failures
    }
  }, [desktopReady, desktopInBrowser, next]);

  // Regular browser sign-in page: if a valid session already exists, skip the
  // form and go to the requested page. If the cookie is stale, clear it so the
  // user isn't stuck with an invalid session.
  useEffect(() => {
    if (desktopReady || desktopInBrowser) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/local-auth/user");
        const json = (await res.json().catch(() => ({}))) as { user?: unknown };
        if (cancelled) return;
        if (json.user) {
          router.replace(next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard");
          router.refresh();
        } else {
          await fetch("/api/local-auth/logout", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ scope: "local" })
          }).catch(() => {});
        }
      } catch {
        // ignore network errors — keep the sign-in form available
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [desktopReady, desktopInBrowser, next, router]);

  // In a normal browser at /login?desktop=1: if a session already exists
  // (middleware let this request through), hand it straight back to the app.
  useEffect(() => {
    if (!desktopInBrowser || desktopReady) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/local-auth/user");
        if (!res.ok) return;
        const json = (await res.json().catch(() => ({}))) as { user?: unknown };
        if (cancelled || !json.user) return;
        setHandingOff(true);
        const result = await handoffToDesktopApp(next);
        if (cancelled) return;
        if (result.code) {
          sendToAppComplete(result.code);
        } else {
          setHandingOff(false);
        }
      } catch {
        if (!cancelled) setHandingOff(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [desktopInBrowser, desktopReady, next]);

  const openBrowserSignIn = () => {
    setError(null);
    setWaiting(true);
    try {
      const res = window.nexusDesktop?.openBrowserSignIn?.(next);
      if (res && typeof res.then === "function") {
        void res.then((r) => {
          if (r && r.ok === false) setError(r.error || "Could not open your browser.");
        });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open your browser.");
    }
  };

  const sendToApp = async () => {
    setHandingOff(true);
    setError(null);
    const result = await handoffToDesktopApp(next);
    if (result.code) {
      sendToAppComplete(result.code);
      return;
    }
    setError(result.error || "Could not complete sign-in.");
    setHandingOff(false);
  };

  // ---------- Desktop app window: sign in happens in the browser ----------
  if (desktopReady) {
    return (
      <div className="p-7 text-center sm:p-8">
        <span className="chip mx-auto mb-5 flex w-fit items-center gap-1.5 border-violet-500/30 bg-violet-500/10 text-violet-200">
          <Monitor className="h-3 w-3" /> Nexus AI Desktop
        </span>
        <h1 className="font-display text-[28px] font-semibold tracking-[-0.02em]">Sign in to Nexus</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Your browser opens securely to finish signing in. You&apos;ll be brought right back to the
          app automatically once you&apos;re done.
        </p>

        {error && (
          <div className="mt-5 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-left text-sm text-red-200">
            {error}
          </div>
        )}

        <button type="button" onClick={openBrowserSignIn} className="btn-primary mt-6 w-full">
          <ExternalLink className="h-4 w-4" /> Open browser to sign in
        </button>

        {waiting && (
          <div className="mt-5 flex items-center justify-center gap-2.5 rounded-xl border border-ink-700/70 bg-ink-900/60 px-4 py-3 text-sm text-muted">
            <Spinner className="h-4 w-4" />
            Waiting for sign-in in your browser…
          </div>
        )}

        <p className="mt-5 text-xs leading-relaxed text-muted/70">
          Nothing opened? Click the button above — or make sure your default browser is set.
          New here? Create an account on the sign-in page in your browser.
        </p>
      </div>
    );
  }

  const lastBadge = (
    <span className="rounded-full border border-violet-500/40 bg-violet-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-violet-200">
      Last used
    </span>
  );

  return (
    <div>
      <div className="mb-6">
        <h1 className="font-display text-[28px] font-semibold tracking-[-0.02em]">Welcome back</h1>
        <p className="mt-1.5 text-sm text-muted">Sign in to pick up where you left off.</p>
      </div>

      {desktopInBrowser && (
        <div className="mb-5 flex items-start gap-2 rounded-xl border border-violet-500/30 bg-violet-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-violet-200">
          <Monitor className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Signing in to <span className="font-semibold">Nexus AI Desktop</span> — you&apos;ll be sent
            back to the app automatically.
          </span>
        </div>
      )}

      {error && (
        <div key={error} className="shake-x mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-200">
          {error}
        </div>
      )}

      {handingOff ? (
        <div className="flex flex-col items-center gap-3 py-10 text-center">
          <Spinner className="h-6 w-6" />
          <p className="text-sm text-muted">Returning you to Nexus AI Desktop…</p>
        </div>
      ) : (
        <>
          {/* One screen: the big sign-in buttons first, where the thumb already is. */}
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={async () => {
                setError(null);
                setGoogleLoading(true);
                try {
                  rememberMethod("google");
                  const supabase = createClient();
                  const { error: err } = await supabase.auth.signInWithOAuth({
                    provider: "google",
                    options: {
                      redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`
                    }
                  });
                  if (err) {
                    setError(err.message);
                    setGoogleLoading(false);
                  }
                } catch (e) {
                  setError(e instanceof Error ? e.message : "Could not start Google sign-in");
                  setGoogleLoading(false);
                }
              }}
              disabled={googleLoading}
              className="btn-secondary w-full justify-between px-4 py-3.5 text-[15px]"
            >
              <span className="inline-flex items-center gap-2.5">
                {googleLoading ? <Spinner /> : <GoogleIcon />}
                Continue with Google
              </span>
              {lastMethod === "google" && lastBadge}
            </button>
          </div>

          {showEmail ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setError(null);
                setLoading(true);
                try {
                  const supabase = createClient();
                  const { error: err } = await supabase.auth.signInWithPassword({
                    email: normalizeEmail(email),
                    password
                  });
                  if (err) {
                    setError(err.message);
                    return;
                  }
                  rememberMethod("email");
                  if (desktopInBrowser) {
                    await sendToApp();
                    return;
                  }
                  router.push(next.startsWith("/") ? next : "/dashboard");
                  router.refresh();
                } catch (e) {
                  setError(e instanceof Error ? e.message : "Sign in failed");
                } finally {
                  setLoading(false);
                }
              }}
              className="mt-4 space-y-3"
            >
              <div>
                <label htmlFor="email" className="label">
                  Email {lastMethod === "email" && <span className="ml-1 align-middle">{lastBadge}</span>}
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  autoComplete="email"
                  className="field text-[16px]"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="password" className="label">Password</label>
                  <Link
                    href={desktopInBrowser ? "/forgot-password?desktop=1" : "/forgot-password"}
                    className="mb-1.5 text-xs text-violet-300 hover:text-violet-200"
                  >
                    Forgot password?
                  </Link>
                </div>
                <div className="relative">
                  <input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    required
                    autoComplete="current-password"
                    className="field pr-11 text-[16px]"
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="icon-btn-44 absolute right-2 top-1/2 flex -translate-y-1/2 items-center justify-center text-muted hover:text-fg"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              <button type="submit" disabled={loading} className="btn-primary w-full">
                {loading ? <Spinner /> : <LogIn className="h-4 w-4" />}
                {loading
                  ? "Signing in…"
                  : desktopInBrowser
                    ? "Sign in & return to app"
                    : "Sign in"}
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setShowEmail(true)}
              className="mt-2 flex min-h-[44px] w-full items-center justify-center text-sm text-muted transition hover:text-fg"
            >
              Continue with email
            </button>
          )}

          <p className="mt-8 text-center text-sm text-muted">
            New here?{" "}
            <Link
              href={desktopInBrowser ? "/register?desktop=1" : "/register"}
              className="font-medium text-violet-300 hover:text-violet-200"
            >
              Create an account
            </Link>
          </p>

          <p className="mt-8 text-center text-xs leading-relaxed text-muted/70">
            By continuing you agree to the{" "}
            <Link href="/legal#terms" className="underline hover:text-fg">
              Terms of service
            </Link>{" "}
            and{" "}
            <Link href="/legal#privacy" className="underline hover:text-fg">
              Privacy policy
            </Link>
            .
          </p>
        </>
      )}
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="panel p-7"><Spinner className="mx-auto" /></div>}>
      <LoginForm />
    </Suspense>
  );
}
