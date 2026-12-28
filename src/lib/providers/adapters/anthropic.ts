import type { ModelDef } from "../registry";
import type { StreamChunk, StreamRequest } from "../types";
import { readSSE } from "../sse";

export async function* streamAnthropic(
  modelDef: ModelDef,
  req: StreamRequest
): AsyncGenerator<StreamChunk> {
  const apiKey = process.env[modelDef.envKey]!;

  const messages = req.messages
    .filter((m) => m.role !== "system")
    .map((m) => {
      if (m.images?.length && m.role === "user") {
        return {
          role: m.role,
          content: [
            ...m.images.map((url) => {
              const match = /^data:(image\/[a-zA-Z+]+);base64,(.+)$/.exec(url);
              if (match) {
                return {
                  type: "image" as const,
                  source: { type: "base64" as const, media_type: match[1], data: match[2] }
                };
              }
              return { type: "image" as const, source: { type: "url" as const, url } };
            }),
            { type: "text", text: m.content }
          ]
        };
      }
      return { role: m.role, content: m.content };
    });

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
