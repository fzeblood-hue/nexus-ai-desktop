"use client";

import { useEffect, useState } from "react";
import { APP_ACTIVITY_EVENT, getAppActivity, type AppActivity } from "@/lib/client-api";

/** Live "AI is working" state — updates instantly when the chat starts/stops a response. */
export function useAppActivity(): AppActivity {
  const [activity, setActivity] = useState<AppActivity>(() => getAppActivity());

  useEffect(() => {
    const onCustom = (e: Event) => {
      const detail = (e as CustomEvent<AppActivity>).detail;
      if (detail) setActivity(detail);
    };
    window.addEventListener(APP_ACTIVITY_EVENT, onCustom);
    setActivity(getAppActivity());
    return () => window.removeEventListener(APP_ACTIVITY_EVENT, onCustom);
  }, []);

  return activity;
}
