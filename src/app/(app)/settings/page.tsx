"use client";

import { useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/client-api";
import { notifyProfileChanged } from "@/lib/backup-client";
import type { ProfileRow } from "@/lib/types";
import { Spinner } from "@/components/ui/spinner";

export default function ProfileSettingsPage() {
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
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

  const uploadAvatar = async (file: File) => {
    setUploading(true);
    setMessage(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await apiFetch<{ profile: ProfileRow }>("/api/profile/avatar", {
        method: "POST",
        body: fd
      });
      setProfile(res.profile);
      setAvatarUrl(res.profile?.avatar_url ?? "");
      notifyProfileChanged();
      setMessage({ kind: "ok", text: "Profile picture updated." });
    } catch (e) {
      setMessage({ kind: "err", text: e instanceof Error ? e.message : "Failed to upload profile picture" });
    } finally {
      setUploading(false);
    }
  };

  const removeAvatar = async () => {
    setUploading(true);
    setMessage(null);
    try {
      const res = await apiFetch<{ profile: ProfileRow }>("/api/profile/avatar", { method: "DELETE" });
      setProfile(res.profile);
      setAvatarUrl("");
      notifyProfileChanged();
      setMessage({ kind: "ok", text: "Profile picture removed." });
    } catch (e) {
      setMessage({ kind: "err", text: e instanceof Error ? e.message : "Failed to remove profile picture" });
    } finally {
      setUploading(false);
    }
  };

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
      setAvatarUrl(res.profile?.avatar_url ?? "");
      notifyProfileChanged();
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
      <div className="mb-6 flex flex-wrap items-center gap-4">
        {avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={avatarUrl.slice(0, 64)}
            src={avatarUrl}
            alt="Avatar"
            referrerPolicy="no-referrer"
            className="h-14 w-14 rounded-full border border-ink-700 object-cover"
          />
        ) : (
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-violet-600/25 text-lg font-semibold text-violet-200">
            {initials}
          </span>
        )}
        <div className="min-w-0">
          <h2 className="text-base font-semibold">Profile</h2>
          <p className="text-sm text-muted">How you appear across Nexus AI.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void uploadAvatar(file);
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="rounded-lg border border-ink-700/70 bg-ink-800/60 px-2.5 py-1 text-xs font-medium text-fg transition hover:border-violet-500/50 hover:bg-violet-600/20 disabled:opacity-50"
            >
              {uploading ? "Uploading…" : "Upload photo / GIF"}
            </button>
            {avatarUrl && (
              <button
                type="button"
                onClick={() => void removeAvatar()}
                disabled={uploading}
                className="rounded-lg px-2 py-1 text-xs text-muted transition hover:text-red-300 disabled:opacity-50"
              >
                Remove
              </button>
            )}
          </div>
          <p className="mt-1 text-[11px] text-muted">PNG, JPG, WebP or animated GIF · up to 3 MB.</p>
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
            type="text"
            className="field"
            placeholder="https://example.com/avatar.png"
            value={avatarUrl}
            onChange={(e) => setAvatarUrl(e.target.value)}
          />
          <p className="hint">
            Uploaded photos are stored as image data (kept permanently). You can also paste an http(s):// image URL.
          </p>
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
