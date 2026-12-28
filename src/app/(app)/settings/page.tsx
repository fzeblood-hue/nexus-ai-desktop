"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/client-api";
import type { ProfileRow } from "@/lib/types";
import { Spinner } from "@/components/ui/spinner";

export default function ProfileSettingsPage() {
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await apiFetch<{ profile: ProfileRow; email: string | null }>("/api/profile");
        setProfile(res.profile);
        setEmail(res.email ?? "");
        setFullName(res.profile?.full_name ?? "");
        setAvatarUrl(res.profile?.avatar_url ?? "");
      } catch (e) {
        setMessage({ kind: "err", text: e instanceof Error ? e.message : "Failed to load profile" });
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const res = await apiFetch<{ profile: ProfileRow }>("/api/profile", {
        method: "PATCH",
        body: JSON.stringify({ full_name: fullName, avatar_url: avatarUrl })
      });
      setProfile(res.profile);
      setMessage({ kind: "ok", text: "Profile saved." });
    } catch (e) {
      setMessage({ kind: "err", text: e instanceof Error ? e.message : "Failed to save profile" });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="panel flex items-center justify-center gap-2 p-10 text-sm text-muted">
        <Spinner /> Loading profile…
      </div>
    );
  }

  const initials = (fullName || email || "?").trim().slice(0, 1).toUpperCase();

  return (
    <div className="panel p-6">
      <div className="mb-6 flex items-center gap-4">
        {avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={avatarUrl}
            alt="Avatar"
            className="h-14 w-14 rounded-full border border-ink-700 object-cover"
          />
        ) : (
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-violet-600/25 text-lg font-semibold text-violet-200">
            {initials}
          </span>
        )}
        <div>
          <h2 className="text-base font-semibold">Profile</h2>
          <p className="text-sm text-muted">How you appear across Nexus AI.</p>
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

      <form onSubmit={save} className="space-y-4">
        <div>
          <label htmlFor="email" className="label">Email</label>
          <input id="email" type="email" className="field opacity-70" value={email} disabled readOnly />
          <p className="hint">Your sign-in email is managed through your account provider.</p>
        </div>
        <div>
          <label htmlFor="fullName" className="label">Full name</label>
          <input
            id="fullName"
            type="text"
            className="field"
            placeholder="Ada Lovelace"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="avatarUrl" className="label">Avatar URL</label>
          <input
            id="avatarUrl"
            type="url"
            className="field"
            placeholder="https://example.com/avatar.png"
            value={avatarUrl}
            onChange={(e) => setAvatarUrl(e.target.value)}
          />
          <p className="hint">Optional. Must start with http:// or https://</p>
        </div>
        <div className="flex items-center justify-between pt-2">
          {profile?.created_at && (
            <span className="text-xs text-muted">
              Member since {new Date(profile.created_at).toLocaleDateString()}
            </span>
          )}
          <button type="submit" disabled={saving} className="btn-primary">
            {saving && <Spinner />}
            Save changes
          </button>
        </div>
      </form>
    </div>
  );
}
