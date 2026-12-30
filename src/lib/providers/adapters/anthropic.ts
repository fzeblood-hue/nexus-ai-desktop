import type { ModelDef } from "../registry";
import type { StreamChunk, StreamRequest } from "../types";
import { readSSE } from "../sse";

// Anthropic only accepts these four image media types; normalize jpg variants.
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
function normalizeMediaType(raw: string): string {
  const t = raw.toLowerCase();
  if (t === "image/jpg" || t === "image/pjpeg") return "image/jpeg";
  return IMAGE_TYPES.has(t) ? t : "image/jpeg";
}

/** Convert one image source into an Anthropic image content block (base64). */
async function imageBlock(url: string): Promise<Record<string, unknown> | null> {
  const dataMatch = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/.exec(url);
  if (dataMatch) {
    return {
      type: "image",
      source: {
        type: "base64",
        media_type: normalizeMediaType(dataMatch[1]),
        data: dataMatch[2].replace(/\s+/g, "")
      }
    };
  }
  // Remote URLs are not supported as image sources by the Messages API —
  // download them once and inline as base64.
  if (/^https?:\/\//i.test(url)) {
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const type = normalizeMediaType((res.headers.get("content-type") ?? "image/jpeg").split(";")[0]);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length === 0 || buf.length > 5 * 1024 * 1024) return null;
      return { type: "image", source: { type: "base64", media_type: type, data: buf.toString("base64") } };
    } catch {
      return null;
    }
  }
  return null;
}

export async function* streamAnthropic(
  modelDef: ModelDef,
  req: StreamRequest
): AsyncGenerator<StreamChunk> {
  const apiKey = process.env[modelDef.envKey]!;
  if (!apiKey) {
    yield { type: "error", message: `Model ${modelDef.name} is not configured on this server.` };
    return;
  }

  type AnthMessage = { role: "user" | "assistant"; content: unknown };
  const rawMessages: AnthMessage[] = [];
  for (const m of req.messages) {
    if (m.role === "system") continue;
    if (m.images?.length && m.role === "user") {
      const blocks: Record<string, unknown>[] = [];
      for (const url of m.images.slice(0, 6)) {
        const block = await imageBlock(url);
        if (block) blocks.push(block);
      }
      if (m.content.trim() || blocks.length === 0) blocks.push({ type: "text", text: m.content });
      rawMessages.push({ role: m.role, content: blocks });
    } else {
      rawMessages.push({ role: m.role, content: m.content });
    }
  }

  // Anthropic requires alternating roles and non-empty messages — merge any
  // consecutive same-role turns (e.g. tool results arriving as user messages).
  const messages: AnthMessage[] = [];
  for (const m of rawMessages) {
    if (m.role === "assistant" && typeof m.content === "string" && !m.content.trim()) continue;
    const prev = messages[messages.length - 1];
    if (prev && prev.role === m.role) {
      const prevBlocks = Array.isArray(prev.content)
        ? (prev.content as unknown[])
        : [{ type: "text", text: String(prev.content) }];
      const nextBlocks = Array.isArray(m.content)
        ? (m.content as unknown[])
        : [{ type: "text", text: String(m.content) }];
      prev.content = [...prevBlocks, ...nextBlocks];
    } else {
      messages.push({ ...m });
    }
  }
  while (messages.length && messages[0].role === "assistant") messages.shift();

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01"
    },
    body: JSON.stringify({
      model: modelDef.id,
      system: req.system || undefined,
      messages,
      stream: true,
      temperature: req.temperature ?? 0.7,
      max_tokens: req.maxTokens ?? 4096
    }),
    signal: req.signal
  });

  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => "");
    yield { type: "error", message: `Provider error ${res.status}: ${detail.slice(0, 300)}` };
    return;
  }

  for await (const payload of readSSE(res.body)) {
    try {
      const json = JSON.parse(payload);
      if (json.type === "content_block_delta" && json.delta?.type === "text_delta") {
        yield { type: "text", text: json.delta.text };
      }
      if (json.type === "content_block_delta" && json.delta?.type === "thinking_delta") {
        yield { type: "reasoning", text: json.delta.thinking };
      }
      if (json.type === "message_delta" && json.usage) {
        yield {
          type: "done",
          usage: {
            promptTokens: json.usage.input_tokens,
            completionTokens: json.usage.output_tokens
          }
        };
        return;
      }
      if (json.type === "message_stop") {
        yield { type: "done" };
        return;
      }
    } catch {
      // ignore malformed frames
    }
  }
  yield { type: "done" };
}
