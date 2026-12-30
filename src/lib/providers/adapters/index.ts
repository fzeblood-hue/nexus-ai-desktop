import { getModel, isModelAvailable, isRelayed } from "../registry";
import type { StreamChunk, StreamRequest } from "../types";
import { streamOpenAI } from "./openai";
import { streamAnthropic } from "./anthropic";
import { streamGoogle } from "./google";
import { streamCohere } from "./cohere";
import { streamRelay } from "./relay";

export async function* streamModel(req: StreamRequest): AsyncGenerator<StreamChunk> {
  const modelDef = getModel(req.model);
  if (!modelDef) {
    yield { type: "error", message: `Unknown model: ${req.model}` };
    return;
  }
  if (!isModelAvailable(modelDef)) {
    yield { type: "error", message: `Model ${modelDef.name} is not configured on this server.` };
    return;
  }

  // Local Ollama models are plain OpenAI-compatible endpoints on localhost.
  if (modelDef.provider === "ollama") {
    yield* streamOpenAI(modelDef, req);
    return;
  }

  // No direct provider key (or the keyless free model) → relay through the
  // pool of keyless gateways with automatic failover.
  if (modelDef.provider === "free" || isRelayed(modelDef)) {
    yield* streamRelay(modelDef, req);
    return;
  }

  switch (modelDef.adapter) {
    case "anthropic":
      yield* streamAnthropic(modelDef, req);
      break;
    case "google":
      yield* streamGoogle(modelDef, req);
      break;
    case "cohere":
      yield* streamCohere(modelDef, req);
      break;
    case "openai":
    default:
      yield* streamOpenAI(modelDef, req);
      break;
  }
}
