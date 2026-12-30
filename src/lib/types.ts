import type { FreeAccessInfo } from "./providers/registry";

export interface PublicModel {
  id: string;
  provider: string;
  name: string;
  description: string;
  capabilities: string[];
  contextWindow: number | null;
  pricing: { inputPer1M?: number; outputPer1M?: number; currency: string } | null;
  available: boolean;
  relay?: boolean;
  /** Runs locally through Ollama. */
  local?: boolean;
  /** Honest free-access classification for the configured access method. */
  free?: FreeAccessInfo;
}

export interface ProviderInfo {
  id: string;
  name: string;
  description: string;
  docsUrl: string;
  available: boolean;
}

export interface ConversationRow {
  id: string;
  title: string;
  model_id: string;
  provider: string;
  pinned: boolean;
  /** Archived chats stay saved but collapse into the Archived section. */
  archived?: boolean;
  /** Project this chat belongs to, or null when it lives only in history. */
  project_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface MessageAttachment {
  type: string;
  src?: string;
  name?: string;
  /** Plain text payload — used to store the model's reasoning alongside an answer. */
  text?: string;
  /** Thinking time in ms, stored next to the reasoning payload. */
  durationMs?: number;
  /** Whole-turn duration in ms, stored so the "Done" pill survives a reload. */
  turnMs?: number;
}

export interface MessageRow {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  model_id?: string | null;
  provider?: string | null;
  attachments?: MessageAttachment[];
  created_at: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  /** ISO timestamp when the message was created (shown beside the bubble). */
  createdAt?: string;
  model_id?: string | null;
  provider?: string | null;
  images?: string[];
  /** Model's chain-of-thought shown in a collapsible "Thought" block. */
  reasoning?: string;
  /** How long the model spent thinking, in milliseconds. */
  reasoningMs?: number;
  /** Wall-clock start of the reasoning stream (for the live timer). */
  reasoningStartedAt?: number;
  /** Wall-clock start of the whole turn (send → tools → answer) for the status pill. */
  turnStartedAt?: number;
  /** Total turn time in ms once the reply finished. */
  turnMs?: number;
  media?: {
    kind: "image" | "video";
    images: string[];
    videoUrl?: string;
  };
  /** HTML of an app built in the attached project — rendered as a live preview card. */
  previewHtml?: string;
  previewTitle?: string;
  /** Set on tool-result rows so they render as a collapsible activity card. */
  tool?: {
    name: string;
    status: "running" | "done" | "error" | "denied";
  };
}

export interface FavoriteRow {
  id: string;
  model_id: string;
  provider: string;
  created_at: string;
}

export interface PreferencesRow {
  user_id: string;
  default_model_id: string | null;
  default_provider: string | null;
  theme: "dark" | "light" | "system";
  /** Default reasoning effort for new chats: low | medium | high. */
  default_thinking?: "low" | "medium" | "high" | null;
  email_notifications: boolean;
  product_updates: boolean;
  /** FREE MODE blocks any inference that could spend money (paid keys, trial credits). */
  free_mode?: boolean;
  /** Automatically pick the best compatible free model when the current one is blocked/unavailable. */
  auto_free_select?: boolean;
  /** Preferred free model id for AUTO SELECT FREE MODEL. */
  free_model_preference?: string | null;
  /** Preferred local Ollama tag (bare tag, e.g. "qwen3.5:4b"). */
  local_model_preference?: string | null;
}

export interface InstructionsRow {
  user_id: string;
  about_you: string;
  response_style: string;
  response_length: "concise" | "medium" | "detailed";
  tone: "professional" | "friendly" | "casual" | "balanced" | "direct";
  language: string;
}

export interface ProfileRow {
  id: string;
  email: string | null;
  full_name: string | null;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
}
