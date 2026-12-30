"use client";

import { useEffect, useState } from "react";

/**
 * Live registry of every mounted chat session. Each conversation keeps its own
 * React state and AbortController; this registry lets the sidebar show which
 * conversations are generating/working and cancel any single one of them
 * without touching the others.
 */

export interface SessionStatus {
  /** Stable client key of the mounted session. */
  sessionKey: string;
  /** Server conversation id, or null for a chat that hasn't been persisted yet. */
  conversationId: string | null;
  working: boolean;
  /** Human-readable progress label, e.g. "Responding…" or the current task step. */
  label: string;
  updatedAt: number;
}

export const CHAT_SESSIONS_EVENT = "nexus:chat-sessions";

const statuses = new Map<string, SessionStatus>();
const cancelers = new Map<string, () => void>();

function emit(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(CHAT_SESSIONS_EVENT));
  }
}

export function reportSession(sessionKey: string, info: Omit<SessionStatus, "sessionKey" | "updatedAt">): void {
  statuses.set(sessionKey, { ...info, sessionKey, updatedAt: Date.now() });
  emit();
}

export function clearSession(sessionKey: string): void {
  statuses.delete(sessionKey);
  cancelers.delete(sessionKey);
  emit();
}

export function registerSessionCancel(sessionKey: string, cancel: () => void): void {
  cancelers.set(sessionKey, cancel);
}

/** Cancel one session by its conversation id (or session key for new chats). */
export function cancelChatSession(idOrKey: string): boolean {
  for (const status of statuses.values()) {
    if (status.sessionKey === idOrKey || status.conversationId === idOrKey) {
      const cancel = cancelers.get(status.sessionKey);
      if (cancel) {
        cancel();
        return true;
      }
    }
  }
  return false;
}

export function isSessionWorking(sessionKey: string): boolean {
  return Boolean(statuses.get(sessionKey)?.working);
}

export function getSessionStatuses(): SessionStatus[] {
  return Array.from(statuses.values());
}

/** Subscribe to the live session list (re-renders on every status change). */
export function useChatSessions(): SessionStatus[] {
  const [list, setList] = useState<SessionStatus[]>(() => getSessionStatuses());
  useEffect(() => {
    const update = () => setList(getSessionStatuses());
    window.addEventListener(CHAT_SESSIONS_EVENT, update);
    update();
    return () => window.removeEventListener(CHAT_SESSIONS_EVENT, update);
  }, []);
  return list;
}
