import { Platform } from "obsidian";
import type { ProviderId, TranslationProvider } from "../types";
import { AnthropicProvider } from "./anthropic";
import { GeminiProvider } from "./gemini";
import { desktopSseTransport, obsidianTransport, type HttpTransport, type SseTransport } from "./http";
import { OpenAICompatibleProvider } from "./openai-compatible";
import { OpenAIProvider } from "./openai";
import { OpenRouterProvider } from "./openrouter";
import { XAIProvider } from "./xai";

export function createProviders(
  transport: HttpTransport = obsidianTransport,
  sseTransport: SseTransport | undefined = Platform.isDesktopApp ? desktopSseTransport : undefined
): Record<ProviderId, TranslationProvider> {
  return {
    openai: new OpenAIProvider(transport, sseTransport),
    anthropic: new AnthropicProvider(transport, sseTransport),
    gemini: new GeminiProvider(transport, sseTransport),
    openrouter: new OpenRouterProvider(transport, sseTransport),
    xai: new XAIProvider(transport, sseTransport),
    "openai-compatible": new OpenAICompatibleProvider(transport, sseTransport)
  };
}

export { ProviderError } from "./http";
