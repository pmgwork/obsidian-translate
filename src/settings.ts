import type { ProviderConfig, ProviderId, TranslationDictionaryEntry } from "./types";
import { DEFAULT_PROVIDER_CONFIGS } from "./constants";

export interface TranslateViewSettings {
  activeProvider: ProviderId;
  targetLanguage: string;
  customTargetLanguage: string;
  conversionDictionary: string;
  cacheNamespace: string;
  scrollSync: boolean;
  providers: Record<ProviderId, ProviderConfig>;
}

export interface TranslationTerms {
  dictionary: TranslationDictionaryEntry[];
  protectedTerms: string[];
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
    conversionDictionary: "",
    cacheNamespace: crypto.randomUUID(),
    scrollSync: true,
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
    conversionDictionary: stringOr(candidate.conversionDictionary, ""),
    cacheNamespace: stringOr(candidate.cacheNamespace, defaults.cacheNamespace),
    scrollSync: booleanOr(candidate.scrollSync, defaults.scrollSync),
    providers
  };
}

export function parseConversionDictionary(value: string): TranslationDictionaryEntry[] {
  const trimmedValue = value.trim();
  if (!trimmedValue) return [];
  try {
    const parsed = JSON.parse(trimmedValue) as unknown;
    if (!isRecord(parsed)) return [];
    return Object.entries(parsed)
      .filter((entry): entry is [string, string] => typeof entry[1] === "string")
      .map(([source, target]) => ({ source: source.trim(), target: target.trim() }))
      .filter(entry => entry.source.length > 0 && entry.target.length > 0);
  } catch {
    return [];
  }
}

export function normalizeConversionDictionary(value: string): string {
  return JSON.stringify(parseConversionDictionary(value));
}

export function parseTermsFile(value: string): TranslationTerms {
  const parsed = JSON.parse(value) as unknown;
  if (!isRecord(parsed)) throw new Error("The terms file must contain a JSON object.");
  const entries = parseConversionDictionary(JSON.stringify(parsed));
  return {
    dictionary: entries.filter(entry => entry.source !== entry.target),
    protectedTerms: uniqueTerms(entries
      .filter(entry => entry.source === entry.target)
      .map(entry => entry.source))
  };
}

function uniqueTerms(terms: string[]): string[] {
  return Array.from(new Set(terms.map(term => term.trim()).filter(term => term.length > 0)));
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

function booleanOr(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function isProviderId(value: unknown): value is ProviderId {
  return value === "openai"
    || value === "anthropic"
    || value === "gemini"
    || value === "openrouter"
    || value === "xai"
    || value === "openai-compatible";
}
