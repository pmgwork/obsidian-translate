import type { ProviderConfig, ProviderId } from "./types";
import { DEFAULT_PROVIDER_CONFIGS } from "./constants";

export interface TranslateViewSettings {
  activeProvider: ProviderId;
  targetLanguage: string;
  customTargetLanguage: string;
  cacheNamespace: string;
  providers: Record<ProviderId, ProviderConfig>;
}

export interface PersistedPluginData {
  settings: TranslateViewSettings;
}

function cloneDefaultProviders(): Record<ProviderId, ProviderConfig> {
  return Object.fromEntries(
    Object.entries(DEFAULT_PROVIDER_CONFIGS).map(([id, config]) => [id, { ...config }])
  ) as Record<ProviderId, ProviderConfig>;
}

export function createDefaultSettings(): TranslateViewSettings {
  return {
    activeProvider: "openai",
    targetLanguage: "Japanese",
    customTargetLanguage: "",
    cacheNamespace: crypto.randomUUID(),
    providers: cloneDefaultProviders()
  };
}

export function mergeSettings(raw: unknown): TranslateViewSettings {
  const defaults = createDefaultSettings();
  if (!isRecord(raw)) return defaults;
  const candidate = isRecord(raw.settings) ? raw.settings : raw;
  const providerId = isProviderId(candidate.activeProvider) ? candidate.activeProvider : defaults.activeProvider;
  const providers = cloneDefaultProviders();
  if (isRecord(candidate.providers)) {
    for (const id of Object.keys(providers) as ProviderId[]) {
      const saved = candidate.providers[id];
      if (!isRecord(saved)) continue;
      providers[id] = {
        id,
        model: stringOr(saved.model, providers[id].model),
        endpoint: stringOr(saved.endpoint, providers[id].endpoint),
        secretId: stringOr(saved.secretId, "")
      };
    }
  }
  return {
    activeProvider: providerId,
    targetLanguage: stringOr(candidate.targetLanguage, defaults.targetLanguage),
    customTargetLanguage: stringOr(candidate.customTargetLanguage, ""),
    cacheNamespace: stringOr(candidate.cacheNamespace, defaults.cacheNamespace),
    providers
  };
}

export function getEffectiveTargetLanguage(settings: TranslateViewSettings): string {
  if (settings.targetLanguage === "custom") {
    return settings.customTargetLanguage.trim() || "Japanese";
  }
  return settings.targetLanguage;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringOr(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

function isProviderId(value: unknown): value is ProviderId {
  return value === "openai"
    || value === "anthropic"
    || value === "gemini"
    || value === "openrouter"
    || value === "xai"
    || value === "openai-compatible"
    || value === "plamo-cli";
}
