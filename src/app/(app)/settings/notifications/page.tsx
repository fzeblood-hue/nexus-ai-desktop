"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/client-api";
import type { PreferencesRow } from "@/lib/types";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

function Toggle({
  checked,
  onChange,
  label
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative h-6 w-11 shrink-0 rounded-full border transition",
        checked ? "border-violet-500/60 bg-violet-600" : "border-ink-600 bg-ink-800"
      )}
    >
      <span
        className={cn(
          "absolute top-0.5 h-4.5 w-4.5 h-[18px] w-[18px] rounded-full bg-white transition-all",
          checked ? "left-[22px]" : "left-0.5"
        )}
      />
    </button>
  );
}

export default function NotificationsPage() {
  const [emailNotifications, setEmailNotifications] = useState(false);
  const [productUpdates, setProductUpdates] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await apiFetch<{ preferences: PreferencesRow }>("/api/preferences");
        setEmailNotifications(Boolean(res.preferences?.email_notifications));
        setProductUpdates(res.preferences?.product_updates ?? false);
      } catch (e) {
        setMessage({ kind: "err", text: e instanceof Error ? e.message : "Failed to load notifications" });
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const save = async (nextEmail: boolean, nextUpdates: boolean) => {
    setSaving(true);
    setMessage(null);
    try {
      await apiFetch("/api/preferences", {
        method: "PATCH",
        body: JSON.stringify({ email_notifications: nextEmail, product_updates: nextUpdates })
      });
      setEmailNotifications(nextEmail);
      setProductUpdates(nextUpdates);
      setMessage({ kind: "ok", text: "Notification preferences saved." });
    } catch (e) {
      setMessage({ kind: "err", text: e instanceof Error ? e.message : "Failed to save" });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="panel flex items-center justify-center gap-2 p-10 text-sm text-muted">
        <Spinner /> Loading notifications…
      </div>
    );
  }

  return (
    <div className="panel p-6">
      <h2 className="text-base font-semibold">Notifications</h2>
      <p className="mt-1 text-sm text-muted">Choose what Nexus AI emails you about.</p>

      {message && (
        <div
          className={
            message.kind === "ok"
              ? "mt-5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-sm text-emerald-200"
              : "mt-5 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-200"
          }
        >
          {message.text}
        </div>
      )}

      <div className="mt-5 space-y-3">
        <div className="flex items-center justify-between gap-4 rounded-xl border border-ink-700/70 bg-ink-900/50 px-4 py-3.5">
          <div>
            <p className="text-sm font-medium">Account emails</p>
            <p className="mt-0.5 text-xs text-muted">Security alerts and important account notices.</p>
          </div>
          <Toggle
            label="Account emails"
            checked={emailNotifications}
            onChange={(v) => void save(v, productUpdates)}
          />
        </div>
        <div className="flex items-center justify-between gap-4 rounded-xl border border-ink-700/70 bg-ink-900/50 px-4 py-3.5">
          <div>
            <p className="text-sm font-medium">Product updates</p>
            <p className="mt-0.5 text-xs text-muted">
              New models, features and improvements. Every marketing email includes an unsubscribe link
              and our postal address. Off by default.
            </p>
          </div>
          <Toggle
            label="Product updates"
            checked={productUpdates}
            onChange={(v) => void save(emailNotifications, v)}
          />
        </div>
      </div>
      {saving && (
        <p className="mt-4 flex items-center gap-2 text-xs text-muted">
          <Spinner className="h-3 w-3" /> Saving…
        </p>
      )}
    </div>
  );
}
