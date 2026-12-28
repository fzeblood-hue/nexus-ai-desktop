import type { ModelDef } from "../registry";
import type { StreamChunk, StreamRequest } from "../types";
import { readSSE } from "../sse";

export async function* streamGoogle(
  modelDef: ModelDef,
  req: StreamRequest
): AsyncGenerator<StreamChunk> {
  const apiKey = process.env[modelDef.envKey]!;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    modelDef.id
  )}:streamGenerateContent?alt=sse&key=${apiKey}`;

  const contents = req.messages
    .filter((m) => m.role !== "system")
    .map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [
        ...(m.images?.map((url) => {
          const match = /^data:(image\/[a-zA-Z+]+);base64,(.+)$/.exec(url);
          return match
            ? { inline_data: { mime_type: match[1], data: match[2] } }
            : { file_data: { file_uri: url } };
        }) ?? []),
        { text: m.content }
      ]
    }));

  // Gemini wants alternating user/model; collapse leading model roles defensively.
  while (contents.length && contents[0].role === "model") contents.shift();

  const body: Record<string, unknown> = {
    contents,
    generationConfig: {
      temperature: req.temperature ?? 0.7,
      maxOutputTokens: req.maxTokens ?? 4096
    }
  };
  if (req.system) {
    body.systemInstruction = { parts: [{ text: req.system }] };
  }

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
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
      const parts = json.candidates?.[0]?.content?.parts ?? [];
      for (const part of parts) {
        if (typeof part.text === "string" && part.text.length > 0) {
          if (part.thought === true) {
            yield { type: "reasoning", text: part.text };
          } else {
            yield { type: "text", text: part.text };
          }
        }
      }
      if (json.usageMetadata) {
        yield {
          type: "done",
          usage: {
            promptTokens: json.usageMetadata.promptTokenCount,
            completionTokens: json.usageMetadata.candidatesTokenCount
          }
        };
        return;
      }
    } catch {
      // ignore malformed frames
    }
  }
  yield { type: "done" };
}
