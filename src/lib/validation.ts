import { MODELS, getModel } from "./providers/registry";

export { getModel };

// Per-message ceiling and total history budget. Long build sessions (big code
// replies + tool results) easily exceed the old 100k total cap, which made every
// follow-up message fail with "Invalid messages payload". History is now trimmed
// from the oldest end to fit the budget instead of rejecting the request.
export const MAX_MESSAGE_CHARS = 200_000;
export const MAX_TOTAL_CHARS = 1_500_000;
const MAX_MESSAGES = 400;

export interface IncomingMessage {
  role: "user" | "assistant";
  content: string;
  images?: string[];
}

export interface ChatBody {
  conversationId?: string;
  model: string;
  messages: IncomingMessage[];
  temperature?: number;
  maxTokens?: number;
}

export function isValidModel(id: unknown): id is string {
  return typeof id === "string" && MODELS.some((m) => m.id === id);
}

export function sanitizeMessages(input: unknown): IncomingMessage[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > MAX_MESSAGES) return null;
  const parsed: IncomingMessage[] = [];

  for (const raw of input) {
    if (!raw || typeof raw !== "object") return null;
    const m = raw as Record<string, unknown>;
    if (m.role !== "user" && m.role !== "assistant") return null;
    if (typeof m.content !== "string") return null;

    const images: string[] = [];
    if (Array.isArray(m.images)) {
      for (const img of m.images.slice(0, 6)) {
        if (typeof img !== "string") return null;
        // data URLs only, images only, bounded size
        if (!/^data:image\/(png|jpeg|jpg|webp|gif);base64,/.test(img)) return null;
        if (img.length > 8_000_000) return null;
        images.push(img);
      }
    }

    let content = m.content;
    if (content.length > MAX_MESSAGE_CHARS) content = content.slice(0, MAX_MESSAGE_CHARS);
    // Failed/aborted replies leave empty assistant bubbles in history — providers
    // reject empty content, so drop them.
    if (m.role === "assistant" && !content.trim()) continue;

    parsed.push({ role: m.role, content, images: images.length ? images : undefined });
  }

  if (parsed.length === 0) return null;

  // Trim from the oldest end until the history fits the total budget, always
  // keeping the most recent message (the user's new prompt).
  let out = parsed;
  let total = parsed.reduce((sum, m) => sum + m.content.length, 0);
  while (total > MAX_TOTAL_CHARS && out.length > 1) {
    const dropped = out.shift()!;
    total -= dropped.content.length;
  }
  // Don't start a conversation on an orphaned assistant message.
  while (out.length > 1 && out[0].role === "assistant") out.shift();
  return out;
}

/**
 * Trim a history so its estimated size fits a character budget. Drops the
 * oldest messages first, always keeps the newest exchange, and never starts on
 * an orphaned assistant message. Images are costed at ~1500 tokens each.
 */
export function fitMessagesToBudget(
  messages: IncomingMessage[],
  charBudget: number
): IncomingMessage[] {
  const weight = (m: IncomingMessage) => m.content.length + (m.images?.length ?? 0) * 5250;
  let total = messages.reduce((sum, m) => sum + weight(m), 0);
  let start = 0;
  while (total > charBudget && start < messages.length - 1) {
    total -= weight(messages[start]);
    start += 1;
  }
  let out = messages.slice(start);
  while (out.length > 1 && out[0].role === "assistant") out = out.slice(1);
  return out;
}

export function sanitizeTemperature(v: unknown): number | undefined {
  if (typeof v !== "number" || !Number.isFinite(v)) return undefined;
  return Math.min(2, Math.max(0, v));
}

export function sanitizeMaxTokens(v: unknown): number | undefined {
  if (typeof v !== "number" || !Number.isFinite(v)) return undefined;
  return Math.min(8192, Math.max(64, Math.floor(v)));
}
