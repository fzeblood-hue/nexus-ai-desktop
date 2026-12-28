export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
  /** image data URLs or remote URLs for vision-capable models */
  images?: string[];
}

export interface StreamRequest {
  model: string;
  messages: ChatMessage[];
  system?: string;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

export type StreamChunk =
  | { type: "text"; text: string }
  /** Model's private chain-of-thought — shown in a collapsible "Thought" block. */
  | { type: "reasoning"; text: string }
  | {
      type: "done";
      usage?: { promptTokens?: number; completionTokens?: number };
      /** upstream finish reason, e.g. "stop" or "length" (truncated) */
      finishReason?: string;
    }
  | { type: "error"; message: string };
