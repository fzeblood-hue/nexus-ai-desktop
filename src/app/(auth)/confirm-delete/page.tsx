"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, CheckCircle2, MailCheck, Trash2 } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { HoldToConfirm } from "@/components/ui/motion-kit";

function ConfirmDeleteContent() {
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const [status, setStatus] = useState<"checking" | "ready" | "invalid" | "deleting" | "done" | "error">("checking");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!token) {
      setStatus("invalid");
      setMessage("Missing verification token. Open the link from your email.");
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/account/delete/confirm?token=${encodeURIComponent(token)}`, {
          cache: "no-store"
        });
        const json = (await res.json().catch(() => ({}))) as { valid?: boolean; email?: string; error?: string };
        if (cancelled) return;
        if (res.ok && json.valid) {
          setEmail(json.email || "");
          setStatus("ready");
        } else {
          setMessage(json.error || "This link is invalid or has expired.");
          setStatus("invalid");
        }
      } catch {
        if (!cancelled) {
          setStatus("error");
          setMessage("Could not reach the server. Try again.");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const confirm = async () => {
    setStatus("deleting");
    setMessage("");
    try {
      const res = await fetch(`/api/account/delete/confirm?token=${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token })
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; deleted?: boolean; error?: string };
      if (res.ok && json.deleted) {
        setStatus("done");
      } else {
        setMessage(json.error || "Could not delete the account.");
        setStatus("error");
      }
    } catch {
      setMessage("Could not reach the server. Try again.");
      setStatus("error");
    }
  };

  return (
    <div className="panel p-7 text-center">
      {status === "checking" && (
        <>
          <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-violet-500/30 bg-violet-500/10 text-violet-300">
            <Spinner />
          </span>
          <h1 className="text-xl font-semibold tracking-tight">Checking your verification link…</h1>
        </>
      )}

      {status === "ready" && (
        <>
          <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-red-500/30 bg-red-500/10 text-red-300">
            <AlertTriangle className="h-5 w-5" />
          </span>
          <h1 className="text-xl font-semibold tracking-tight">Delete this account?</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            You&apos;re about to permanently delete <b className="text-fg">{email}</b> — conversations,
            messages, projects and uploaded files included. <b className="text-red-200">This cannot be undone.</b>
          </p>
          <HoldToConfirm onConfirm={() => void confirm()} holdMs={1200} className="mx-auto mt-6">
            <Trash2 className="h-4 w-4" /> Hold to permanently delete my account
          </HoldToConfirm>
          <p className="mt-2 text-[11px] text-muted">Press and hold — let go early to cancel.</p>
          <p className="mt-4 text-xs text-muted">
            Changed your mind? <Link href="/dashboard" className="text-violet-300 hover:underline">Back to Nexus</Link>
          </p>
        </>
      )}

      {status === "deleting" && (
        <>
          <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-red-500/30 bg-red-500/10 text-red-300">
            <Spinner />
          </span>
          <h1 className="text-xl font-semibold tracking-tight">Deleting your account…</h1>
        </>
      )}

      {status === "done" && (
        <>
          <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
            <CheckCircle2 className="h-5 w-5" />
          </span>
          <h1 className="text-xl font-semibold tracking-tight">Account deleted</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Your account and data have been permanently removed. Thanks for using Nexus AI.
          </p>
          <Link href="/login" className="btn-primary mx-auto mt-6">
            Back to sign in
          </Link>
        </>
      )}

      {(status === "invalid" || status === "error") && (
        <>
          <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/10 text-amber-300">
            <MailCheck className="h-5 w-5" />
          </span>
          <h1 className="text-xl font-semibold tracking-tight">
            {status === "invalid" ? "Verification link not valid" : "Something went wrong"}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">{message}</p>
          <p className="mt-4 text-xs text-muted">
            Sign in and go to <b>Settings → Data</b> to request a fresh deletion email.
          </p>
          <Link href="/login" className="btn-secondary mx-auto mt-6">
            Go to sign in
          </Link>
        </>
      )}
    </div>
  );
}

export default function ConfirmDeletePage() {
  return (
    <Suspense fallback={<div className="panel p-7 text-center text-sm text-muted">Loading…</div>}>
      <ConfirmDeleteContent />
    </Suspense>
  );
}
