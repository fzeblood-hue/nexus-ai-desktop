import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Nexus AI — One workspace, every model",
    short_name: "Nexus AI",
    description:
      "Chat with GPT, Gemini, Claude, Grok, DeepSeek, Mistral, Llama, Qwen and Cohere in one private workspace.",
    start_url: "/dashboard",
    display: "standalone",
    background_color: "#07060b",
    theme_color: "#7c3aed",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }
    ]
  };
}
