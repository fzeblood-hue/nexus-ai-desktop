"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, Eye, EyeOff, MailCheck, Monitor, UserPlus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Spinner } from "@/components/ui/spinner";
import { handoffToDesktopApp, sendToAppComplete } from "@/lib/local/takeover";
import { normalizeEmail, isValidEmail, normalizeName } from "@/lib/sanitize";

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

export default function RegisterPage() {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [desktopInBrowser, setDesktopInBrowser] = useState(false);
  const [handingOff, setHandingOff] = useState(false);
  const [prefilledFrom, setPrefilledFrom] = useState<string | null>(null);

  useEffect(() => {
    try {
      setDesktopInBrowser(new URLSearchParams(window.location.search).get("desktop") === "1");
    } catch {
      // ignore
    }
  }, []);

  // Coming back from "Fill in with Google": pull the one-shot profile handoff
  // and fill the name + email fields. No account is created and nobody is
  // signed in — the user still chooses their password and confirms the form.
  useEffect(() => {
    let prefill = false;
    try {
      prefill = new URLSearchParams(window.location.search).get("prefill") === "1";
    } catch {
      prefill = false;
    }
    if (!prefill) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/local-auth/prefill");
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          name?: string;
          email?: string;
        };
        if (cancelled || !json.ok) return;
        if (json.name) setFullName(normalizeName(json.name));
        if (json.email) setEmail(normalizeEmail(json.email));
        if (json.email) setPrefilledFrom(json.email);
        setError(null);
        // Clean the query so a refresh doesn't try to reuse the one-shot cookie.
        window.history.replaceState(null, "", window.location.pathname);
        document.getElementById("password")?.focus();
      } catch {
        // ignore — the form still works normally
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Already signed in? Skip the form and go to the dashboard.
  useEffect(() => {
    if (desktopInBrowser) return;
    let prefill = false;
    try {
      prefill = new URLSearchParams(window.location.search).get("prefill") === "1";
    } catch {
      prefill = false;
    }
    if (prefill) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/local-auth/user");
        const json = (await res.json().catch(() => ({}))) as { user?: unknown };
        if (cancelled) return;
        if (json.user) {
          router.replace("/dashboard");
          router.refresh();
        } else {
          await fetch("/api/local-auth/logout", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ scope: "local" })
          }).catch(() => {});
        }
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [desktopInBrowser, router]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!ageConfirmed) {
      setError("You must confirm you are at least 13 years old (16 in the EEA/UK) to create an account.");
      return;
    }
    const cleanEmail = normalizeEmail(email);
    if (!isValidEmail(cleanEmail)) {
      setError("Enter a valid email address.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (password.length > 128) {
      setError("Password must be 128 characters or fewer.");
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      const supabase = createClient();
      const { data, error: err } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          data: {
            full_name: normalizeName(fullName),
            age_confirmed: true,
            age_confirmed_at: new Date().toISOString(),
            terms_accepted_at: new Date().toISOString()
          },
          emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent("/dashboard")}`
        }
      });
      if (err) {
        setError(err.message);
        return;
      }
      if (data.session) {
        if (desktopInBrowser) {
          setHandingOff(true);
          const result = await handoffToDesktopApp("/dashboard");
          if (result.code) {
            sendToAppComplete(result.code);
            return;
          }
          setHandingOff(false);
          setError(result.error || "Could not return to the desktop app.");
          return;
        }
        router.push("/dashboard");
        router.refresh();
      } else {
        setSentTo(email);
      }
    } finally {
      setLoading(false);
    }
  };

  // Google here only FILLS THE FORM (name + email from the Google account).
  // It does not sign the person in or create an account — they still pick a
  // password, confirm the age checkbox and press "Create account".
  const onGoogle = () => {
    setError(null);
    setGoogleLoading(true);
    try {
      const qs = new URLSearchParams({ prefill: "1", next: "/dashboard" });
      if (desktopInBrowser) qs.set("desktop", "1");
      window.location.href = `/api/local-auth/google?${qs.toString()}`;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open Google");
      setGoogleLoading(false);
    }
  };

  if (sentTo) {
    return (
      <div className="panel p-7 text-center">
        <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-violet-500/30 bg-violet-500/10 text-violet-300">
          <MailCheck className="h-5 w-5" />
        </span>
        <h1 className="text-xl font-semibold tracking-tight">Check your inbox</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          We sent a verification link to <span className="text-fg">{sentTo}</span>. Open it to activate
          your account.
        </p>
        <Link
          href={`/verify-email?email=${encodeURIComponent(sentTo)}`}
          className="btn-secondary mt-6 w-full"
        >
          Didn&apos;t get it? Resend email
        </Link>
        <p className="mt-5 text-center text-sm text-muted">
          Already verified?{" "}
          <Link href="/login" className="font-medium text-violet-300 hover:text-violet-200">
            Sign in
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div>
      <h1 className="font-display text-[28px] font-semibold tracking-[-0.02em]">Create your account</h1>
      <p className="mt-1.5 text-sm text-muted">Every model in one private workspace.</p>

      {desktopInBrowser && (
        <div className="mt-5 flex items-start gap-2 rounded-xl border border-violet-500/30 bg-violet-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-violet-200">
          <Monitor className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Creating your <span className="font-semibold">Nexus AI Desktop</span> account — you&apos;ll
            be sent back to the app automatically after signing up.
          </span>
        </div>
      )}

      {prefilledFrom && (
        <div className="mt-5 flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Filled in from <span className="font-semibold">{prefilledFrom}</span>. Pick a password
            below and create your account.
          </span>
        </div>
      )}

      {error && (
        <div
          key={error}
          role="alert"
          className="shake-x mt-5 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-200"
        >
          {error}
        </div>
      )}

      <form onSubmit={onSubmit} className="mt-6 space-y-4">
        <div>
          <label htmlFor="name" className="label">Full name</label>
          <input
            id="name"
            type="text"
            autoComplete="name"
            maxLength={100}
            className="field"
            placeholder="Ada Lovelace"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="email" className="label">Email</label>
          <input
            id="email"
            type="email"
            required
            autoComplete="email"
            maxLength={254}
            className="field"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="password" className="label">Password</label>
          <div className="relative">
            <input
              id="password"
              type={showPassword ? "text" : "password"}
              required
              minLength={8}
              autoComplete="new-password"
              maxLength={128}
              className="field pr-11"
              placeholder="At least 8 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted hover:text-fg"
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>
        <div>
          <label htmlFor="confirm" className="label">Confirm password</label>
          <input
            id="confirm"
            type={showPassword ? "text" : "password"}
            required
            autoComplete="new-password"
            maxLength={128}
            className="field"
            placeholder="Repeat your password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </div>
        <label className="flex items-start gap-2.5 text-xs leading-relaxed text-muted">
          <input
            type="checkbox"
            checked={ageConfirmed}
            onChange={(e) => setAgeConfirmed(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 rounded border-ink-600 bg-ink-900 accent-violet-500"
            required
          />
          <span>
            I confirm I am at least <span className="text-fg">13 years old</span> (16 in the EEA/UK) and I
            agree to the{" "}
            <Link href="/legal#terms" className="font-medium text-violet-300 hover:text-violet-200">
              Terms
            </Link>{" "}
            and{" "}
            <Link href="/legal#privacy" className="font-medium text-violet-300 hover:text-violet-200">
              Privacy Policy
            </Link>
            .
          </span>
        </label>
        <button type="submit" disabled={loading || handingOff || !ageConfirmed} className="btn-primary w-full">
          {loading || handingOff ? <Spinner /> : <UserPlus className="h-4 w-4" />}
          {handingOff ? "Returning to app…" : loading ? "Creating account…" : "Create account"}
        </button>
      </form>

      <div className="my-6 flex items-center gap-3">
        <span className="h-px flex-1 bg-ink-700" />
        <span className="text-xs text-muted">or</span>
        <span className="h-px flex-1 bg-ink-700" />
      </div>

      <button type="button" onClick={onGoogle} disabled={googleLoading} className="btn-secondary w-full">
        {googleLoading ? <Spinner /> : <GoogleIcon />}
        {googleLoading ? "Opening Google…" : "Fill in with Google"}
      </button>
      <p className="mt-2.5 text-center text-[11px] leading-relaxed text-muted/70">
        Fills your name and email from Google — no account is created until you press Create
        account.
      </p>

      <p className="mt-6 text-center text-sm text-muted">
        Already have an account?{" "}
        <Link
          href={desktopInBrowser ? "/login?desktop=1" : "/login"}
          className="font-medium text-violet-300 hover:text-violet-200"
        >
          Sign in
        </Link>
      </p>
    </div>
  );
}
