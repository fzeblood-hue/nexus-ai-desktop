"use client";

import { useEffect, useState } from "react";
import { getUiPrefs, UI_PREFS_EVENT, type UiPrefs } from "@/lib/ui-prefs";

/** Live UI prefs hook — updates instantly when the Obliterated panel saves. */
export function useUiPrefs(): UiPrefs {
  const [prefs, setPrefs] = useState<UiPrefs>(() => getUiPrefs());

  useEffect(() => {
    const onCustom = (e: Event) => {
      const detail = (e as CustomEvent<UiPrefs>).detail;
      if (detail) setPrefs(detail);
    };
    const onStorage = () => setPrefs(getUiPrefs());
    window.addEventListener(UI_PREFS_EVENT, onCustom);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(UI_PREFS_EVENT, onCustom);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return prefs;
}
