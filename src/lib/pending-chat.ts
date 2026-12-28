/**
 * Hand-off for prompts started on the dashboard composer: the dashboard
 * queues a prompt here (sessionStorage) and routes to /chat, where the
 * persistent ChatView picks it up, loads attachments and sends it.
 */
export interface PendingAttachment {
  id: string;
  kind: "image" | "text" | "other";
  name: string;
  dataUrl?: string;
  text?: string;
}

export interface PendingChat {
  prompt: string;
  attachments: PendingAttachment[];
  modelId?: string | null;
  /** Open voice chat once the user lands on /chat. */
  voice?: boolean;
  createdAt: number;
}

const KEY = "nexus-pending-chat";

export function queuePendingChat(pending: Omit<PendingChat, "createdAt">) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...pending, createdAt: Date.now() }));
  } catch {
    // storage unavailable or quota exceeded — nothing to hand off
  }
}

export function takePendingChat(): PendingChat | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    sessionStorage.removeItem(KEY);
    const parsed = JSON.parse(raw) as Partial<PendingChat> | null;
    if (!parsed || typeof parsed.prompt !== "string" || !Array.isArray(parsed.attachments)) return null;
    // Ignore stale hand-offs from an abandoned tab session.
    if (typeof parsed.createdAt === "number" && Date.now() - parsed.createdAt > 5 * 60_000) return null;
    return {
      prompt: parsed.prompt,
      attachments: parsed.attachments.filter(
        (a): a is PendingAttachment =>
          !!a && typeof a === "object" && typeof (a as PendingAttachment).id === "string" && typeof (a as PendingAttachment).kind === "string"
      ),
      modelId: typeof parsed.modelId === "string" ? parsed.modelId : null,
      voice: parsed.voice === true,
      createdAt: parsed.createdAt ?? Date.now()
    };
  } catch {
    return null;
  }
}

export function dropPendingChat() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}
