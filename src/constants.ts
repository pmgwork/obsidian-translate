import type { ProviderConfig, ProviderId } from "./types";

export const VIEW_TYPE_TRANSLATION = "llm-translate-result";
export const PROMPT_VERSION = 3;
export const CACHE_MAX_ENTRIES = 100;
export const CACHE_MAX_BYTES = 50 * 1024 * 1024;

export const DEFAULT_PROVIDER_CONFIGS: Record<ProviderId, ProviderConfig> = {
  "claude-cli": { id: "claude-cli", model: "", executablePath: "claude" },
  "codex-cli": { id: "codex-cli", model: "", executablePath: "codex" },
  "antigravity-cli": { id: "antigravity-cli", model: "", executablePath: "agy" }
};
