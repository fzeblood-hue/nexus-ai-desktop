export const SITE_NAME = "Nexus AI";

/** Public origin of the deployment, derived from env with a local dev fallback. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/+$/, "");

export const SITE_DESCRIPTION =
  "Nexus AI brings OpenAI, Gemini, Claude, Grok, DeepSeek, Mistral, Llama, Qwen and Cohere together in one fast, private workspace — plus a desktop app that controls your computer.";
