import type { ProviderConfig, ProviderId } from "./types";

export const VIEW_TYPE_TRANSLATION = "translate-view-result";
export const PROMPT_VERSION = 1;
export const CACHE_MAX_ENTRIES = 100;
export const CACHE_MAX_BYTES = 50 * 1024 * 1024;
export const DEFAULT_CHUNK_SIZE = 12_000;

export const DEFAULT_PROVIDER_CONFIGS: Record<ProviderId, ProviderConfig> = {
  openai: {
    id: "openai",
    model: "gpt-5-mini",
    endpoint: "https://api.openai.com/v1/responses",
    secretId: ""
  },
  anthropic: {
    id: "anthropic",
    model: "claude-haiku-4-5-20251001",
    endpoint: "https://api.anthropic.com/v1/messages",
    secretId: ""
  },
  gemini: {
    id: "gemini",
    model: "gemini-3.1-flash-lite",
    endpoint: "https://generativelanguage.googleapis.com/v1beta/models",
    secretId: ""
  },
  openrouter: {
    id: "openrouter",
    model: "anthropic/claude-haiku-4.5",
    endpoint: "https://openrouter.ai/api/v1",
    secretId: ""
  },
  xai: {
    id: "xai",
    model: "grok-4.5",
    endpoint: "https://api.x.ai/v1",
    secretId: ""
  },
  "openai-compatible": {
    id: "openai-compatible",
    model: "",
    endpoint: "http://localhost:11434/v1",
    secretId: ""
  },
  "plamo-cli": {
    id: "plamo-cli",
    model: "4bit",
    endpoint: "plamo-translate",
    secretId: ""
  }
};
