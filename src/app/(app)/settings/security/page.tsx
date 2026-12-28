"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, LogOut, Shield } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Spinner } from "@/components/ui/spinner";

export default function SecuritySettingsPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [lastSignIn, setLastSignIn] = useState<string | null>(null);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    (async () => {
      const supabase = createClient();
      const { data } = await supabase.auth.getUser();
      setEmail(data.user?.email ?? "");
      setLastSignIn(data.user?.last_sign_in_at ?? null);
    })();
  }, []);

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    if (next.length < 8) {
      setMessage({ kind: "err", text: "New password must be at least 8 characters." });
      return;
    }
    if (next !== confirm) {
      setMessage({ kind: "err", text: "New passwords do not match." });
      return;
    }
    setSaving(true);
    try {
      const supabase = createClient();
      // Re-authenticate with the current password before changing it.
      const { error: verifyErr } = await supabase.auth.signInWithPassword({
        email,
        password: current
      });
      if (verifyErr) {
        setMessage({ kind: "err", text: "Current password is incorrect." });
        return;
      }
      const { error: updateErr } = await supabase.auth.updateUser({ password: next });
      if (updateErr) {
        setMessage({ kind: "err", text: updateErr.message });
        return;
      }
      setCurrent("");
      setNext("");
      setConfirm("");
      setMessage({ kind: "ok", text: "Password updated." });
    } finally {
      setSaving(false);
    }
  };

  const signOutOthers = async () => {
    setSigningOut(true);
    setMessage(null);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signOut({ scope: "others" });
      if (error) {
        setMessage({ kind: "err", text: error.message });
      } else {
        setMessage({ kind: "ok", text: "Signed out of all other sessions." });
      }
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="panel p-6">
        <div className="mb-5 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-ink-700 bg-ink-800 text-violet-400">
            <Shield className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-base font-semibold">Account</h2>
            <p className="text-sm text-muted">Session and sign-in details.</p>
          </div>
        </div>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div className="rounded-xl border border-ink-700/70 bg-ink-900/50 px-4 py-3">
            <dt className="text-xs text-muted/70">Signed in as</dt>
            <dd className="mt-0.5 truncate font-medium">{email || "—"}</dd>
          </div>
          <div className="rounded-xl border border-ink-700/70 bg-ink-900/50 px-4 py-3">
            <dt className="text-xs text-muted/70">Last sign-in</dt>
            <dd className="mt-0.5 font-medium">
              {lastSignIn ? new Date(lastSignIn).toLocaleString() : "—"}
            </dd>
          </div>
        </dl>
        <button
          type="button"
          onClick={() => void signOutOthers()}
          disabled={signingOut}
          className="btn-secondary mt-4"
        >
          {signingOut ? <Spinner /> : <LogOut className="h-4 w-4" />}
          Sign out of other sessions
        </button>
      </div>

      <div className="panel p-6">
        <div className="mb-5 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-ink-700 bg-ink-800 text-violet-400">
            <KeyRound className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-base font-semibold">Change password</h2>
            <p className="text-sm text-muted">Use at least 8 characters.</p>
          </div>
        </div>

        {message && (
          <div
            className={
              message.kind === "ok"
                ? "mb-5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-sm text-emerald-200"
                : "mb-5 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-200"
            }
          >
            {message.text}
          </div>
        )}

        <form onSubmit={changePassword} className="space-y-4 sm:max-w-md">
          <div>
            <label htmlFor="current" className="label">Current password</label>
            <input
              id="current"
              type="password"
              required
              autoComplete="current-password"
              className="field"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="next" className="label">New password</label>
            <input
              id="next"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              className="field"
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="confirm" className="label">Confirm new password</label>
            <input
              id="confirm"
              type="password"
              required
              autoComplete="new-password"
              className="field"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </div>
          <button type="submit" disabled={saving} className="btn-primary">
            {saving && <Spinner />}
            Update password
          </button>
        </form>
      </div>
    </div>
  );
}
