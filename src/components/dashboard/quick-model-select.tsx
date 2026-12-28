"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import type { PublicModel } from "@/lib/types";

export function QuickModelSelect({
  models,
  initialModel
}: {
  models: PublicModel[];
  initialModel: string | null;
}) {
  const router = useRouter();
  const [value, setValue] = useState(initialModel ?? "");
  const [saving, setSaving] = useState(false);

  const groups = Array.from(new Set(models.map((m) => m.provider)));

  const onChange = async (next: string) => {
    setValue(next);
    setSaving(true);
    try {
      await fetch("/api/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ default_model_id: next || null })
      });
      router.refresh();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex items-center gap-2">
      <Sparkles className="h-4 w-4 text-violet-400" />
      <select
        aria-label="Default model"
        className="field py-2"
        value={value}
        disabled={saving}
        onChange={(e) => void onChange(e.target.value)}
      >
        <option value="">No default model</option>
        {groups.map((p) => (
          <optgroup key={p} label={p.charAt(0).toUpperCase() + p.slice(1)}>
            {models
              .filter((m) => m.provider === p)
              .map((m) => (
                <option key={m.id} value={m.id} disabled={!m.available}>
                  {m.name}
                  {m.available ? "" : " (not configured)"}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}
