import type { ModelDef } from "../registry";
import type { StreamChunk, StreamRequest } from "../types";
import { readSSE } from "../sse";

export async function* streamCohere(
  modelDef: ModelDef,
  req: StreamRequest
): AsyncGenerator<StreamChunk> {
  const apiKey = process.env[modelDef.envKey]!;

  const messages = req.messages
    .filter((m) => m.role !== "system")
    .map((m) => ({ role: m.role, content: m.content }));

  const res = await fetch("https://api.cohere.com/v2/chat", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: modelDef.id,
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
      if (json.type === "content-delta") {
        const text = json.delta?.message?.content?.text;
        if (typeof text === "string" && text.length > 0) yield { type: "text", text };
      }
      if (json.type === "message-end") {
        yield { type: "done" };
        return;
      }
    } catch {
      // ignore malformed frames
    }
  }
  yield { type: "done" };
}
