import type { ProviderId, TranslationProvider } from "../types";
import { AnthropicProvider } from "./anthropic";
import { GeminiProvider } from "./gemini";
import { obsidianTransport, type HttpTransport } from "./http";
import { OpenAICompatibleProvider } from "./openai-compatible";
import { OpenAIProvider } from "./openai";

export function createProviders(transport: HttpTransport = obsidianTransport): Record<ProviderId, TranslationProvider> {
  return {
    openai: new OpenAIProvider(transport),
    anthropic: new AnthropicProvider(transport),
    gemini: new GeminiProvider(transport),
    "openai-compatible": new OpenAICompatibleProvider(transport)
  };
}

export { ProviderError } from "./http";
