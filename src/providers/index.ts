import type { ProviderId, TranslationProvider } from "../types";
import { AnthropicProvider } from "./anthropic";
import { GeminiProvider } from "./gemini";
import { obsidianTransport, type HttpTransport } from "./http";
import { OpenAICompatibleProvider } from "./openai-compatible";
import { OpenAIProvider } from "./openai";
import { OpenRouterProvider } from "./openrouter";
import { PlamoCliProvider } from "./plamo-cli";
import { XAIProvider } from "./xai";

export function createProviders(transport: HttpTransport = obsidianTransport): Record<ProviderId, TranslationProvider> {
  return {
    openai: new OpenAIProvider(transport),
    anthropic: new AnthropicProvider(transport),
    gemini: new GeminiProvider(transport),
    openrouter: new OpenRouterProvider(transport),
    xai: new XAIProvider(transport),
    "openai-compatible": new OpenAICompatibleProvider(transport),
    "plamo-cli": new PlamoCliProvider()
  };
}

export { ProviderError } from "./http";
